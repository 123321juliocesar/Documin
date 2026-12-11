const { z } = require('zod');
const campo = z.object({
  clave: z.string().regex(/^[a-z][a-z0-9_]{1,79}$/),
  etiqueta: z.string().trim().min(2).max(150),
  tipo: z.enum(['texto','texto_largo','numero','fecha','correo','moneda','seleccion']),
  obligatorio: z.boolean().default(true),
  opciones: z.array(z.string().max(100)).max(50).optional()
}).strict().superRefine((c,ctx) => { if (c.tipo === 'seleccion' && !c.opciones?.length) ctx.addIssue({code:z.ZodIssueCode.custom,message:'Seleccion requiere opciones'}); });
const estructura = z.object({
  campos: z.array(campo).max(100),
  contenido_base: z.string().max(100000).default(''),
  instrucciones_ia: z.string().max(20000).default('')
}).strict().refine(v => new Set(v.campos.map(c=>c.clave)).size === v.campos.length, 'Las claves de los campos no pueden repetirse');
const crear = z.object({ id_tipo_documento: z.number().int().positive(), nombre: z.string().trim().min(3).max(150), descripcion: z.string().max(10000).nullable().optional(), estructura }).strict();
const editar = z.object({ nombre: z.string().trim().min(3).max(150).optional(), descripcion: z.string().max(10000).nullable().optional(), id_tipo_documento: z.number().int().positive().optional(), estructura: estructura.optional(), estado: z.enum(['activa','inactiva']).optional() }).strict().refine(v => Object.keys(v).length > 0);
module.exports = { estructura, crear, editar };
