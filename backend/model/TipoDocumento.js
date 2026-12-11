const {z}=require('zod');
const crear=z.object({nombre:z.string().trim().min(3).max(100),descripcion:z.string().max(10000).optional()}).strict();
const editar=crear.partial().extend({estado:z.enum(['activo','inactivo']).optional()}).refine(v=>Object.keys(v).length>0);
module.exports={crear,editar};
