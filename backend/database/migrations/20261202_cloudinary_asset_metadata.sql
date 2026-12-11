ALTER TABLE plantillas
  ADD COLUMN secure_url TEXT NULL,
  ADD COLUMN public_id VARCHAR(1024) NULL,
  ADD COLUMN resource_type VARCHAR(16) NULL,
  ADD COLUMN delivery_type VARCHAR(16) NULL,
  ADD COLUMN tamano_bytes BIGINT UNSIGNED NULL;

ALTER TABLE archivos_referencia
  ADD COLUMN secure_url TEXT NULL,
  ADD COLUMN public_id VARCHAR(1024) NULL,
  ADD COLUMN resource_type VARCHAR(16) NULL,
  ADD COLUMN delivery_type VARCHAR(16) NULL;

UPDATE plantillas
SET secure_url = clave_blob,
    public_id = REGEXP_REPLACE(
      clave_blob,
      '^https://res[.]cloudinary[.]com/[^/]+/raw/upload/v[0-9]+/',
      ''
    ),
    resource_type = 'raw',
    delivery_type = 'upload'
WHERE clave_blob REGEXP '^https://res[.]cloudinary[.]com/[^/]+/raw/upload/v[0-9]+/';

UPDATE archivos_referencia
SET secure_url = clave_blob,
    public_id = REGEXP_REPLACE(
      clave_blob,
      '^https://res[.]cloudinary[.]com/[^/]+/raw/upload/v[0-9]+/',
      ''
    ),
    resource_type = 'raw',
    delivery_type = 'upload'
WHERE clave_blob REGEXP '^https://res[.]cloudinary[.]com/[^/]+/raw/upload/v[0-9]+/';
