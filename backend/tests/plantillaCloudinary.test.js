const test=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module');
const PDFDocument=require('pdfkit');
const {Document,Paragraph,Packer}=require('docx');

const plantillasPath=require.resolve('../repository/PlantillaRepository');
const tiposPath=require.resolve('../repository/TipoDocumentoRepository');
const archivosPath=require.resolve('../repository/ArchivoRepository');
const storagePath=require.resolve('../service/AlmacenamientoService');
const dbPath=require.resolve('../config/db');
const referencias=[];
const borradas=[];
const archivosGuardados=[];
const estructura={campos:[{clave:'nombre',etiqueta:'Nombre',tipo:'texto',obligatorio:true}],contenido_base:''};
let plantilla=null;
let referenciaActual='https://res.cloudinary.com/test/raw/upload/v1/plantillas/antigua.json';
const plantillas={
 async crear(data){
  plantilla={id_plantilla:8,estado:'activa',...data};
  return plantilla;
 },
 async buscar(){return plantilla;},
 async actualizar(id,data){
  plantilla={...plantilla,...data};
  return plantilla;
 },
 async listar(){return [];}
};
const tipos={async buscar(){return {id_tipo_documento:2,estado:'activo'};}};
const archivos={async crear(data){archivosGuardados.push(data);return {id_archivo:11,...data};}};
const storage={
 async guardarJSONReferencia(nombre,clave,valor){
  referencias.push({nombre,clave,valor});
  referenciaActual=`https://res.cloudinary.com/test/raw/upload/v1/plantillas/plantilla-${referencias.length}.json`;
  return {clave_blob:referenciaActual,secure_url:referenciaActual,public_id:`plantillas/plantilla-${referencias.length}.json`,resource_type:'raw',delivery_type:'private',tamano_bytes:Buffer.byteLength(JSON.stringify(valor,null,2))};
 },
 async guardarArchivoReferencia(nombre,clave,contenido){
  assert.equal(nombre,'referencias');
  assert.ok(contenido.length>0);
  return {clave_blob:'https://res.cloudinary.com/test/raw/upload/v1/referencias/plantilla.pdf',secure_url:'https://res.cloudinary.com/test/raw/upload/v1/referencias/plantilla.pdf',public_id:'referencias/plantilla.pdf',resource_type:'raw',delivery_type:'private',tamano_bytes:contenido.length};
 },
 async leerJSONReferencia(nombre,referencia){
  assert.equal(nombre,'plantillas');
  assert.equal(referencia,plantilla.clave_blob);
  return referencias.at(-1).valor;
 },
 async eliminarReferencia(nombre,referencia){borradas.push({nombre,referencia:typeof referencia==='string'?referencia:referencia.secure_url||referencia.clave_blob});}
};
function mockModule(filename,exports){
 const mocked=new Module(filename);
 mocked.filename=filename;
 mocked.loaded=true;
 mocked.exports=exports;
 require.cache[filename]=mocked;
}
function crearPdf(texto){
 return new Promise((resolve,reject)=>{
  const documento=new PDFDocument();
  const partes=[];
  documento.on('data',parte=>partes.push(parte));
  documento.once('end',()=>resolve(Buffer.concat(partes)));
  documento.once('error',reject);
  documento.text(texto);
  documento.end();
 });
}
mockModule(plantillasPath,plantillas);
mockModule(tiposPath,tipos);
mockModule(archivosPath,archivos);
mockModule(storagePath,storage);
mockModule(dbPath,{transaction:fn=>fn({})});
const Service=require('../service/PlantillaService');

test('guarda y usa la URL de Cloudinary al crear, leer y editar una plantilla',async t=>{
 referencias.length=0;
 borradas.length=0;
 archivosGuardados.length=0;
 plantilla=null;
 t.after(()=>{
  delete require.cache[plantillasPath];
  delete require.cache[tiposPath];
  delete require.cache[archivosPath];
  delete require.cache[storagePath];
  delete require.cache[dbPath];
  delete require.cache[require.resolve('../service/PlantillaService')];
 });

 await assert.rejects(
  Service.crear({id_tipo_documento:2,nombre:'Contrato',estructura},{id_usuario:4}),
  error=>error.code==='FILE_REQUIRED'
 );

 const pdf=await crearPdf('CONTRATO DE PRUEBA');
 const creada=await Service.crear({
  id_tipo_documento:2,
  nombre:'Contrato',
  estructura:{...estructura,campos:[]}
 },{id_usuario:4},{originalname:'plantilla.pdf',buffer:pdf,size:pdf.length});
 assert.equal(creada.contenido_base_extraido,true);
 assert.equal(creada.secure_url,undefined);
 assert.match(referencias[0].valor.contenido_base,/CONTRATO DE PRUEBA/);
 assert.deepEqual(referencias[0].valor.campos,[]);
 assert.equal(plantilla.resource_type,'raw');
 assert.equal(plantilla.delivery_type,'private');
 assert.equal(plantilla.public_id,'plantillas/plantilla-1.json');
 assert.equal(archivosGuardados[0].id_plantilla,creada.id_plantilla);
 assert.equal(archivosGuardados[0].clave_blob,'https://res.cloudinary.com/test/raw/upload/v1/referencias/plantilla.pdf');
 assert.equal(archivosGuardados[0].resource_type,'raw');
 assert.equal(archivosGuardados[0].tamano_bytes,pdf.length);
 assert.match((await Service.leer(8,false)).estructura.contenido_base,/CONTRATO DE PRUEBA/);

 const docx=await Packer.toBuffer(new Document({sections:[{children:[new Paragraph({text:'CONTENIDO DOCX DE PRUEBA'})]}]}));
 await Service.crear({
  id_tipo_documento:2,
  nombre:'Contrato DOCX',
  estructura:{...estructura,campos:[]}
 },{id_usuario:4},{originalname:'plantilla.docx',buffer:docx,size:docx.length});
 assert.match(referencias[1].valor.contenido_base,/CONTENIDO DOCX DE PRUEBA/);
 assert.deepEqual(referencias[1].valor.campos,[]);

 await Service.crear({
  id_tipo_documento:2,
  nombre:'Contrato manual',
  estructura:{...estructura,contenido_base:'CONTENIDO MANUAL'}
 },{id_usuario:4},{originalname:'plantilla.pdf',buffer:pdf,size:pdf.length});
 assert.equal(referencias[2].valor.contenido_base,'CONTENIDO MANUAL');

 const docxVacio=await Packer.toBuffer(new Document({sections:[{children:[new Paragraph({text:' '})]}]}));
 await assert.rejects(
  Service.crear({id_tipo_documento:2,nombre:'Plantilla vacía',estructura},{id_usuario:4},{originalname:'plantilla.docx',buffer:docxVacio,size:docxVacio.length}),
  error=>error.code==='EMPTY_TEMPLATE_CONTENT'
 );

 const referenciaAnterior=plantilla.clave_blob;
 const editada=await Service.editar(8,{estructura:{campos:[{clave:'direccion',etiqueta:'Dirección',tipo:'texto',obligatorio:true}],contenido_base:'CONTENIDO ACTUALIZADO'}});
 assert.equal(plantilla.clave_blob,referenciaActual);
 assert.equal(editada.secure_url,undefined);
 assert.deepEqual(borradas,[{nombre:'plantillas',referencia:referenciaAnterior}]);
});
