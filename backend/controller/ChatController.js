const AI=require('../service/AIService');

const responder=async(req,res)=>res.json(await AI.responderChat(req.body,{
 userId:req.usuario.id_usuario,
 userRole:req.usuario.rol,
 requestId:req.get('Idempotency-Key'),
}));

module.exports={responder};
