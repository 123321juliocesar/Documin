const { env } = require('../config/env');
let client;

async function getClient() {
  if (!client) {
    const { GoogleGenAI } = await import('@google/genai');
    // Sin retryOptions el SDK hace un solo fetch y conserva ApiError.status.
    // attempts: 1 descarta el código HTTP y el cuerpo de los errores del proveedor.
    client = new GoogleGenAI({ apiKey: env.geminiKey });
  }
  return client;
}

function toGeminiSchema(schema) {
  if (!schema || typeof schema !== 'object') return schema;
  const result = { ...schema };
  if (typeof result.type === 'string') result.type = result.type.toUpperCase();
  if (schema.properties) {
    result.properties = Object.fromEntries(
      Object.entries(schema.properties).map(([key, value]) => [key, toGeminiSchema(value)]),
    );
  }
  if (schema.items) result.items = toGeminiSchema(schema.items);
  delete result.additionalProperties;
  return result;
}

function toGeminiPart(part) {
  if (part.type === 'file') {
    return {
      inlineData: {
        mimeType: part.mimeType,
        data: part.data,
      },
    };
  }
  return { text: part.text };
}

async function request({ model, messages, systemInstruction, responseSchema, temperature, signal, timeoutMs }) {
  const ai = await getClient();
  const contents = messages.map(message => ({
    role: message.role === 'assistant' ? 'model' : 'user',
    parts: (Array.isArray(message.content) ? message.content : [{ type: 'text', text: message.content }])
      .map(toGeminiPart),
  }));
  const config = { systemInstruction };
  if (signal) config.abortSignal = signal;
  if (timeoutMs) config.httpOptions = { timeout: timeoutMs };
  if (typeof temperature === 'number') config.temperature = temperature;
  if (responseSchema) {
    config.responseMimeType = 'application/json';
    config.responseSchema = toGeminiSchema(responseSchema);
  }
  const response = await ai.models.generateContent({ model, contents, config });
  const usage = response.usageMetadata || {};
  return {
    text: response.text || '',
    model: response.modelVersion || model,
    usage: {
      inputTokens: usage.promptTokenCount,
      outputTokens: usage.candidatesTokenCount,
      totalTokens: usage.totalTokenCount,
    },
  };
}

module.exports = { request };
