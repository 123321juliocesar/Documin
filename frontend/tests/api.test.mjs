import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = (await readFile(new URL('../src/lib/api.js', import.meta.url), 'utf8'))
  .replaceAll('import.meta.env', '({ PUBLIC_API_URL: "http://localhost:3000/api", DEV: true })');
let moduleNumber = 0;

async function loadApi(t, fetch) {
  for (const [name, value] of Object.entries({
    window: { dispatchEvent() {} },
    sessionStorage: { getItem: () => JSON.stringify({ token: 'test-token' }) },
    localStorage: { getItem: () => null },
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else delete globalThis[name];
    });
  }
  t.mock.method(globalThis, 'fetch', fetch);
  const code = `${source}\n// isolated test module ${++moduleNumber}`;
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
}

function clock(t) {
  let number = 0;
  const pending = new Map();
  const cleared = [];
  t.mock.method(globalThis, 'setTimeout', (callback, delay) => {
    const id = ++number;
    pending.set(id, { callback, delay });
    return id;
  });
  t.mock.method(globalThis, 'clearTimeout', id => {
    cleared.push(id);
    pending.delete(id);
  });
  return {
    pending, cleared,
    fire() {
      const [id, timer] = pending.entries().next().value;
      pending.delete(id);
      timer.callback();
    },
  };
}

function waitForAbort(signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) reject(signal.reason);
    else signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
}

test('request aborts a stalled fetch at its deadline and reports REQUEST_TIMEOUT without retrying', async t => {
  const timers = clock(t);
  let calls = 0;
  let sentSignal;
  const { request } = await loadApi(t, async (url, options) => {
    calls++;
    sentSignal = options.signal;
    return waitForAbort(sentSignal);
  });
  const pending = request('/slow', { timeoutMs: 25 });
  const rejected = assert.rejects(pending, { name: 'ApiError', status: 408, code: 'REQUEST_TIMEOUT' });
  assert.equal([...timers.pending.values()][0].delay, 25);
  timers.fire();
  await rejected;
  assert.equal(sentSignal.aborted, true);
  assert.equal(calls, 1);
  assert.equal(timers.pending.size, 0);
  assert.equal(timers.cleared.length, 1);
});

test('el arranque no espera indefinidamente al perfil y no elimina la sesión por un timeout',async t=>{
 const timers=clock(t),events=[];
 const {api}=await loadApi(t,async(url,options)=>waitForAbort(options.signal));
 window.dispatchEvent=event=>events.push(event.type);
 const pending=api.me();const rejected=assert.rejects(pending,{code:'REQUEST_TIMEOUT'});
 assert.equal([...timers.pending.values()][0].delay,12000);timers.fire();await rejected;
 assert.ok(events.includes('documenta:connection-failed'));
 assert.ok(!events.includes('documenta:unauthorized'));
});

test('NETWORK avisa al osito aunque el navegador siga en línea y solo conserva un endpoint público',async t=>{
 const {request}=await loadApi(t,async()=>{throw new TypeError('Failed to fetch');});
 const events=[];window.dispatchEvent=event=>events.push(event.type);
 await assert.rejects(request('/plantillas'),{code:'NETWORK'});
 assert.deepEqual(events,['documenta:connection-failed']);
 assert.deepEqual(window.__documentaConnectionFailure,{probeUrl:'http://localhost:3000/api/tipos-documento'});
});
test('las credenciales incorrectas y las cancelaciones no activan el aviso del osito',async t=>{
 const {request}=await loadApi(t,async()=>new Response(JSON.stringify({error:'Credenciales incorrectas',code:'INVALID_CREDENTIALS'}),{status:401}));
 const events=[];window.dispatchEvent=event=>events.push(event.type);
 await assert.rejects(request('/auth/login',{auth:false,method:'POST',body:{}}),{code:'INVALID_CREDENTIALS'});
 assert.ok(!events.includes('documenta:connection-failed'));
 assert.equal(window.__documentaConnectionFailure,undefined);
});

test('external cancellation reaches fetch, remains AbortError and removes its deadline and listener', async t => {
  const timers = clock(t);
  const external = new AbortController();
  const remove = t.mock.method(external.signal, 'removeEventListener');
  let sentSignal;
  const { request } = await loadApi(t, async (url, options) => {
    sentSignal = options.signal;
    return waitForAbort(sentSignal);
  });
  const pending = request('/cancel', { signal: external.signal, timeoutMs: 100 });
  const rejected = assert.rejects(pending, { name: 'AbortError' });
  external.abort();
  await rejected;
  assert.notEqual(sentSignal, external.signal);
  assert.equal(sentSignal.aborted, true);
  assert.equal(timers.pending.size, 0);
  assert.equal(remove.mock.calls.length, 1);
  assert.equal(remove.mock.calls[0].arguments[0], 'abort');
});

test('an already aborted caller never starts an uncancelled fetch', async t => {
  const timers = clock(t);
  const external = new AbortController();
  external.abort();
  const { request } = await loadApi(t, async (url, options) => {
    assert.equal(options.signal.aborted, true);
    return waitForAbort(options.signal);
  });
  await assert.rejects(request('/cancelled', { signal: external.signal, timeoutMs: 100 }), { name: 'AbortError' });
  assert.equal(timers.pending.size, 0);
});

test('a successful response keeps the deadline while reading JSON, then cleans the timer and listener', async t => {
  const timers = clock(t);
  const external = new AbortController();
  const remove = t.mock.method(external.signal, 'removeEventListener');
  let resolveBody;
  let sentSignal;
  const body = new Promise(resolve => { resolveBody = resolve; });
  const { request } = await loadApi(t, async (url, options) => {
    sentSignal = options.signal;
    return { ok: true, status: 200, json: () => body };
  });
  const pending = request('/complete', { signal: external.signal, timeoutMs: 100 });
  await Promise.resolve();
  assert.equal(timers.pending.size, 1, 'the response body is still pending');
  resolveBody({ estructura: { campos: [] } });
  assert.deepEqual(await pending, { estructura: { campos: [] } });
  assert.equal(timers.pending.size, 0);
  assert.equal(timers.cleared.length, 1);
  assert.equal(remove.mock.calls.length, 1);
  external.abort();
  assert.equal(sentSignal.aborted, false, 'completed request has detached the external signal');
});

test('the deadline also aborts a stalled response body', async t => {
  const timers = clock(t);
  const { request } = await loadApi(t, async (url, { signal }) => ({
    ok: true, status: 200, json: () => waitForAbort(signal),
  }));
  const pending = request('/slow-body', { timeoutMs: 10 });
  const rejected = assert.rejects(pending, { code: 'REQUEST_TIMEOUT', status: 408 });
  await Promise.resolve();
  timers.fire();
  await rejected;
  assert.equal(timers.pending.size, 0);
});

test('a connection failure stays NETWORK and cleans its deadline', async t => {
  const timers = clock(t);
  const { request } = await loadApi(t, async () => { throw new TypeError('fetch failed'); });
  await assert.rejects(request('/offline', { timeoutMs: 100 }), { code: 'NETWORK', status: 0 });
  assert.equal(timers.pending.size, 0);
});

test('an HTTP error preserves the backend code and details', async t => {
  const timers = clock(t);
  const { request } = await loadApi(t, async () => ({
    ok: false, status: 429,
    json: async () => ({ error: 'Sin solicitudes disponibles', code: 'AI_QUOTA_EXCEEDED', detalles: { retryAfter: 60 } }),
  }));
  await assert.rejects(request('/quota', { timeoutMs: 100 }), error => {
    assert.equal(error.code, 'AI_QUOTA_EXCEEDED');
    assert.equal(error.status, 429);
    assert.deepEqual(error.extras, { retryAfter: 60 });
    return true;
  });
  assert.equal(timers.pending.size, 0);
});

test('template analysis sends one authenticated multipart request with a 65-second deadline and can be cancelled', async t => {
  const timers = clock(t);
  const external = new AbortController();
  const file = new File(['template'], 'original.docx');
  const form = new FormData();
  form.append('archivo', file);
  const calls = [];
  const { api } = await loadApi(t, async (url, options) => {
    calls.push({ url, options });
    return waitForAbort(options.signal);
  });
  const pending = api.analyzeTemplate(form, external.signal);
  const rejected = assert.rejects(pending, { name: 'AbortError' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://localhost:3000/api/plantillas/analizar');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.body, form);
  assert.equal(calls[0].options.headers.Authorization, 'Bearer test-token');
  assert.ok(calls[0].options.headers['Idempotency-Key']);
  assert.equal(calls[0].options.headers['Content-Type'], undefined);
  assert.equal([...timers.pending.values()][0].delay, 65000);
  external.abort();
  await rejected;
  assert.equal(calls.length, 1);
  assert.equal(timers.pending.size, 0);
});

test('chat, generation and document conversation stop stalled requests without retrying', async t => {
  const timers = clock(t);
  const calls = [];
  const { api } = await loadApi(t, async (url, options) => {
    calls.push({ url, options });
    return waitForAbort(options.signal);
  });
  for (const invoke of [() => api.chat({ mensaje: 'Hola' }), () => api.generate(7, {}), () => api.converseDocument(7, { mensaje: 'Hola' })]) {
    const pending = invoke();
    const rejected = assert.rejects(pending, { code: 'REQUEST_TIMEOUT', status: 408 });
    assert.equal([...timers.pending.values()][0].delay, 90000);
    assert.ok(calls.at(-1).options.headers['Idempotency-Key']);
    timers.fire();
    await rejected;
    assert.equal(timers.pending.size, 0);
  }
  assert.equal(calls.length, 3);
});

test('the Word editor reads an authenticated document and decodes its binary bytes without corrupting them', async t => {
  const bytes=Uint8Array.from([0x50,0x4b,0x03,0x04,0x00,0xff,0xc3,0xa9]);
  const mimeType='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const paragraphs=[{parte:'word/document.xml',parrafo:0,texto:'Texto editable: José'}];
  const external=new AbortController();
  const calls=[];
  const {api}=await loadApi(t,async(url,options)=>{
    calls.push({url,options});
    return {ok:true,status:200,json:async()=>({base64:Buffer.from(bytes).toString('base64'),mimeType,paragraphs})};
  });
  const result=await api.documentEditor(7,external.signal);
  assert.equal(calls.length,1);
  assert.equal(calls[0].url,'http://localhost:3000/api/documentos/7/editor');
  assert.equal(calls[0].options.headers.Authorization,'Bearer test-token');
  assert.equal(calls[0].options.signal,external.signal);
  assert.equal(result.blob.type,mimeType);
  assert.deepEqual(new Uint8Array(await result.blob.arrayBuffer()),bytes);
  assert.deepEqual(result.paragraphs,paragraphs);
});
