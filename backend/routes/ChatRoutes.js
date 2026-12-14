const {Router}=require('express');
const c=require('../controller/ChatController');
const m=require('../model/Chat');
const validar=require('../middleware/validar');
const {autenticar}=require('../middleware/autorizacion');

const r=Router();
r.use(autenticar);
r.post('/',validar(m.chat),c.responder);
module.exports=r;
