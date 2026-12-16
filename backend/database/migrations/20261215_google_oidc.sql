-- Ampliación aditiva. No cambia contraseñas existentes, roles ni permisos.
-- Aplicar con npm run migrate:google: ajusta las FK al tipo de ID existente.
ALTER TABLE usuarios MODIFY COLUMN password_hash VARCHAR(255) NULL;

CREATE TABLE IF NOT EXISTS usuarios_google (
  google_sub VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  id_usuario INT UNSIGNED NOT NULL,
  correo_google VARCHAR(150) NOT NULL,
  fecha_vinculacion TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (google_sub),
  UNIQUE KEY uq_google_usuario (id_usuario),
  CONSTRAINT fk_google_usuario FOREIGN KEY (id_usuario) REFERENCES usuarios (id_usuario)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS auth_google_flujos (
  state_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  navegador_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  nonce_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  pkce_verifier VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  recordar TINYINT(1) NOT NULL DEFAULT 0,
  fecha_expiracion DATETIME NOT NULL,
  PRIMARY KEY (state_hash),
  KEY idx_google_flujos_expiracion (fecha_expiracion)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS auth_google_entregas (
  ticket_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  navegador_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  id_usuario INT UNSIGNED NOT NULL,
  version_sesion INT UNSIGNED NOT NULL,
  recordar TINYINT(1) NOT NULL DEFAULT 0,
  fecha_expiracion DATETIME NOT NULL,
  PRIMARY KEY (ticket_hash),
  KEY idx_google_entregas_expiracion (fecha_expiracion),
  KEY idx_google_entregas_usuario (id_usuario),
  CONSTRAINT fk_google_entregas_usuario FOREIGN KEY (id_usuario) REFERENCES usuarios (id_usuario)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
