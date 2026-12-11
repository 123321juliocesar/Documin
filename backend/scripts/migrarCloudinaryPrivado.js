const path=require('node:path');
const Plantillas=require('../repository/PlantillaRepository');
const Archivos=require('../repository/ArchivoRepository');
const Storage=require('../service/AlmacenamientoService');
const {env}=require('../config/env');
const {pool}=require('../config/db');
const {nuevaClave}=require('../utils/helpers');

async function migrar(){
 if(process.argv[2]!=='--apply')throw new Error('Usa --apply para copiar los assets públicos a almacenamiento privado');
 if(env.storageDriver!=='cloudinary')throw new Error('Configura STORAGE_DRIVER=cloudinary antes de migrar');
 const plantillas=await Plantillas.listarCloudinaryPublicas();
 const archivos=await Archivos.listarCloudinaryPublicos();
 let migradas=0;
 for(const plantilla of plantillas){
  const referenciaAnterior=plantilla.secure_url||plantilla.clave_blob;
  const estructura=await Storage.leerJSONReferencia('plantillas',referenciaAnterior,plantilla);
  if(!estructura)throw new Error(`No se pudo leer el contenido de la plantilla ${plantilla.id_plantilla}`);
  const referenciaNueva=await Storage.guardarJSONReferencia('plantillas',nuevaClave('plantillas'),estructura);
  try{
   await Plantillas.actualizarAlmacenamiento(plantilla.id_plantilla,referenciaNueva);
  }catch(error){
   await Storage.eliminarReferencia('plantillas',referenciaNueva.secure_url||referenciaNueva.clave_blob).catch(()=>{});
   throw error;
  }
  await Storage.eliminarReferencia('plantillas',plantilla);
  migradas++;
 }
 for(const archivo of archivos){
  const referenciaAnterior=archivo.secure_url||archivo.clave_blob;
  const buffer=await Storage.leerReferencia('referencias',referenciaAnterior,archivo);
  if(!buffer)throw new Error(`No se pudo leer el archivo de referencia ${archivo.id_archivo}`);
  const extension=path.extname(archivo.nombre).slice(1).toLowerCase();
  const referenciaNueva=await Storage.guardarArchivoReferencia('referencias',nuevaClave('referencias',extension),buffer);
  try{
   await Archivos.actualizarAlmacenamiento(archivo.id_archivo,referenciaNueva);
  }catch(error){
   await Storage.eliminarReferencia('referencias',referenciaNueva.secure_url||referenciaNueva.clave_blob).catch(()=>{});
   throw error;
  }
  await Storage.eliminarReferencia('referencias',archivo);
  migradas++;
 }
 return migradas;
}

migrar()
 .then(cantidad=>console.log(`Migración privada completada: ${cantidad} assets actualizados.`))
 .catch(error=>{console.error('No se pudo completar la migración privada de Cloudinary:',error.message);process.exitCode=1;})
 .finally(()=>pool.end());
