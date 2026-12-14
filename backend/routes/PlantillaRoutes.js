const {Router}=require('express');
const c=require('../controller/PlantillaController');
const m=require('../model/Plantilla');
const validar=require('../middleware/validar');
const {autenticar,authOpcional,soloAdmin}=require('../middleware/autorizacion');
const {documento}=require('../middleware/subidas');
const plantillaMultipart=require('../middleware/plantillaMultipart');
const r=Router();
// Las dos rutas públicas solo exponen plantillas activas.
r.get('/',authOpcional,c.listar);
r.get('/:id',authOpcional,c.detalle);
r.post('/analizar',autenticar,soloAdmin,documento.single('archivo'),validar(m.analizar),c.analizar);
r.post('/',autenticar,soloAdmin,documento.single('archivo'),plantillaMultipart,validar(m.crear),c.crear);
r.patch('/:id',autenticar,soloAdmin,validar(m.editar),c.editar);
r.delete('/:id',autenticar,soloAdmin,c.desactivar);
module.exports=r;
