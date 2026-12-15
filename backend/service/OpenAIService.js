const OpenAI = require('openai');
const { env } = require('../config/env');
let client;

function getClient() {
  if (!client) client = new OpenAI({ apiKey: env.openaiKey, maxRetries: 0 });
  return client;
}

function toOpenAIContent(content) {
  const parts = Array.isArray(content) ? content : [{ type: 'text', text: content }];
  return parts.map(part => {
    if (part.type === 'file') {
      if (part.mimeType.startsWith('image/')) {
        return {
          type: 'input_image',
          image_url: `data:${part.mimeType};base64,${part.data}`,
          detail: 'high',
        };
      }
      return {
        type: 'input_file',
        filename: part.filename,
        file_data: `data:${part.mimeType};base64,${part.data}`,
      };
    }
    return { type: 'input_text', text: part.text };
  });
}

async function request({ model, messages, systemInstruction, responseSchema, signal, timeoutMs }) {
  const input = [
    { role: 'system', content: systemInstruction },
    ...messages.map(message => ({
      role: message.role,
      content: toOpenAIContent(message.content),
    })),
  ];
  const options = { model, input, store: false };
  // Terra admite none: rellenar espacios no necesita razonamiento prolongado.
  if (/^gpt-6\.1-terra(?:-|$)/.test(model)) options.reasoning = { effort: 'none' };
  if (responseSchema) {
    options.text = {
      format: {
        type: 'json_schema',
        name: 'document_assistant_response',
        strict: true,
        schema: responseSchema,
      },
    };
  }
  const response = await getClient().responses.create(options, {
    signal,
    ...(timeoutMs ? { timeout: timeoutMs } : {}),
    maxRetries: 0,
  });
  return {
    text: response.output_text || '',
    model: response.model || model,
    usage: {
      inputTokens: response.usage?.input_tokens,
      outputTokens: response.usage?.output_tokens,
      totalTokens: response.usage?.total_tokens,
    },
  };
}

module.exports = { request };
