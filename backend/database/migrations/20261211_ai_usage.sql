CREATE TABLE IF NOT EXISTS ai_usage (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NULL,
  document_id BIGINT UNSIGNED NULL,
  provider VARCHAR(16) NOT NULL,
  model VARCHAR(100) NOT NULL,
  operation VARCHAR(32) NOT NULL,
  input_tokens BIGINT UNSIGNED NULL,
  output_tokens BIGINT UNSIGNED NULL,
  total_tokens BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_ai_usage_provider_model_created (provider, model, created_at),
  KEY idx_ai_usage_user_created (user_id, created_at),
  KEY idx_ai_usage_document (document_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
