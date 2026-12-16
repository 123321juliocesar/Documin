-- Esquema completo para una base VACIA, MySQL 8.0.16 o posterior.
-- Crea y selecciona primero la base indicada en DB_NAME.
-- Incluye las migraciones de 20261202 y 20261211: NO volver a aplicarlas.
-- No ejecutar sobre una instalacion existente; usa sus migraciones pendientes.
SET NAMES utf8mb4;
SET time_zone = '+00:00';

CREATE TABLE roles (
  id_rol INT UNSIGNED NOT NULL AUTO_INCREMENT,
  nombre VARCHAR(50) NOT NULL,
  PRIMARY KEY (id_rol),
  UNIQUE KEY uq_roles_nombre (nombre)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE usuarios (
  id_usuario INT UNSIGNED NOT NULL AUTO_INCREMENT,
  id_rol INT UNSIGNED NOT NULL,
  nombres VARCHAR(100) NOT NULL,
  apellidos VARCHAR(100) NOT NULL,
  correo VARCHAR(150) NOT NULL,
  password_hash VARCHAR(255) NULL,
  version_sesion INT UNSIGNED NOT NULL DEFAULT 0,
  correo_recuperacion VARCHAR(150) NULL,
  correo_recuperacion_verificado_en DATETIME NULL,
  foto_perfil_clave_blob TEXT NULL,
  estado ENUM('activo', 'inactivo') NOT NULL DEFAULT 'activo',
  fecha_registro TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id_usuario),
  UNIQUE KEY uq_usuarios_correo (correo),
  UNIQUE KEY uq_usuarios_correo_recuperacion (correo_recuperacion),
  KEY idx_usuarios_rol (id_rol),
  CONSTRAINT fk_usuarios_rol FOREIGN KEY (id_rol) REFERENCES roles (id_rol)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE usuarios_google (
  google_sub VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  id_usuario INT UNSIGNED NOT NULL,
  correo_google VARCHAR(150) NOT NULL,
  fecha_vinculacion TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (google_sub),
  UNIQUE KEY uq_google_usuario (id_usuario),
  CONSTRAINT fk_google_usuario FOREIGN KEY (id_usuario) REFERENCES usuarios (id_usuario)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE auth_google_flujos (
  state_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  navegador_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  nonce_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  pkce_verifier VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  recordar TINYINT(1) NOT NULL DEFAULT 0,
  fecha_expiracion DATETIME NOT NULL,
  PRIMARY KEY (state_hash),
  KEY idx_google_flujos_expiracion (fecha_expiracion)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE auth_google_entregas (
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

CREATE TABLE tipos_documento (
  id_tipo_documento INT UNSIGNED NOT NULL AUTO_INCREMENT,
  nombre VARCHAR(100) NOT NULL,
  descripcion TEXT NULL,
  estado ENUM('activo', 'inactivo') NOT NULL DEFAULT 'activo',
  PRIMARY KEY (id_tipo_documento),
  UNIQUE KEY uq_tipos_documento_nombre (nombre)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE plantillas (
  id_plantilla INT UNSIGNED NOT NULL AUTO_INCREMENT,
  id_tipo_documento INT UNSIGNED NOT NULL,
  id_creador INT UNSIGNED NOT NULL,
  nombre VARCHAR(200) NOT NULL,
  descripcion TEXT NULL,
  clave_blob TEXT NOT NULL,
  secure_url TEXT NULL,
  public_id VARCHAR(1024) NULL,
  resource_type VARCHAR(16) NULL,
  delivery_type VARCHAR(16) NULL,
  tamano_bytes BIGINT UNSIGNED NULL,
  definicion_campos JSON NULL,
  metadatos_plantilla JSON NULL,
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  estado ENUM('activa', 'inactiva') NOT NULL DEFAULT 'activa',
  fecha_creacion TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  fecha_actualizacion TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id_plantilla),
  KEY idx_plantillas_tipo (id_tipo_documento),
  KEY idx_plantillas_creador (id_creador),
  CONSTRAINT fk_plantillas_tipo FOREIGN KEY (id_tipo_documento) REFERENCES tipos_documento (id_tipo_documento),
  CONSTRAINT fk_plantillas_creador FOREIGN KEY (id_creador) REFERENCES usuarios (id_usuario)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE documentos (
  id_documento INT UNSIGNED NOT NULL AUTO_INCREMENT,
  id_usuario INT UNSIGNED NOT NULL,
  id_plantilla INT UNSIGNED NULL,
  nombre VARCHAR(200) NOT NULL,
  descripcion TEXT NULL,
  clave_blob_borrador TEXT NULL,
  clave_blob_guardado TEXT NULL,
  tiene_cambios_pendientes TINYINT(1) NOT NULL DEFAULT 1,
  estado ENUM('borrador', 'guardado', 'archivado') NOT NULL DEFAULT 'borrador',
  fecha_creacion TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  fecha_actualizacion TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  fecha_guardado DATETIME NULL,
  PRIMARY KEY (id_documento),
  KEY idx_documentos_usuario_estado (id_usuario, estado, fecha_actualizacion),
  KEY idx_documentos_plantilla (id_plantilla),
  CONSTRAINT fk_documentos_usuario FOREIGN KEY (id_usuario) REFERENCES usuarios (id_usuario),
  CONSTRAINT fk_documentos_plantilla FOREIGN KEY (id_plantilla) REFERENCES plantillas (id_plantilla)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE versiones_documento (
  id_version INT UNSIGNED NOT NULL AUTO_INCREMENT,
  id_documento INT UNSIGNED NOT NULL,
  id_usuario_editor INT UNSIGNED NOT NULL,
  numero_version INT UNSIGNED NOT NULL,
  clave_blob TEXT NOT NULL,
  fecha_guardado TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id_version),
  UNIQUE KEY uq_versiones_documento_numero (id_documento, numero_version),
  KEY idx_versiones_editor (id_usuario_editor),
  CONSTRAINT fk_versiones_documento FOREIGN KEY (id_documento) REFERENCES documentos (id_documento),
  CONSTRAINT fk_versiones_editor FOREIGN KEY (id_usuario_editor) REFERENCES usuarios (id_usuario),
  CONSTRAINT chk_versiones_numero CHECK (numero_version > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE archivos_referencia (
  id_archivo INT UNSIGNED NOT NULL AUTO_INCREMENT,
  id_plantilla INT UNSIGNED NULL,
  id_documento INT UNSIGNED NULL,
  id_usuario_subio INT UNSIGNED NOT NULL,
  nombre VARCHAR(255) NOT NULL,
  descripcion TEXT NULL,
  clave_blob TEXT NOT NULL,
  secure_url TEXT NULL,
  public_id VARCHAR(1024) NULL,
  resource_type VARCHAR(16) NULL,
  delivery_type VARCHAR(16) NULL,
  tipo_mime VARCHAR(150) NOT NULL,
  tamano_bytes BIGINT UNSIGNED NOT NULL,
  fecha_subida TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id_archivo),
  KEY idx_archivos_plantilla (id_plantilla, fecha_subida),
  KEY idx_archivos_documento (id_documento, fecha_subida),
  KEY idx_archivos_usuario (id_usuario_subio),
  CONSTRAINT fk_archivos_plantilla FOREIGN KEY (id_plantilla) REFERENCES plantillas (id_plantilla),
  CONSTRAINT fk_archivos_documento FOREIGN KEY (id_documento) REFERENCES documentos (id_documento),
  CONSTRAINT fk_archivos_usuario FOREIGN KEY (id_usuario_subio) REFERENCES usuarios (id_usuario),
  CONSTRAINT chk_archivos_destino CHECK ((id_plantilla IS NULL) <> (id_documento IS NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE recuperaciones_password (
  id_recuperacion INT UNSIGNED NOT NULL AUTO_INCREMENT,
  id_usuario INT UNSIGNED NOT NULL,
  tipo ENUM('restablecer_password', 'verificar_correo_recuperacion', 'codigo_password') NOT NULL,
  correo_destino VARCHAR(150) NOT NULL,
  token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  solicitud_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  intentos TINYINT UNSIGNED NOT NULL DEFAULT 0,
  codigo_verificado_en DATETIME NULL,
  fecha_expiracion DATETIME NOT NULL,
  fecha_uso DATETIME NULL,
  fecha_creacion TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id_recuperacion),
  UNIQUE KEY uq_recuperaciones_token (token_hash),
  UNIQUE KEY uq_recuperaciones_solicitud (solicitud_hash),
  KEY idx_recuperaciones_usuario_tipo (id_usuario, tipo, fecha_uso),
  CONSTRAINT fk_recuperaciones_usuario FOREIGN KEY (id_usuario) REFERENCES usuarios (id_usuario)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Sin claves foraneas: estos registros conservan el historial al borrar un documento.
CREATE TABLE auth_rate_limits (
  clave CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  ventana_inicio DATETIME NOT NULL,
  solicitudes SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  ultimo_envio DATETIME NULL,
  PRIMARY KEY (clave),
  KEY idx_auth_rate_retention (ventana_inicio)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ai_usage (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NULL,
  request_id VARCHAR(128) NULL,
  document_id BIGINT UNSIGNED NULL,
  provider VARCHAR(16) NOT NULL,
  model VARCHAR(100) NOT NULL,
  operation VARCHAR(32) NOT NULL,
  input_tokens BIGINT UNSIGNED NULL,
  output_tokens BIGINT UNSIGNED NULL,
  total_tokens BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ai_usage_user_request (user_id, request_id),
  KEY idx_ai_usage_provider_model_created (provider, model, created_at),
  KEY idx_ai_usage_user_created (user_id, created_at),
  KEY idx_ai_usage_document (document_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ai_quota_requests (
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

INSERT INTO roles (nombre) VALUES ('Administrador'), ('Usuario');
