const Service=require('../service/PlantillaService');
const listar=async(req,res)=>res.json(await Service.listar(req.query,req.usuario?.rol==='Administrador'));
const detalle=async(req,res)=>res.json(await Service.leer(req.params.id,req.usuario?.rol==='Administrador'));
const analizar=async(req,res)=>{
 const controller=new AbortController();
 const cancelar=()=>{if(!res.writableEnded)controller.abort();};
 res.once('close',cancelar);
 try{
  const resultado=await Service.analizar(
   req.file,
   req.body.provider,
   req.usuario.id_usuario,
   req.usuario.rol,
   req.get('Idempotency-Key'),
   {signal:controller.signal},
  );
  if(!controller.signal.aborted)res.json(resultado);
 }catch(error){
  if(!controller.signal.aborted)throw error;
 }finally{
  res.removeListener('close',cancelar);
 }
};
const crear=async(req,res)=>res.status(201).json(await Service.crear(req.body,req.usuario,req.file));
const editar=async(req,res)=>res.json(await Service.editar(req.params.id,req.body));
const desactivar=async(req,res)=>res.json(await Service.desactivar(req.params.id));
module.exports={listar,detalle,analizar,crear,editar,desactivar};
