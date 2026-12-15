const test=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module');
const {Document,Paragraph,Packer,TextRun}=require('docx');
const {PDFDocument}=require('pdf-lib');
const PizZip=require('pizzip');
const Preparacion=require('../service/PreparacionPlantillaService');
const Exportacion=require('../service/ExportacionService');
const AI=require('../service/AIService');
const DOCX='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
async function docx(text){return Packer.toBuffer(new Document({sections:[{children:[new Paragraph({children:[new TextRun({text,bold:true})]})]}]}));}
function stub(t,target,name,fn){const old=target[name];target[name]=fn;t.after(()=>{target[name]=old;});}

test('prepara marcadores explícitos al usar DOCX, incluso repetidos, sin llamar IA',async t=>{
 const source=await docx('Nombre: {nombre}; firma: {nombre}; fecha: {{fecha}}');
 stub(t,AI,'analizarPlantilla',async()=>{throw new Error('No se debe analizar');});
 const campos=await Preparacion.preparar({buffer:source,mimeType:DOCX,nombre:'original.docx'});
 assert.deepEqual(campos.map(c=>c.clave),['nombre','nombre_2','fecha']);
 assert.ok(campos.every(c=>!c.obligatorio&&c.ubicacion.docx_locator));
 const output=await Exportacion.renderizarPlantillaOriginal({source,mimeType:DOCX,fields:campos,values:{nombre:'Ana'}});
 const text=await require('mammoth').extractRawText({buffer:output.bytes});
 assert.match(text.value,/Nombre: Ana; firma: \{nombre\}; fecha: \{\{fecha\}\}/);
});

test('prepara los nombres exactos del formulario PDF sin IA y no altera campos no indicados',async()=>{
 const pdf=await PDFDocument.create();const page=pdf.addPage([600,800]);
 pdf.getForm().createTextField('Nombre completo').addToPage(page,{x:20,y:650,width:200,height:30});
 pdf.getForm().createTextField('Domicilio').addToPage(page,{x:20,y:600,width:200,height:30});
 const source=Buffer.from(await pdf.save());
 const campos=await Preparacion.preparar({buffer:source,mimeType:'application/pdf',nombre:'original.pdf'});
 assert.deepEqual(campos.map(c=>c.ubicacion.nombre_campo_pdf),['Nombre completo','Domicilio']);
 const output=await Exportacion.renderizarPlantillaOriginal({source,mimeType:'application/pdf',fields:campos,values:{nombre_completo:'Ana'}});
 const result=await PDFDocument.load(output.bytes);
 assert.equal(result.getForm().getTextField('Nombre completo').getText(),'Ana');
 assert.equal(result.getForm().getTextField('Domicilio').getText(),undefined);
});

test('sin valores nuevos la copia DOCX y PDF conserva exactamente los bytes originales',async()=>{
 const word=await docx('Documento sin cambios {nombre} {#bloque}');
 const pdf=await PDFDocument.create();pdf.addPage();const source=Buffer.from(await pdf.save());
 for(const [bytes,mimeType] of [[word,DOCX],[source,'application/pdf']]){
  const output=await Exportacion.renderizarPlantillaOriginal({source:bytes,mimeType,fields:[],values:{}});
  assert.deepEqual(output.bytes,bytes);
  assert.notEqual(output.bytes,bytes);
 }
});

test('el relleno DOCX solo cambia el ancla autorizada y conserva otros marcadores, XML y estilos',async()=>{
 const source=await docx('Nombre: {nombre}; conservar {otro} y {#bloque} sin interpretar.');
 const campos=await Preparacion.preparar({buffer:source,mimeType:DOCX,nombre:'original.docx'});
 const output=await Exportacion.renderizarPlantillaOriginal({source,mimeType:DOCX,fields:campos,values:{nombre:'Ana & <Pérez>'}});
 const before=new PizZip(source),after=new PizZip(output.bytes);
 for(const name of Object.keys(before.files).filter(name=>!before.files[name].dir&&name!=='word/document.xml'))assert.deepEqual(after.file(name).asNodeBuffer(),before.file(name).asNodeBuffer(),name);
 const text=await require('mammoth').extractRawText({buffer:output.bytes});
 assert.match(text.value,/Nombre: Ana & <Pérez>;/);
 assert.match(text.value,/conservar \{otro\} y \{#bloque\} sin interpretar/);
 assert.match(after.file('word/document.xml').asText(),/<w:b(?:\s|\/)/);
});

const paths={documents:require.resolve('../repository/DocumentoRepository'),versions:require.resolve('../repository/VersionRepository'),templates:require.resolve('../repository/PlantillaRepository'),files:require.resolve('../repository/ArchivoRepository'),storage:require.resolve('../service/AlmacenamientoService'),database:require.resolve('../config/db'),service:require.resolve('../service/DocumentoService')};
function setup(t,source){
 stub(t,AI,'cargarReferenciasDocumento',async()=>[]);
 const originals=new Map(Object.values(paths).map(filename=>[filename,require.cache[filename]]));
 let draft={revision:0,formData:{},contexto:'Nombre Ana',contenido:'Texto fijo del original',plantillaSnapshot:{id_plantilla:2,archivoOriginalId:3,mimeArchivoOriginal:DOCX,estructura:{modo:'campos',campos:[],contenido_base:'Texto fijo del original'}}};
 let writes=0;
 const original={id_archivo:3,id_plantilla:2,nombre:'original.docx',tipo_mime:DOCX,tamano_bytes:source.length,clave_blob:'original.docx'};
 const mocks={documents:{async buscar(){return {id_documento:5,id_usuario:8,estado:'borrador',clave_blob_borrador:'draft.json',tiene_cambios_pendientes:true};},async actualizarBorrador(){}},versions:{},templates:{},files:{async buscar(){return original;},async listarDocumento(){return [];}},storage:{async leerJSON(){return draft;},async leerReferencia(){return source;},async guardarJSON(_name,_key,value){draft=value;writes++;}},database:{transaction:fn=>fn({})}};
 for(const [name,exports] of Object.entries(mocks)){const mocked=new Module(paths[name]);mocked.filename=paths[name];mocked.loaded=true;mocked.exports=exports;require.cache[paths[name]]=mocked;}
 delete require.cache[paths.service];const service=require(paths.service);
 t.after(()=>{for(const [filename,old] of originals){if(old)require.cache[filename]=old;else delete require.cache[filename];}});
 return {service,getDraft:()=>draft,getWrites:()=>writes};
}

test('generación y conversación rellenan espacios pendientes sin analizar ni reconstruir el Word',async t=>{
 const source=await docx('Nombre: ________; domicilio: ........');const {service,getDraft}=setup(t,source);
 const operations=[];
 stub(t,AI,'analizarPlantilla',async()=>{throw new Error('No debe analizar posiciones con IA');});
 stub(t,AI,'generarDocumento',async()=>{throw new Error('No debe reescribir el documento');});
 stub(t,AI,'execute',async request=>{
  operations.push(request.operation);
  return {text:JSON.stringify({respuesta:'Datos completados.',rellenos:[{parte:'word/document.xml',parrafo:0,espacio:0,valor:operations.length===1?'Ana':'Lima'}]}),provider:'gemini',model:'test',usageLogged:true};
 });
 await service.generarConIA(5,{id_usuario:8,rol:'Usuario'},{requestId:'request-1'});
 assert.equal(getDraft().contenido,'Texto fijo del original');
 assert.equal(getDraft().manualEdits[0].despues,'Nombre: Ana; domicilio: ........');
 await service.conversar(5,{id_usuario:8},{mensaje:'Mi domicilio es Lima',requestId:'request-2'});
 assert.deepEqual(operations,['field_generation','document_conversation']);
 assert.equal(getDraft().contenido,'Texto fijo del original');
 assert.equal(getDraft().manualEdits[0].despues,'Nombre: Ana; domicilio: Lima');
 await service.deshacerConversacion(5,{id_usuario:8});
 assert.equal(getDraft().manualEdits[0].despues,'Nombre: Ana; domicilio: ........');
});

test('rechaza un espacio inexistente sin modificar el borrador aunque los puntos se repitan',async t=>{
 const source=await docx('Nombre: ________; firma: ________');const {service,getDraft,getWrites}=setup(t,source);
 stub(t,AI,'analizarPlantilla',async()=>{throw new Error('No debe analizar posiciones con IA');});
 stub(t,AI,'execute',async()=>({text:JSON.stringify({respuesta:'Cambio.',rellenos:[{parte:'word/document.xml',parrafo:0,espacio:3,valor:'Ana'}]})}));
 await assert.rejects(service.generarConIA(5,{id_usuario:8},{requestId:'invalid-space'}),error=>error.code==='UNAUTHORIZED_DOCUMENT_EDIT');
 assert.equal(getWrites(),0);assert.equal(getDraft().revision,0);assert.deepEqual(getDraft().plantillaSnapshot.estructura.campos,[]);
});

test('el agente no puede caer a edición libre cuando la plantilla estructurada aún no tiene campos',async()=>{
 await assert.rejects(AI.editarDocumentoConversacional({mensaje:'Cambia todo',structuredTemplate:true,fields:[],currentContent:'Original fijo'}),error=>error.code==='TEMPLATE_FIELDS_REQUIRED');
 await assert.rejects(AI.generarDocumento({nombre:'Contrato'},{plantillaSnapshot:{id_plantilla:2,estructura:{modo:'campos',campos:[],contenido_base:'Original fijo'}},contenido:'Original fijo'}),error=>error.code==='TEMPLATE_CONTENT_PROTECTED');
});
