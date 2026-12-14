const { randomUUID } = require('node:crypto');
const { env } = require('../config/env');
const AIQuotaRepository = require('../repository/AIQuotaRepository');
const HttpError = require('../utils/HttpError');

const operationGroups = {
  template_analysis: 'template_analysis',
  document_generation: 'generation',
  field_generation: 'generation',
  document_conversation: 'conversation',
  chat: 'conversation',
};
const operationLabels = {
  template_analysis: 'análisis de plantillas',
  generation: 'generación de documentos',
  conversation: 'edición conversacional',
};
const providers = {
  gemini: 'Google Gemini',
  openai: 'OpenAI',
};

function operationGroup(operation) {
  const group = operationGroups[operation];
  if (!group) {
    throw new HttpError(500, 'La operación de IA no tiene una categoría de límite', 'AI_QUOTA_OPERATION_INVALID');
  }
  return group;
}

function normalizeRequestId(value) {
  if (value === undefined || value === null || value === '') return randomUUID();
  if (typeof value !== 'string' || value.length > 128 || !/^[A-Za-z0-9._:-]+$/.test(value)) {
    throw new HttpError(400, 'La clave de solicitud de IA no es válida', 'AI_REQUEST_ID_INVALID');
  }
  return value;
}

function asUtcDate(value) {
  if (value instanceof Date) return value;
  const raw = String(value);
  const normalized = /(?:Z|[+-]\d{2}:\d{2})$/i.test(raw)
    ? raw
    : `${raw.replace(' ', 'T')}Z`;
  return new Date(normalized);
}

function isoWithOffset(value, durationMs) {
  const date = asUtcDate(value);
  if (Number.isNaN(date.valueOf())) {
    throw new HttpError(503, 'No se pudo calcular el restablecimiento de la cuota de IA', 'AI_QUOTA_TIME_INVALID');
  }
  return new Date(date.valueOf() + durationMs).toISOString();
}

function counter(limit, used, oldest, now, durationMs) {
  return {
    limit,
    used,
    remaining: Math.max(0, limit - used),
    resetAt: isoWithOffset(oldest || now, durationMs),
  };
}

function snapshot(counts, providerLimits, operationLimits, provider, operation) {
  const providerHour = counter(
    providerLimits.hourly,
    counts.providerHourUsed,
    counts.providerHourOldest,
    counts.now,
    60 * 60 * 1000,
  );
  const providerDay = counter(
    providerLimits.daily,
    counts.providerDayUsed,
    counts.providerDayOldest,
    counts.now,
    24 * 60 * 60 * 1000,
  );
  const operationHour = counter(
    operationLimits.hourly,
    counts.operationHourUsed,
    counts.operationHourOldest,
    counts.now,
    60 * 60 * 1000,
  );
  const operationDay = counter(
    operationLimits.daily,
    counts.operationDayUsed,
    counts.operationDayOldest,
    counts.now,
    24 * 60 * 60 * 1000,
  );
  const nextWindowRelease = (counters) => {
    const exhausted = counters.filter(item => item.remaining === 0);
    const candidates = exhausted.length ? exhausted : counters;
    candidates.sort((a, b) => exhausted.length
      ? b.resetAt.localeCompare(a.resetAt)
      : a.resetAt.localeCompare(b.resetAt));
    return candidates[0].resetAt;
  };
  const hourlyReset = nextWindowRelease([providerHour, operationHour]);
  const dailyReset = nextWindowRelease([providerDay, operationDay]);
  const exhaustedWindows = [
    { remaining: Math.min(providerHour.remaining, operationHour.remaining), resetAt: hourlyReset },
    { remaining: Math.min(providerDay.remaining, operationDay.remaining), resetAt: dailyReset },
  ].filter(window => window.remaining === 0);
  const nextAvailableCandidates = exhaustedWindows.length
    ? exhaustedWindows.map(window => window.resetAt).sort().reverse()
    : [hourlyReset, dailyReset].sort();
  const nextAvailableAt = nextAvailableCandidates[0];
  return {
    provider,
    operation,
    nextAvailableAt,
    hourly: {
      remaining: Math.min(providerHour.remaining, operationHour.remaining),
      provider: providerHour,
      operation: operationHour,
      nextAvailableAt: hourlyReset,
    },
    daily: {
      remaining: Math.min(providerDay.remaining, operationDay.remaining),
      provider: providerDay,
      operation: operationDay,
      nextAvailableAt: dailyReset,
    },
  };
}

function formatUtc(value) {
  return new Intl.DateTimeFormat('es-PE', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(new Date(value));
}

function getLimits(userRole, provider, operation) {
  const role = userRole === 'Administrador' ? 'admin' : 'user';
  const providerPolicy = env.aiQuotaLimits[role][provider];
  return {
    provider: {
      hourly: providerPolicy.hourly,
      daily: providerPolicy.daily,
    },
    operation: providerPolicy.operations[operation],
  };
}

async function reserve({
  userId,
  userRole,
  provider,
  operation: rawOperation,
  requestId,
}) {
  if (!Number.isSafeInteger(Number(userId)) || Number(userId) < 1) {
    throw new HttpError(500, 'No se pudo asociar la solicitud de IA con un usuario', 'AI_QUOTA_USER_REQUIRED');
  }
  const operation = operationGroup(rawOperation);
  const id = normalizeRequestId(requestId);
  const limits = getLimits(userRole, provider, operation);
  const result = await AIQuotaRepository.reserve({
    userId: Number(userId),
    requestId: id,
    provider,
    operation,
    providerLimits: limits.provider,
    operationLimits: limits.operation,
  });
  if (result.duplicate) {
    throw new HttpError(
      409,
      'Esta solicitud ya fue procesada o está en curso. No la vuelvas a enviar con la misma clave.',
      'AI_REQUEST_DUPLICATE',
    );
  }
  if (result.lockUnavailable) {
    throw new HttpError(
      503,
      'No se pudo comprobar el límite de uso de IA. Inténtalo nuevamente en unos segundos.',
      'AI_QUOTA_CHECK_UNAVAILABLE',
    );
  }
  const quota = snapshot(result, limits.provider, limits.operation, provider, operation);
  if (!result.allowed) {
    const exhausted = [];
    if (result.providerHourUsed >= limits.provider.hourly) exhausted.push(quota.hourly.provider.resetAt);
    if (result.providerDayUsed >= limits.provider.daily) exhausted.push(quota.daily.provider.resetAt);
    if (result.operationHourUsed >= limits.operation.hourly) exhausted.push(quota.hourly.operation.resetAt);
    if (result.operationDayUsed >= limits.operation.daily) exhausted.push(quota.daily.operation.resetAt);
    const retryAt = exhausted.sort().pop();
    const resetText = retryAt
      ? ` Podrás intentarlo de nuevo a partir del ${formatUtc(retryAt)} UTC.`
      : '';
    throw new HttpError(
      429,
      `Límite interno de Documin alcanzado para ${operationLabels[operation]} con ${providers[provider]}. Quedan ${quota.hourly.remaining} solicitudes disponibles en la última hora y ${quota.daily.remaining} en las últimas 24 horas.${resetText}`,
      'AI_INTERNAL_QUOTA_EXCEEDED',
      { ...quota, retryAt },
    );
  }
  return { requestId: id, quota };
}

module.exports = { reserve, operationGroup, normalizeRequestId };
