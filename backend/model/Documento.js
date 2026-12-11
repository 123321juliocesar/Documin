const { z } = require('zod');
const crear = z.object({ id_plantilla: z.number().int().positive().nullable().optional(), nombre: z.string().trim().min(3).max(200), descripcion: z.string().max(10000).nullable().optional() }).strict();
const editar = z.object({ nombre: z.string().trim().min(3).max(200).optional(), descripcion: z.string().max(10000).nullable().optional() }).strict().refine(v => Object.keys(v).length > 0);
const autoguardar = z.object({
  formData: z.record(z.unknown()).default({}),
  contenido: z.string().max(250000).default(''),
  contexto: z.string().max(20000).default(''),
  revisionEsperada: z.number().int().nonnegative()
}).strict();
const restaurar = z.object({ numero_version: z.number().int().positive() });
module.exports = { crear, editar, autoguardar, restaurar };
