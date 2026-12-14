const { z } = require('zod');
const crear = z.object({ id_plantilla: z.number().int().positive().nullable().optional(), nombre: z.string().trim().min(3).max(200), descripcion: z.string().max(10000).nullable().optional() }).strict();
const editar = z.object({ nombre: z.string().trim().min(3).max(200).optional(), descripcion: z.string().max(10000).nullable().optional() }).strict().refine(v => Object.keys(v).length > 0);
const autoguardar = z.object({
  formData: z.record(z.unknown()).default({}),
  contenido: z.string().max(250000).default(''),
  contexto: z.string().max(20000).default(''),
  conversacion: z.array(z.object({
    role: z.enum(['user', 'assistant']),
    content: z.string().trim().min(1).max(4000),
  }).strict()).max(12).optional(),
  revisionEsperada: z.number().int().nonnegative()
}).strict();
const restaurar = z.object({ numero_version: z.number().int().positive() });
const generar = z.object({ provider: z.enum(['gemini', 'openai']).optional() }).strict().default({});
const conversar = z.object({
  mensaje: z.string().trim().min(1).max(4000),
  provider: z.enum(['gemini', 'openai']).optional(),
}).strict();
const deshacer = z.object({}).strict();
module.exports = { crear, editar, autoguardar, restaurar, generar, conversar, deshacer };
