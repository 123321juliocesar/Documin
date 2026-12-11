const dotenv = require('dotenv');
const path = require('node:path');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 3000),
  corsOrigins: (process.env.CORS_ORIGIN || 'http://localhost:4321').split(',').map(s => s.trim()),
  frontendUrl: (process.env.FRONTEND_URL || 'http://localhost:4321').replace(/\/$/, ''),
  jwtSecret: process.env.JWT_SECRET || '',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1h',
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'sistema_documentos',
    connectionLimit: Number(process.env.DB_CONNECTION_LIMIT || 10)
  },
  storageDriver: process.env.STORAGE_DRIVER || 'local',
  netlifySiteId: process.env.NETLIFY_SITE_ID || '',
  netlifyToken: process.env.NETLIFY_API_TOKEN || '',
  netlifyRegion: process.env.NETLIFY_BLOBS_REGION || 'us-east-2',
  cloudinaryCloudName: process.env.CLOUDINARY_CLOUD_NAME || '',
  cloudinaryApiKey: process.env.CLOUDINARY_API_KEY || '',
  cloudinaryApiSecret: process.env.CLOUDINARY_API_SECRET || '',
  geminiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3-flash-preview',
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASSWORD || '',
    from: process.env.MAIL_FROM || 'Documentos IA <no-reply@ejemplo.com>'
  },
  devEmailLog: process.env.DEV_EMAIL_LOG === 'true'
};

function validateEnv() {
  if (env.jwtSecret.length < 32 || env.jwtSecret.startsWith('CAMBIAR_')) throw new Error('Configura JWT_SECRET con al menos 32 caracteres en las variables de entorno');
  if (!['local', 'netlify', 'cloudinary'].includes(env.storageDriver)) throw new Error('STORAGE_DRIVER inválido');
  if (env.storageDriver === 'netlify' && (!env.netlifySiteId || !env.netlifyToken)) {
    throw new Error('STORAGE_DRIVER=netlify requiere NETLIFY_SITE_ID y NETLIFY_API_TOKEN');
  }
  if (env.storageDriver === 'cloudinary' && (!env.cloudinaryCloudName || !env.cloudinaryApiKey || !env.cloudinaryApiSecret)) {
    throw new Error('STORAGE_DRIVER=cloudinary requiere CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY y CLOUDINARY_API_SECRET');
  }
  if (env.nodeEnv === 'production' && env.devEmailLog) throw new Error('DEV_EMAIL_LOG no se permite en producción');
}
module.exports = { env, validateEnv };
