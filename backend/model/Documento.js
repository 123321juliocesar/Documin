const { z } = require('zod');
const crear = z.object({ id_plantilla: z.number().int().positive().nullable().optional(), nombre: z.string().trim().min(3).max(200), descripcion: z.string().max(10000).nullable().optional() }).strict();
const editar = z.object({ nombre: z.string().trim().min(3).max(200).optional(), descripcion: z.string().max(10000).nullable().optional() }).strict().refine(v => Object.keys(v).length > 0);
const manualEdits=z.array(z.object({
 parte:z.string().regex(/^word\/(?:document|header\d*|footer\d*|footnotes|endnotes)\.xml$/),
 parrafo:z.number().int().min(0).max(10000),
 antes:z.string().max(10000),
 despues:z.string().max(10000),
 formato:z.object({
  alineacion:z.enum(['left','center','right','justify']).optional(),
  fuente:z.enum(['Arial','Calibri','Aptos','Times New Roman','Georgia','Verdana','Tahoma','Courier New']).optional(),
  tamano:z.number().min(6).max(96).refine(value=>Number.isInteger(value*2)).optional(),
  negrita:z.boolean().optional(),cursiva:z.boolean().optional(),subrayado:z.boolean().optional(),
 }).strict().optional(),
}).strict()).max(1000).superRefine((edits,ctx)=>{
 if(new Set(edits.map(edit=>edit.parte+':'+edit.parrafo)).size!==edits.length)ctx.addIssue({code:z.ZodIssueCode.custom,message:'No repitas la edición de un párrafo'});
 if(edits.reduce((sum,edit)=>sum+edit.antes.length+edit.despues.length,0)>250000)ctx.addIssue({code:z.ZodIssueCode.custom,message:'Las ediciones manuales superan el límite permitido'});
});
const autoguardar = z.object({
  manualEdits:manualEdits.optional(),
  formData: z.record(z.unknown()).default({}),
  contenido: z.string().max(250000).default(''),
  contexto: z.string().max(20000).default(''),
  conversacion: z.array(z.object({
    role: z.enum(['user', 'assistant']),
    content: z.string().trim().min(1).max(4000),
  }).strict()).max(200).optional(),
  revisionEsperada: z.number().int().nonnegative()
}).strict();
const restaurar = z.object({ numero_version: z.number().int().positive() });
const generar = z.object({ provider: z.enum(['gemini', 'openai']).optional() }).strict().default({});
const conversar = z.object({
  mensaje: z.string().trim().min(1).max(4000),
  provider: z.enum(['gemini', 'openai']).optional(),
}).strict();
const deshacer = z.object({}).strict();
module.exports = { crear, editar, manualEdits, autoguardar, restaurar, generar, conversar, deshacer };
