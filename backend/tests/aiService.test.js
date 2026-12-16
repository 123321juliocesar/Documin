const test = require('node:test');
const assert = require('node:assert/strict');
const AI = require('../service/AIService');
const Gemini = require('../service/GeminiService');
const OpenAI = require('../service/OpenAIService');
const AIUsage = require('../repository/AIUsageRepository');
const AIQuota = require('../service/AIQuotaService');
const { env } = require('../config/env');

function stub(t, target, key, value) {
  const original = target[key];
  target[key] = value;
  t.after(() => { target[key] = original; });
}

function stubQuota(t, { geminiExhausted = false } = {}) {
  stub(t, env, 'aiDefaultProvider', 'gemini');
  stub(t, env, 'aiFallbackProvider', 'openai');
  stub(t, env, 'geminiKey', 'test-key');
  const reservations = [];
  stub(t, AIQuota, 'reserve', async input => {
    reservations.push(input);
    if (geminiExhausted && input.provider === 'gemini') throw Object.assign(new Error('Límite alcanzado'), {
      status: 429, code: 'AI_INTERNAL_QUOTA_EXCEEDED',
    });
    return {
      requestId: input.requestId || `request-${reservations.length}`,
      quota: {
        provider: input.provider,
        operation: input.operation,
        hourly: { remaining: 19 },
        daily: { remaining: 99 },
        nextAvailableAt: new Date(Date.now() + 3600000).toISOString(),
      },
    };
  });
  return reservations;
}

test('usa Gemini como proveedor predeterminado', () => {
  const oldDefault = env.aiDefaultProvider;
  env.aiDefaultProvider = 'gemini';
  try {
    assert.equal(AI.resolveProvider(), 'gemini');
  } finally {
    env.aiDefaultProvider = oldDefault;
  }
});

test('despacha al respaldo solo si Gemini agota su cuota y registra sus tokens una vez', async t => {
  const calls = [];
  const usageRows = [];
  const quotaReservations = stubQuota(t, { geminiExhausted: true });
  const oldKey = env.openaiKey;
  const oldModel = env.openaiModel;
  env.openaiKey = 'test-key';
  env.openaiModel = 'test-openai-model';
  t.after(() => {
    env.openaiKey = oldKey;
    env.openaiModel = oldModel;
  });
  stub(t, Gemini, 'request', async () => { calls.push('gemini'); throw new Error('Gemini must not run'); });
  stub(t, OpenAI, 'request', async request => {
    calls.push('openai');
    assert.equal(request.model, 'test-openai-model');
    return { text: 'respuesta', model: 'test-openai-model', usage: { inputTokens: 11, outputTokens: 7, totalTokens: 18 } };
  });
  stub(t, AIUsage, 'registrar', async record => usageRows.push(record));

  const result = await AI.execute({
    provider: 'openai',
    operation: 'document_generation',
    userId: 42,
    userRole: 'Usuario',
    requestId: 'generation-42',
    documentId: 9,
    messages: [{ role: 'user', content: 'texto' }],
    systemInstruction: 'instrucción',
  });

  assert.deepEqual(calls, ['openai']);
  assert.equal(result.provider, 'openai');
  assert.equal(result.text, 'respuesta');
  assert.equal(usageRows.length, 1);
  assert.equal(usageRows[0].provider, 'openai');
  assert.equal(usageRows[0].model, 'test-openai-model');
  assert.equal(usageRows[0].requestId, 'generation-42');
  assert.deepEqual(usageRows[0].usage, { inputTokens: 11, outputTokens: 7, totalTokens: 18 });
  assert.equal(quotaReservations.length, 2);
  assert.equal(result.quota.provider, 'openai');
});

test('comprueba la cuota una vez por proveedor y no llama las APIs si ambos están limitados', async t => {
  stub(t, env, 'aiFallbackProvider', 'openai');
  stub(t, env, 'openaiKey', 'test-key');
  const providerCalls = [];
  const reservations = [];
  const oldKey = env.geminiKey;
  env.geminiKey = 'test-key';
  t.after(() => { env.geminiKey = oldKey; });
  stub(t, AIQuota, 'reserve', async input => {
    reservations.push(input);
    throw Object.assign(new Error('Límite interno alcanzado'), {
      status: 429,
      code: 'AI_INTERNAL_QUOTA_EXCEEDED',
    });
  });
  stub(t, Gemini, 'request', async () => { providerCalls.push('gemini'); });
  stub(t, OpenAI, 'request', async () => { providerCalls.push('openai'); });

  await assert.rejects(
    AI.execute({
      provider: 'gemini',
      operation: 'document_generation',
      userId: 7,
      messages: [],
      systemInstruction: 'instrucción',
    }),
    error => error.code === 'AI_INTERNAL_QUOTA_EXCEEDED',
  );
  assert.equal(reservations.length, 2);
  assert.deepEqual(providerCalls, []);
});

test('no cambia al otro proveedor cuando el seleccionado falla', async t => {
  const calls = [];
  stubQuota(t);
  const oldKey = env.geminiKey;
  env.geminiKey = 'test-key';
  t.after(() => { env.geminiKey = oldKey; });
  stub(t, Gemini, 'request', async () => {
    calls.push('gemini');
    const error = new Error('rate limit');
    error.status = 429;
    throw error;
  });
  stub(t, OpenAI, 'request', async () => { calls.push('openai'); return { text: 'not called' }; });
  stub(t, console, 'error', () => {});

  await assert.rejects(
    AI.execute({ provider: 'gemini', operation: 'chat', userId: 42, messages: [], systemInstruction: 'instrucción' }),
    error => error.code === 'AI_PROVIDER_RATE_LIMITED',
  );
  assert.deepEqual(calls, ['gemini']);
});

test('rechaza proveedores desconocidos sin ejecutar ningún adaptador', async t => {
  const calls = [];
  stub(t, Gemini, 'request', async () => calls.push('gemini'));
  stub(t, OpenAI, 'request', async () => calls.push('openai'));

  await assert.rejects(
    AI.execute({ provider: 'otro', operation: 'chat', messages: [], systemInstruction: 'instrucción' }),
    error => error.code === 'INVALID_AI_PROVIDER',
  );
  assert.deepEqual(calls, []);
});

test('expone cuando falla el registro de tokens sin repetir la llamada al modelo', async t => {
  const calls = [];
  stubQuota(t);
  const oldKey = env.geminiKey;
  env.geminiKey = 'test-key';
  t.after(() => { env.geminiKey = oldKey; });
  stub(t, Gemini, 'request', async () => {
    calls.push('gemini');
    return { text: 'respuesta', usage: { inputTokens: 4, outputTokens: 2, totalTokens: 6 } };
  });
  stub(t, OpenAI, 'request', async () => { calls.push('openai'); });
  stub(t, AIUsage, 'registrar', async () => { throw new Error('database unavailable'); });
  stub(t, console, 'error', () => {});

  const result = await AI.execute({
    provider: 'gemini',
    operation: 'chat',
    userId: 42,
    messages: [],
    systemInstruction: 'instrucción',
  });

  assert.equal(result.usageLogged, false);
  assert.deepEqual(calls, ['gemini']);
});

test('analiza un archivo con el proveedor elegido y valida los campos estructurados', async t => {
  const calls = [];
  stubQuota(t);
  const oldKey = env.geminiKey;
  env.geminiKey = 'test-key';
  t.after(() => { env.geminiKey = oldKey; });
  stub(t, Gemini, 'request', async request => {
    calls.push('gemini');
    assert.equal(request.responseSchema.properties.campos.type, 'array');
    assert.equal(request.messages[0].content[1].type, 'file');
    return {
      text: JSON.stringify({
        campos: [{
          clave: 'nombre_cliente',
          etiqueta: 'Nombre del cliente',
          tipo: 'texto',
          obligatorio: true,
          opciones: [],
          significado: 'Persona que suscribe',
          longitud_maxima: 120,
          confianza: 0.9,
          ubicacion: {
            tipo: 'pdf_position',
            texto_ancla: '',
            nombre_campo_pdf: '',
            pagina: 1,
            x: 100,
            y: 200,
            ancho: 300,
            alto: 40,
            tamano_fuente: 11,
            lineas_maximas: 1,
            alineacion: 'left',
          },
        }],
        elementos_fijos: [{ tipo: 'logo', descripcion: 'Logotipo del encabezado', pagina: 1 }],
        paginas: 1,
      }),
      usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
    };
  });
  stub(t, OpenAI, 'request', async () => { calls.push('openai'); throw new Error('not selected'); });
  stub(t, AIUsage, 'registrar', async () => {});

  const result = await AI.analizarPlantilla({
    provider: 'gemini',
    userId: 7,
    file: { tipo_mime: 'application/pdf', nombre: 'contrato.pdf', buffer: Buffer.from('%PDF-') },
  });

  assert.deepEqual(calls, ['gemini']);
  assert.equal(result.campos[0].ubicacion.pagina, 1);
  assert.equal(result.elementos_fijos[0].tipo, 'logo');
  assert.equal(result.provider, 'gemini');
});

test('normaliza variantes incompletas sin aceptar ubicaciones dudosas como confirmadas', async t => {
  const calls = [];
  stubQuota(t, { geminiExhausted: true });
  const oldKey = env.openaiKey;
  env.openaiKey = 'test-key';
  t.after(() => { env.openaiKey = oldKey; });
  stub(t, OpenAI, 'request', async request => {
    calls.push('openai');
    assert.ok(request.responseSchema.properties.campos.items.required.includes('requiere_confirmacion_visual'));
    return {
      text: '```json\n' + JSON.stringify({
        fields: [{
          name: 'Nombre del cliente',
          type: 'text',
          required: true,
          confidence: 0.6,
          location: { x: 120, y: 200, width: 350, height: 50 },
          extra_model_property: 'ignored',
        }],
        fixed_elements: [{ type: 'header', description: 'Encabezado institucional' }],
        page_count: 1,
      }) + '\n```',
      usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
    };
  });
  stub(t, Gemini, 'request', async () => { calls.push('gemini'); throw new Error('not selected'); });
  stub(t, AIUsage, 'registrar', async () => {});

  const result = await AI.analizarPlantilla({
    provider: 'openai',
    userId: 7,
    file: { tipo_mime: 'image/png', nombre: 'plantilla.png', buffer: Buffer.from('image') },
  });

  assert.deepEqual(calls, ['openai']);
  assert.equal(result.campos[0].clave, 'nombre_del_cliente');
  assert.equal(result.campos[0].tipo, 'texto');
  assert.equal(result.campos[0].confianza, 0.6);
  assert.equal(result.campos[0].requiere_confirmacion_visual, true);
  assert.equal(result.campos[0].ubicacion_confirmada, false);
  assert.deepEqual(result.campos[0].ubicacion, {
    tipo: 'image_position',
    texto_ancla: '',
    nombre_campo_pdf: '',
    pagina: 1,
    x: 120,
    y: 200,
    ancho: 350,
    alto: 50,
    tamano_fuente: 11,
    lineas_maximas: 1,
    alineacion: 'left',
  });
  assert.equal(result.elementos_fijos[0].tipo, 'encabezado');
});

test('genera solo valores de campos vacíos autorizados', async t => {
  const calls = [];
  stubQuota(t, { geminiExhausted: true });
  const oldKey = env.openaiKey;
  env.openaiKey = 'test-key';
  t.after(() => { env.openaiKey = oldKey; });
  stub(t, OpenAI, 'request', async request => {
    calls.push('openai');
    assert.deepEqual(request.responseSchema.required, ['direccion']);
    return {
      text: JSON.stringify({ direccion: 'Av. Central 123' }),
      usage: { inputTokens: 8, outputTokens: 3, totalTokens: 11 },
    };
  });
  stub(t, Gemini, 'request', async () => { calls.push('gemini'); throw new Error('not selected'); });
  stub(t, AIUsage, 'registrar', async record => {
    assert.equal(record.operation, 'field_generation');
    assert.equal(record.provider, 'openai');
  });

  const result = await AI.generarValoresPlantilla({
    provider: 'openai',
    userId: 7,
    documentId: 3,
    fields: [
      { clave: 'nombre', etiqueta: 'Nombre', tipo: 'texto', obligatorio: true, longitud_maxima: 80 },
      { clave: 'direccion', etiqueta: 'Dirección', tipo: 'texto', obligatorio: true, longitud_maxima: 80 },
    ],
    currentValues: { nombre: 'Ana' },
    context: 'El domicilio es Av. Central 123.',
  });

  assert.deepEqual(calls, ['openai']);
  assert.deepEqual(result.values, { direccion: 'Av. Central 123' });
});

test('rechaza valores generados que no pertenezcan al esquema de la plantilla', async t => {
  stubQuota(t);
  const oldKey = env.geminiKey;
  env.geminiKey = 'test-key';
  t.after(() => { env.geminiKey = oldKey; });
  stub(t, Gemini, 'request', async () => ({
    text: JSON.stringify({ nombre: 'Ana', firma: 'Autorizada' }),
    usage: { inputTokens: 8, outputTokens: 3, totalTokens: 11 },
  }));
  stub(t, OpenAI, 'request', async () => { throw new Error('not selected'); });
  stub(t, AIUsage, 'registrar', async () => {});

  await assert.rejects(
    AI.generarValoresPlantilla({
      provider: 'gemini',
      userId: 7,
      fields: [{ clave: 'nombre', etiqueta: 'Nombre', tipo: 'texto', obligatorio: true, longitud_maxima: 80 }],
      currentValues: {},
      context: 'Nombre: Ana.',
    }),
    error => error.code === 'UNAUTHORIZED_TEMPLATE_FIELD',
  );
});

test('el agente conversacional devuelve solo actualizaciones autorizadas con el proveedor elegido', async t => {
  const calls = [];
  stubQuota(t, { geminiExhausted: true });
  const oldKey = env.openaiKey;
  env.openaiKey = 'test-key';
  t.after(() => { env.openaiKey = oldKey; });
  stub(t, OpenAI, 'request', async request => {
    calls.push('openai');
    assert.equal(request.responseSchema.properties.actualizaciones_campos.type, 'array');
    assert.ok(request.messages.some(message => String(message.content).includes('Reescribe el nombre')));
    return {
      text: JSON.stringify({
        respuesta: 'Actualicé el nombre.',
        actualizaciones_campos: [{ clave: 'nombre', valor: 'Ana Pérez' }],
        ediciones_texto: [],
      }),
      usage: { inputTokens: 12, outputTokens: 6, totalTokens: 18 },
    };
  });
  stub(t, Gemini, 'request', async () => { calls.push('gemini'); throw new Error('not selected'); });
  stub(t, AIUsage, 'registrar', async record => {
    assert.equal(record.operation, 'document_conversation');
    assert.equal(record.provider, 'openai');
  });

  const result = await AI.editarDocumentoConversacional({
    mensaje: 'Reescribe el nombre',
    historial: [{ role: 'user', content: 'El nombre correcto es Ana Pérez' }],
    provider: 'openai',
    userId: 7,
    documentId: 3,
    fields: [{ clave: 'nombre', etiqueta: 'Nombre', tipo: 'texto', longitud_maxima: 80 }],
    currentValues: {},
  });

  assert.deepEqual(calls, ['openai']);
  assert.deepEqual(result.actualizaciones_campos, { nombre: 'Ana Pérez' });
  assert.equal(result.usageLogged, true);
});

test('rechaza cambios conversacionales a claves no autorizadas sin usar otro proveedor', async t => {
  stubQuota(t);
  const oldKey = env.geminiKey;
  env.geminiKey = 'test-key';
  t.after(() => { env.geminiKey = oldKey; });
  stub(t, Gemini, 'request', async () => ({
    text: JSON.stringify({
      respuesta: 'Listo.',
      actualizaciones_campos: [{ clave: 'firma', valor: 'Autorizado' }],
      ediciones_texto: [],
    }),
    usage: { inputTokens: 8, outputTokens: 3, totalTokens: 11 },
  }));
  stub(t, OpenAI, 'request', async () => { throw new Error('not selected'); });
  stub(t, AIUsage, 'registrar', async () => {});

  await assert.rejects(
    AI.editarDocumentoConversacional({
      mensaje: 'Añade la firma',
      provider: 'gemini',
      userId: 7,
      fields: [{ clave: 'nombre', etiqueta: 'Nombre', tipo: 'texto', longitud_maxima: 80 }],
      currentValues: {},
    }),
    error => error.code === 'UNAUTHORIZED_TEMPLATE_FIELD',
  );
});


test('interrumpe el análisis por tiempo y cancela la conexión del proveedor sin reintentar', async t => {
  const oldKey = env.geminiKey, oldTimeout = env.aiTemplateAnalysisTimeoutMs;
  env.geminiKey = 'test-key';
  env.aiTemplateAnalysisTimeoutMs = 25;
  t.after(() => { env.geminiKey = oldKey; env.aiTemplateAnalysisTimeoutMs = oldTimeout; });
  const reservations = stubQuota(t);
  let receivedSignal, calls = 0, usageCalls = 0;
  stub(t, Gemini, 'request', ({ signal, timeoutMs }) => {
    calls++; receivedSignal = signal; assert.ok(timeoutMs > 0 && timeoutMs <= 25);
    return new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new DOMException('Interrumpido', 'AbortError')), { once: true }));
  });
  stub(t, OpenAI, 'request', async () => { throw new Error('No debe cambiar de proveedor'); });
  stub(t, AIUsage, 'registrar', async () => { usageCalls++; });
  await assert.rejects(AI.execute({ provider: 'gemini', operation: 'template_analysis', userId: 7, messages: [], systemInstruction: 'analiza' }), error => error.status === 504 && error.code === 'AI_PROVIDER_TIMEOUT');
  assert.equal(receivedSignal.aborted, true);
  assert.equal(calls, 1); assert.equal(reservations.length, 1); assert.equal(usageCalls, 0);
});

test('el chat, la generación y la edición cancelan consultas que exceden el tiempo máximo', async t => {
  const oldTimeout = env.aiRequestTimeoutMs;
  env.aiRequestTimeoutMs = 25;
  t.after(() => { env.aiRequestTimeoutMs = oldTimeout; });
  const reservations = stubQuota(t);
  let calls = 0, usageCalls = 0;
  stub(t, Gemini, 'request', ({ signal, timeoutMs }) => {
    calls++;
    assert.ok(timeoutMs > 0 && timeoutMs <= 25);
    return new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new DOMException('Interrumpido', 'AbortError')), { once: true }));
  });
  stub(t, AIUsage, 'registrar', async () => { usageCalls++; });
  stub(t, OpenAI, 'request', async () => { throw new Error('No debe cambiar de proveedor'); });
  for (const operation of ['chat', 'document_generation', 'field_generation', 'document_conversation']) {
    await assert.rejects(AI.execute({ provider: 'openai', operation, userId: 7, messages: [] }), error => error.status === 504 && error.code === 'AI_PROVIDER_TIMEOUT');
  }
  assert.equal(calls, 4);
  assert.equal(reservations.length, 4);
  assert.equal(usageCalls, 0);
});

test('identifica la indisponibilidad del proveedor sin cambiarlo ni reintentar', async t => {
  const oldKey = env.geminiKey; env.geminiKey = 'test-key';
  t.after(() => { env.geminiKey = oldKey; });
  stubQuota(t);
  let calls = 0;
  stub(t, Gemini, 'request', async () => { calls++; throw Object.assign(new Error('Service Unavailable'), { status: 503 }); });
  stub(t, OpenAI, 'request', async () => { throw new Error('No debe cambiar de proveedor'); });
  stub(t, console, 'error', () => {});
  await assert.rejects(AI.execute({ provider: 'gemini', operation: 'chat', userId: 7, messages: [] }), error => error.status === 503 && error.code === 'AI_PROVIDER_UNAVAILABLE');
  assert.equal(calls, 1);
});

test('una solicitud ya cancelada no reserva cuota ni contacta al proveedor', async t => {
  const oldKey = env.geminiKey; env.geminiKey = 'test-key';
  t.after(() => { env.geminiKey = oldKey; });
  const reservations = stubQuota(t);
  const controller = new AbortController(); controller.abort();
  stub(t, Gemini, 'request', async () => { throw new Error('No debe contactar al proveedor'); });
  await assert.rejects(AI.execute({ provider: 'gemini', operation: 'template_analysis', userId: 7, messages: [], signal: controller.signal }), error => error.code === 'AI_REQUEST_CANCELLED');
  assert.equal(reservations.length, 0);
});

test('cancela el análisis en curso cuando el navegador cierra la petición', async t => {
  const { getEventListeners } = require('node:events');
  const oldKey = env.geminiKey; env.geminiKey = 'test-key';
  t.after(() => { env.geminiKey = oldKey; });
  stubQuota(t);
  const controller = new AbortController();
  let ready; const started = new Promise(resolve => { ready = resolve; });
  let receivedSignal;
  stub(t, Gemini, 'request', ({ signal }) => {
    receivedSignal = signal; ready();
    return new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new DOMException('Interrumpido', 'AbortError')), { once: true }));
  });
  const pending = AI.execute({ provider: 'gemini', operation: 'template_analysis', userId: 7, messages: [], signal: controller.signal });
  const rejected = assert.rejects(pending, error => error.code === 'AI_REQUEST_CANCELLED');
  await started; controller.abort(); await rejected;
  assert.equal(receivedSignal.aborted, true);
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
});
