const Service=require('../service/ArchivoService');
const {contentDisposition}=require('../utils/helpers');
const subirPlantilla=async(req,res)=>res.status(201).json(await Service.subirPlantilla(req.params.id,req.usuario,req.file,req.body.descripcion));
const subirDocumento=async(req,res)=>res.status(201).json(await Service.subirDocumento(req.params.id,req.usuario,req.file,req.body.descripcion));
const listar=async(req,res)=>res.json(await Service.listar(req.query,req.usuario));
const descargar=async(req,res)=>{
 const archivo=await Service.descargar(req.params.id,req.usuario);
 res.set('Content-Type',archivo.tipo_mime||'application/octet-stream');
 res.set('Content-Disposition',contentDisposition(archivo.nombre));
 res.set('Cache-Control','private, no-store');
 res.send(archivo.bytes);
};
const eliminar=async(req,res)=>res.json(await Service.eliminar(req.params.id,req.usuario));
module.exports={subirPlantilla,subirDocumento,listar,descargar,eliminar};
