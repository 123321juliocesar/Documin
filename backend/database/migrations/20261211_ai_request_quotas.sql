ALTER TABLE ai_usage
  ADD COLUMN request_id VARCHAR(128) NULL AFTER user_id,
  ADD UNIQUE KEY uq_ai_usage_user_request (user_id, request_id);

CREATE TABLE IF NOT EXISTS ai_quota_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  request_id VARCHAR(128) NOT NULL,
  provider VARCHAR(16) NOT NULL,
  operation VARCHAR(32) NOT NULL,
  requested_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ai_quota_user_request (user_id, request_id),
  KEY idx_ai_quota_provider_window (user_id, provider, requested_at),
  KEY idx_ai_quota_operation_window (user_id, provider, operation, requested_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
