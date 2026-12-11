const {z}=require('zod');
const subir=z.object({descripcion:z.string().trim().max(2000).optional()}).strict();
module.exports={subir};
