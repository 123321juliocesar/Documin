const {z}=require('zod');

const mensaje=z.object({
 role:z.enum(['user','assistant']),
 content:z.string().trim().min(1).max(4000)
}).strict();

const chat=z.object({
 mensaje:z.string().trim().min(1).max(4000),
 historial:z.array(mensaje).max(12).default([])
}).strict();

module.exports={chat};
