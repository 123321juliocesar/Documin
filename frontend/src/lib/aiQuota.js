const providerNames = {
  gemini: "Gemini",
  openai: "OpenAI",
};

const operationNames = {
  template_analysis: "análisis de plantillas",
  generation: "generación",
  conversation: "edición conversacional",
};
const quechuaOperations = {
  template_analysis: "plantillakunata qhawariy",
  generation: "qillqakuna paqarichiy",
  conversation: "rimaywan allichay",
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
  const quechua = typeof document !== "undefined"
    && document.documentElement.dataset.locale === "qu";
  if (quechua) {
    return `Documinpa ukhupi ${provider} ${operation}: ${quota.hourly.remaining} mañakuykuna kay horapi, ${quota.daily.remaining} mañakuykuna 24 horapi puchun. ${reset ? `Qatiq mañakuy atiynin: ${reset} (kikiykipaq hora).` : ""}`;
  }
  return `Límite interno de ${provider} para ${operation}: quedan ${quota.hourly.remaining} solicitudes esta hora y ${quota.daily.remaining} en 24 horas.${reset ? ` Próxima liberación: ${reset} (hora local).` : ""}`;
}

export function formatAiQuotaError(error) {
  if (error?.code !== "AI_INTERNAL_QUOTA_EXCEEDED" || !error.extras) {
    return error?.message || "No se pudo completar la solicitud.";
  }
  const quota = error.extras;
  const provider = providerNames[quota.provider] || quota.provider;
  const operation = operationNames[quota.operation] || "solicitudes";
  const reset = formatLocalDate(quota.retryAt);
  const quechua = typeof document !== "undefined"
    && document.documentElement.dataset.locale === "qu";
  if (quechua) {
    return `Documinpa ukhupi ${provider} ${quechuaOperations[quota.operation] || operation} límite chayarun. Kunanqa ${quota.hourly?.remaining ?? 0} mañakuykuna kay horapi, ${quota.daily?.remaining ?? 0} mañakuykuna 24 horapi puchun. ${reset ? `${reset} kikiykipaq horapiña yapamanta atikunqa.` : ""}`;
  }
  return `Límite interno de Documin alcanzado para ${operation} con ${provider}. Quedan ${quota.hourly?.remaining ?? 0} solicitudes disponibles en la última hora y ${quota.daily?.remaining ?? 0} en las últimas 24 horas.${reset ? ` Podrás intentarlo de nuevo a partir de ${reset} (hora local).` : ""}`;
}
