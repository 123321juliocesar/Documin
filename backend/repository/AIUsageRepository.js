const { pool } = require('../config/db');

async function registrar({
  userId,
  requestId,
  documentId,
  provider,
  model,
  operation,
  usage,
}) {
  await pool.execute(
    `INSERT INTO ai_usage
      (user_id, request_id, document_id, provider, model, operation, input_tokens, output_tokens, total_tokens)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      userId || null,
      requestId || null,
      documentId || null,
      provider,
      model,
      operation,
      usage.inputTokens ?? null,
      usage.outputTokens ?? null,
      usage.totalTokens ?? null,
    ],
  );
}

module.exports = { registrar };
