const test=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module');
const {Document,Paragraph,Packer}=require('docx');
const Preparacion=require('../service/PreparacionPlantillaService');
const Word=require('../service/WordEdicionService');
const AI=require('../service/AIService');
const DOCX='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const paths={documents:require.resolve('../repository/DocumentoRepository'),versions:require.resolve('../repository/VersionRepository'),templates:require.resolve('../repository/PlantillaRepository'),files:require.resolve('../repository/ArchivoRepository'),storage:require.resolve('../service/AlmacenamientoService'),database:require.resolve('../config/db'),service:require.resolve('../service/DocumentoService')};
function stub(t,target,key,fn){const old=target[key];target[key]=fn;t.after(()=>{target[key]=old;});}
async function fixture(t,{unprepared=false}={}){
 stub(t,AI,'cargarReferenciasDocumento',async()=>[]);
 const paragraphs=unprepared?['Encabezado','Nombre: ________']:['Encabezado','Nombre: {nombre}','Fecha: {fecha}'];
 const source=await Packer.toBuffer(new Document({sections:[{children:paragraphs.map(text=>new Paragraph(text))}]}));
 const fields=unprepared?[]:await Preparacion.preparar({buffer:source,mimeType:DOCX,nombre:'original.docx'});
 const original={id_archivo:3,id_plantilla:2,nombre:'original.docx',tipo_mime:DOCX,tamano_bytes:source.length,clave_blob:'original.docx'};
 const files=new Map([['draft.json',{revision:0,formData:unprepared?{}:{nombre:'Ana'},contenido:'Base',contexto:'',manualEdits:[],plantillaSnapshot:{id_plantilla:2,archivoOriginalId:3,mimeArchivoOriginal:DOCX,estructura:{modo:'campos',campos:fields,contenido_base:''}}}]]);
 const versions=[];let writes=0;
 const document={id_documento:5,id_usuario:8,nombre:'Documento',estado:'borrador',clave_blob_borrador:'draft.json',clave_blob_guardado:null,tiene_cambios_pendientes:true};
 const mocks={documents:{async buscar(){return {...document};},async actualizarBorrador(_id,key){document.clave_blob_borrador=key;document.tiene_cambios_pendientes=true;document.estado='borrador';},async confirmarGuardado(_id,key){document.clave_blob_guardado=key;document.tiene_cambios_pendientes=false;document.estado='guardado';}},versions:{async siguienteNumero(){return versions.length+1;},async crear(value){versions.push({...value});},async buscar(_id,number){return versions.find(version=>version.numero_version===number);}},templates:{},files:{async buscar(){return original;},async listarDocumento(){return [];}},storage:{async leerJSON(_name,key){return structuredClone(files.get(key));},async guardarJSON(_name,key,value){files.set(key,structuredClone(value));writes++;},async leerReferencia(){return Buffer.from(source);},async eliminar(_name,key){files.delete(key);}},database:{transaction:fn=>fn({})}};
 const originals=new Map(Object.values(paths).map(filename=>[filename,require.cache[filename]]));
 for(const [name,exports] of Object.entries(mocks)){const module=new Module(paths[name]);module.filename=paths[name];module.loaded=true;module.exports=exports;require.cache[paths[name]]=module;}
 delete require.cache[paths.service];const service=require(paths.service);
 t.after(()=>{for(const [filename,old] of originals){if(old)require.cache[filename]=old;else delete require.cache[filename];}});
 const user={id_usuario:8,rol:'Usuario'};
 return {service,user,source,fields,getDraft:()=>structuredClone(files.get(document.clave_blob_borrador)),getWrites:()=>writes,async save(edits){const draft=files.get(document.clave_blob_borrador);return service.autoguardar(5,user,{revisionEsperada:draft.revision,formData:draft.formData,contenido:draft.contenido,contexto:draft.contexto,...(edits===undefined?{}:{manualEdits:edits})});}};
}
const edit=(parrafo,antes,despues)=>({parte:'word/document.xml',parrafo,antes,despues});

test('el editor devuelve Word actual; autoguardado, versión, restauración y exportación conservan ediciones',async t=>{
 const f=await fixture(t);const initial=await f.service.obtenerEditor(5,f.user);
 assert.equal(initial.mimeType,DOCX);assert.equal(initial.paragraphs[1].texto,'Nombre: Ana');
 assert.deepEqual(Word.manifest(Buffer.from(initial.base64,'base64')),initial.paragraphs);
 await f.save([edit(0,'Encabezado','Encabezado editado\nOtra línea')]);
 await f.save(undefined);
 assert.deepEqual(f.getDraft().manualEdits,[edit(0,'Encabezado','Encabezado editado\nOtra línea')]);
 await f.service.guardar(5,f.user);
 const firstExport=await f.service.exportar(5,'docx',null,f.user);
 assert.equal(Word.manifest(firstExport.bytes)[0].texto,'Encabezado editado\nOtra línea');
 await f.save([edit(0,'Encabezado','Segundo cambio')]);
 await f.service.guardar(5,f.user);
 await f.service.restaurarVersion(5,1,f.user);
 assert.equal(f.getDraft().manualEdits[0].despues,'Encabezado editado\nOtra línea');
 const restored=await f.service.obtenerEditor(5,f.user);
 assert.equal(restored.paragraphs[0].texto,'Encabezado editado\nOtra línea');
 assert.equal(Word.manifest(f.source)[0].texto,'Encabezado');
});

test('la IA puede completar otros párrafos y rechaza solo cambios que pisan texto manual',async t=>{
 const f=await fixture(t);
 await f.save([edit(1,'Nombre: Ana','Nombre: Ana editada directamente')]);
 stub(t,AI,'editarDocumentoConversacional',async()=>({respuesta:'Fecha completada.',actualizaciones_campos:{fecha:'2026-12-14'},ediciones_texto:[],provider:'gemini',model:'test',usageLogged:true}));
 await f.service.conversar(5,f.user,{mensaje:'Fecha 2026-12-14'});
 const preview=await f.service.obtenerEditor(5,f.user);
 assert.equal(preview.paragraphs[1].texto,'Nombre: Ana editada directamente');
 assert.equal(preview.paragraphs[2].texto,'Fecha: 2026-12-14');
 const writes=f.getWrites();
 AI.editarDocumentoConversacional=async()=>({respuesta:'Nombre cambiado.',actualizaciones_campos:{nombre:'Beatriz'},ediciones_texto:[],provider:'gemini',model:'test',usageLogged:true});
 await assert.rejects(f.service.conversar(5,f.user,{mensaje:'Cambia el nombre'}),error=>error.code==='MANUAL_FIELD_CONFLICT');
 assert.equal(f.getWrites(),writes);
 assert.equal(f.getDraft().manualEdits[0].despues,'Nombre: Ana editada directamente');
 await f.service.deshacerConversacion(5,f.user);
 assert.equal(f.getDraft().manualEdits[0].despues,'Nombre: Ana editada directamente');
});

test('la conversación rellena los espacios del Word sin análisis previo y conserva los cambios manuales',async t=>{
 const f=await fixture(t,{unprepared:true});
 await f.save([edit(0,'Encabezado','Encabezado escrito por el usuario')]);
 let calls=0;
 stub(t,AI,'analizarPlantilla',async()=>{throw new Error('No debe analizar el Word');});
 stub(t,AI,'execute',async request=>{
  calls++;const paragraphs=JSON.parse(request.messages.at(-1).content).parrafos;
  assert.equal(paragraphs[0].texto,'Encabezado escrito por el usuario');
  return {text:JSON.stringify({respuesta:'Nombre completado.',rellenos:[{parrafo:1,espacio:0,valor:'Ana'}]}),provider:'gemini',model:'test',usageLogged:true};
 });
 await f.service.conversar(5,f.user,{mensaje:'Nombre Ana',requestId:'prep-manual'});
 assert.equal(calls,1);
 const view=await f.service.obtenerEditor(5,f.user);
 assert.equal(view.paragraphs[0].texto,'Encabezado escrito por el usuario');
 assert.equal(view.paragraphs[1].texto,'Nombre: Ana');
});

test('Generar con IA usa los datos del contexto para reemplazar puntos sin analizar ubicaciones',async t=>{
 const f=await fixture(t,{unprepared:true});
 await f.service.autoguardar(5,f.user,{revisionEsperada:0,contexto:'Mi nombre es Ana Pérez',contenido:'Base',formData:{}});
 let calls=0;
 stub(t,AI,'analizarPlantilla',async()=>{throw new Error('No debe intentar resolver anclas con IA');});
 stub(t,AI,'execute',async request=>{
  calls++;assert.equal(request.operation,'field_generation');
  const input=JSON.parse(request.messages.at(-1).content);
  assert.match(input.mensaje,/Ana Pérez/);
  return {text:JSON.stringify({respuesta:'Completé tu nombre.',rellenos:[{parte:'word/document.xml',parrafo:1,espacio:0,valor:'Ana Pérez'}]}),provider:'openai',model:'test',usageLogged:true};
 });
 const result=await f.service.generarConIA(5,f.user,{provider:'openai'});
 assert.equal(calls,1);assert.equal(result.undoAvailable,true);
 const preview=await f.service.obtenerEditor(5,f.user);
 assert.equal(preview.paragraphs[1].texto,'Nombre: Ana Pérez');
 await f.service.deshacerConversacion(5,f.user);
 assert.equal((await f.service.obtenerEditor(5,f.user)).paragraphs[1].texto,'Nombre: ________');
});

test('el formato se guarda, sobrevive a cambios de campos, versiones y restauración y llega a la exportación',async t=>{
 const f=await fixture(t);
 await f.save([{...edit(1,'Nombre: Ana','Nombre: Ana'),formato:{alineacion:'center',cursiva:true,fuente:'Georgia',tamano:16}}]);
 const draft=f.getDraft();
 await f.service.autoguardar(5,f.user,{revisionEsperada:draft.revision,formData:{nombre:'Beatriz'},contenido:draft.contenido,contexto:''});
 assert.equal(f.getDraft().manualEdits[0].formato.fuente,'Georgia');
 await f.service.guardar(5,f.user);
 const zip=new (require('pizzip'))((await f.service.exportar(5,'docx',null,f.user)).bytes);
 assert.match(zip.file('word/document.xml').asText(),/<w:jc w:val="center"\/>/);
 assert.match(zip.file('word/document.xml').asText(),/<w:sz w:val="32"\/>/);
 assert.equal((await f.service.obtenerEditor(5,f.user)).paragraphs[1].texto,'Nombre: Beatriz');
 await f.service.restaurarVersion(5,1,f.user);
 assert.equal(f.getDraft().manualEdits[0].formato.cursiva,true);
});

test('un campo requerido completado directamente en la hoja no bloquea la exportación',async t=>{
 const f=await fixture(t);
 const draft=f.getDraft();
 draft.plantillaSnapshot.estructura.campos[0].obligatorio=true;
 await f.service.autoguardar(5,f.user,{revisionEsperada:0,formData:{},contenido:draft.contenido,contexto:'',plantillaSnapshot:draft.plantillaSnapshot,manualEdits:[edit(1,'Nombre: {nombre}','Nombre: Escrito en la hoja')]});
 await f.service.guardar(5,f.user);
 const output=await f.service.exportar(5,'docx',null,f.user);
 assert.equal(Word.manifest(output.bytes)[1].texto,'Nombre: Escrito en la hoja');
});
