const { z } = require('zod');
const docxLocator = z.object({
  parte: z.string().max(128).default(''),
  parrafo: z.number().int().min(-1).max(10000).default(-1),
  tabla: z.number().int().min(-1).max(10000).default(-1),
  fila: z.number().int().min(-1).max(10000).default(-1),
  celda: z.number().int().min(-1).max(10000).default(-1),
  inicio: z.number().int().min(-1).max(100000).default(-1),
  fin: z.number().int().min(-1).max(100000).default(-1),
  fragmento_inicio: z.number().int().min(-1).max(100000).default(-1),
  offset_fragmento_inicio: z.number().int().min(-1).max(100000).default(-1),
  fragmento_fin: z.number().int().min(-1).max(100000).default(-1),
  offset_fragmento_fin: z.number().int().min(-1).max(100000).default(-1),
  texto_normalizado: z.string().max(300).default(''),
  contexto_parrafo: z.string().max(5000).default(''),
  contexto_previo: z.string().max(5000).default(''),
  contexto_siguiente: z.string().max(5000).default(''),
  contexto_antes: z.string().max(200).default(''),
  contexto_despues: z.string().max(200).default(''),
}).strict();
const ubicacion = z.object({
  tipo: z.enum(['docx_anchor', 'pdf_form', 'pdf_position', 'image_position']),
  texto_ancla: z.string().max(300).default(''),
  docx_locator: docxLocator.optional(),
  nombre_campo_pdf: z.string().max(150).default(''),
  pagina: z.number().int().min(0).max(500).default(0),
  x: z.number().min(0).max(1000).default(0),
  y: z.number().min(0).max(1000).default(0),
  ancho: z.number().min(0).max(1000).default(0),
  alto: z.number().min(0).max(1000).default(0),
  tamano_fuente: z.number().min(6).max(48).default(11),
  lineas_maximas: z.number().int().min(1).max(30).default(1),
  alineacion: z.enum(['left', 'center', 'right']).default('left'),
}).strict();
const campo = z.object({
  clave: z.string().regex(/^[a-z][a-z0-9_]{1,79}$/),
  etiqueta: z.string().trim().min(2).max(150),
  tipo: z.enum(['texto','texto_largo','numero','fecha','correo','moneda','seleccion']),
  obligatorio: z.boolean().default(true),
  opciones: z.array(z.string().max(100)).max(50).optional(),
  significado: z.string().max(500).default(''),
  longitud_maxima: z.number().int().min(1).max(2000).default(255),
  confianza: z.number().min(0).max(1).optional(),
  requiere_confirmacion_visual: z.boolean().default(false),
  ubicacion_confirmada: z.boolean().default(false),
  ubicacion: ubicacion.optional(),
}).strict().superRefine((c,ctx) => { if (c.tipo === 'seleccion' && !c.opciones?.length) ctx.addIssue({code:z.ZodIssueCode.custom,message:'Seleccion requiere opciones'}); });
const elementoFijo = z.object({
  tipo: z.enum(['logo','encabezado','pie','tabla','sello','texto','grafico','otro']),
  descripcion: z.string().trim().min(2).max(300),
  pagina: z.number().int().min(0).max(500).default(0),
}).strict();
const metadatos = z.object({
  formato: z.enum(['docx','pdf','imagen']).optional(),
  mime_type: z.string().max(100).optional(),
  paginas: z.number().int().min(0).max(500).optional(),
  proveedor_analisis: z.enum(['gemini','openai']).optional(),
}).strict().default({});
const estructura = z.object({
  campos: z.array(campo).max(100),
  elementos_fijos: z.array(elementoFijo).max(100).default([]),
  metadatos,
  modo: z.enum(['legacy','campos']).default('legacy'),
  analisis_confirmado: z.boolean().default(false),
  contenido_base: z.string().max(100000).default(''),
  instrucciones_ia: z.string().max(20000).default('')
}).strict()
  .refine(v => new Set(v.campos.map(c=>c.clave)).size === v.campos.length, 'Las claves de los campos no pueden repetirse')
  .refine(v => v.modo !== 'campos' || v.analisis_confirmado, 'Confirma la revisión de los campos antes de publicar')
  .refine(v => v.modo !== 'campos' || v.campos.every(c=>!c.requiere_confirmacion_visual||c.ubicacion_confirmada), 'Confirma visualmente las ubicaciones señaladas antes de publicar')
  .refine(v => v.modo !== 'campos' || v.campos.length > 0, 'La plantilla debe tener al menos un campo editable');
const crear = z.object({ id_tipo_documento: z.number().int().positive(), nombre: z.string().trim().min(3).max(150), descripcion: z.string().max(10000).nullable().optional(), estructura }).strict();
const editar = z.object({ nombre: z.string().trim().min(3).max(150).optional(), descripcion: z.string().max(10000).nullable().optional(), id_tipo_documento: z.number().int().positive().optional(), estructura: estructura.optional(), estado: z.enum(['activa','inactiva']).optional() }).strict().refine(v => Object.keys(v).length > 0);
const analizar = z.object({ provider: z.enum(['gemini','openai']).optional() }).strict();
module.exports = { estructura, crear, editar, analizar, ubicacion, campo, elementoFijo };
