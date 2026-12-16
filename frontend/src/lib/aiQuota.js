const providerNames = {
  gemini: "Gemini",
  openai: "OpenAI",
};

const operationNames = {
  template_analysis: "análisis de plantillas",
  generation: "generación",
  conversation: "edición conversacional",
};

function formatLocalDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return "";
  return new Intl.DateTimeFormat("es-PE", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

export function formatAiQuota(quota) {
  if (!quota?.hourly || !quota?.daily) return "";
  const provider = providerNames[quota.provider] || quota.provider;
  const operation = operationNames[quota.operation] || "solicitudes";
  const reset = formatLocalDate(quota.nextAvailableAt);
  return `Límite interno de ${provider} para ${operation}: quedan ${quota.hourly.remaining} solicitudes esta hora y ${quota.daily.remaining} en 24 horas.${reset ? ` Próxima liberación: ${reset} (hora local).` : ""}`;
}

export function formatAiQuotaError(error) {
  if (!["AI_INTERNAL_QUOTA_EXCEEDED", "AI_PROVIDER_QUOTA_EXHAUSTED", "AI_PROVIDER_RATE_LIMITED"].includes(error?.code)) {
    return error?.message || "No se pudo completar la solicitud.";
  }
  return "El asistente no está disponible por el momento. Inténtalo más tarde.";
}
