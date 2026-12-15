const Service=require('../service/DocumentoService');
const {contentDisposition}=require('../utils/helpers');
const listar=async(req,res)=>res.json(await Service.listar(req.usuario,req.query.estado));
const crear=async(req,res)=>res.status(201).json(await Service.crear(req.body,req.usuario));
const detalle=async(req,res)=>res.json(await Service.obtener(req.params.id,req.usuario));
const editor=async(req,res)=>{res.set('Cache-Control','private, no-store');res.json(await Service.obtenerEditor(req.params.id,req.usuario));};
const editar=async(req,res)=>res.json(await Service.editarMetadatos(req.params.id,req.usuario,req.body));
const autoguardar=async(req,res)=>res.json(await Service.autoguardar(req.params.id,req.usuario,req.body));
const guardar=async(req,res)=>res.status(201).json(await Service.guardar(req.params.id,req.usuario));
const archivar=async(req,res)=>res.json(await Service.archivar(req.params.id,req.usuario));
const desarchivar=async(req,res)=>res.json(await Service.desarchivar(req.params.id,req.usuario));
const eliminarArchivado=async(req,res)=>{await Service.eliminarArchivado(req.params.id,req.usuario);res.status(204).end();};
const versiones=async(req,res)=>res.json(await Service.listarVersiones(req.params.id,req.usuario));
const version=async(req,res)=>res.json(await Service.obtenerVersion(req.params.id,req.params.numero,req.usuario));
const restaurarVersion=async(req,res)=>res.json(await Service.restaurarVersion(req.params.id,req.params.numero,req.usuario));
const generarIA=async(req,res)=>{
 const controller=new AbortController();
 const cancel=()=>{if(!res.writableEnded)controller.abort();};
 res.on('close',cancel);
 try{res.json(await Service.generarConIA(req.params.id,req.usuario,{
  ...req.body,
  requestId:req.get('Idempotency-Key'),
  signal:controller.signal,
 }));}finally{res.off('close',cancel);}
};
const conversar=async(req,res)=>{
 const controller=new AbortController();
 const cancel=()=>{if(!res.writableEnded)controller.abort();};
 res.on('close',cancel);
 try{res.json(await Service.conversar(req.params.id,req.usuario,{
  ...req.body,
  requestId:req.get('Idempotency-Key'),
  signal:controller.signal,
 }));}finally{res.off('close',cancel);}
};
const deshacerConversacion=async(req,res)=>res.json(await Service.deshacerConversacion(req.params.id,req.usuario));
const exportar=async(req,res)=>{
 const {bytes,tipoMime,extension}=await Service.exportar(req.params.id,req.query.formato||'pdf',req.query.version,req.usuario);
 const doc=await Service.verificarPropiedad(req.params.id,req.usuario);
 res.set('Content-Type',tipoMime);
 res.set('Content-Disposition',contentDisposition(`${doc.nombre||'documento'}.${extension}`));
 res.set('Cache-Control','private, no-store');
 res.send(bytes);
};
const previsualizar=async(req,res)=>{
 const {bytes,tipoMime,extension}=await Service.previsualizar(req.params.id,req.query.formato||'pdf',req.usuario);
 const doc=await Service.verificarPropiedad(req.params.id,req.usuario);
 res.set('Content-Type',tipoMime);
 res.set('Content-Disposition',contentDisposition(`${doc.nombre||'documento'}.${extension}`).replace(/^attachment/i,'inline'));
 res.set('Cache-Control','private, no-store');
 res.send(bytes);
};
module.exports={listar,crear,detalle,editor,editar,autoguardar,guardar,archivar,desarchivar,eliminarArchivado,versiones,version,restaurarVersion,generarIA,conversar,deshacerConversacion,exportar,previsualizar};
