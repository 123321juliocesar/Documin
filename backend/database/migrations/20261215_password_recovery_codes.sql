-- Para bases existentes. El comando npm run migrate:recovery comprueba cada paso
-- y permite reanudar esta migración sin repetir columnas ni índices.
ALTER TABLE usuarios ADD COLUMN version_sesion INT UNSIGNED NOT NULL DEFAULT 0;
ALTER TABLE recuperaciones_password
  MODIFY COLUMN tipo ENUM('restablecer_password','verificar_correo_recuperacion','codigo_password') NOT NULL,
  ADD COLUMN solicitud_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD COLUMN intentos TINYINT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN codigo_verificado_en DATETIME NULL,
  ADD UNIQUE KEY uq_recuperaciones_solicitud (solicitud_hash);
CREATE TABLE IF NOT EXISTS auth_rate_limits (
  clave CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  ventana_inicio DATETIME NOT NULL,
  solicitudes SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  ultimo_envio DATETIME NULL,
  PRIMARY KEY (clave),
  KEY idx_auth_rate_retention (ventana_inicio)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
-- Los enlaces antiguos no omiten la verificación del nuevo código.
UPDATE recuperaciones_password SET fecha_uso=UTC_TIMESTAMP()
WHERE tipo='restablecer_password' AND codigo_verificado_en IS NULL AND fecha_uso IS NULL;
