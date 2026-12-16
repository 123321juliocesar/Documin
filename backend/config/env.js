const dotenv = require('dotenv');
const path = require('node:path');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

function quotaLimit(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${name} debe ser un entero mayor que cero`);
  }
  return value;
}

function aiQuotaLimits() {
  const limits = {};
  const operations = ['template_analysis', 'generation', 'conversation'];
  for (const [role, roleName] of [['user', 'USER'], ['admin', 'ADMIN']]) {
    const defaults = {
      hourly: quotaLimit(`AI_QUOTA_${roleName}_HOURLY`, role === 'admin' ? 100 : 20),
      daily: quotaLimit(`AI_QUOTA_${roleName}_DAILY`, role === 'admin' ? 500 : 100),
    };
    limits[role] = {};
    for (const [provider, providerName] of [['gemini', 'GEMINI'], ['openai', 'OPENAI']]) {
      const providerLimits = {
        hourly: quotaLimit(`AI_QUOTA_${roleName}_${providerName}_HOURLY`, defaults.hourly),
        daily: quotaLimit(`AI_QUOTA_${roleName}_${providerName}_DAILY`, defaults.daily),
      };
      const operationLimits = {};
      for (const operation of operations) {
        const operationName = operation.toUpperCase();
        operationLimits[operation] = {
          hourly: quotaLimit(
            `AI_QUOTA_${roleName}_${providerName}_${operationName}_HOURLY`,
            providerLimits.hourly,
          ),
          daily: quotaLimit(
            `AI_QUOTA_${roleName}_${providerName}_${operationName}_DAILY`,
            providerLimits.daily,
          ),
        };
      }
      limits[role][provider] = {
        hourly: providerLimits.hourly,
        daily: providerLimits.daily,
        operations: operationLimits,
      };
    }
  }
  return limits;
}

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 3000),
  corsOrigins: (process.env.CORS_ORIGIN || 'http://localhost:3002').split(',').map(s => s.trim()),
  frontendUrl: (process.env.FRONTEND_URL || 'http://localhost:3002').trim().replace(/\/$/, ''),
  jwtSecret: process.env.JWT_SECRET || '',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1h',
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID || '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
    callbackUrl: (process.env.GOOGLE_CALLBACK_URL || '').trim(),
  },
  recoveryHmacSecret: process.env.RECOVERY_HMAC_SECRET || '',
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
  openaiKey: process.env.OPENAI_API_KEY || '',
  openaiModel: process.env.OPENAI_MODEL || 'gpt-4.1-mini',
  aiDefaultProvider: (process.env.AI_DEFAULT_PROVIDER || 'gemini').trim().toLowerCase(),
  aiFallbackProvider: (process.env.AI_FALLBACK_PROVIDER || 'openai').trim().toLowerCase(),
  aiRequestTimeoutMs: quotaLimit('AI_REQUEST_TIMEOUT_MS', 60000),
  aiTemplateAnalysisTimeoutMs: quotaLimit('AI_TEMPLATE_ANALYSIS_TIMEOUT_MS', 45000),
  aiQuotaLimits: aiQuotaLimits(),
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASSWORD || '',
    from: process.env.MAIL_FROM || (process.env.SMTP_USER ? `Documenta IA <${process.env.SMTP_USER}>` : '')
  },
  devEmailLog: process.env.DEV_EMAIL_LOG === 'true'
};

function validateEnv() {
  if (env.jwtSecret.length < 32 || env.jwtSecret.startsWith('CAMBIAR_')) throw new Error('Configura JWT_SECRET con al menos 32 caracteres en las variables de entorno');
  if (env.recoveryHmacSecret && env.recoveryHmacSecret.length < 32) throw new Error('RECOVERY_HMAC_SECRET requiere al menos 32 caracteres');
  if (env.aiDefaultProvider !== 'gemini') throw new Error('AI_DEFAULT_PROVIDER debe ser gemini: OpenAI solo se permite como respaldo por cuota');
  if (env.aiFallbackProvider !== 'openai') throw new Error('AI_FALLBACK_PROVIDER debe ser openai');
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
