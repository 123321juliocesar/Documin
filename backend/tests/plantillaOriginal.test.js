const test=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module');
const {Document,Paragraph,Packer}=require('docx');
const {PDFDocument}=require('pdf-lib');
const sharp=require('sharp');
const PizZip=require('pizzip');
const Plantilla=require('../model/Plantilla');

const originalOnly={modo:'campos',campos:[],analisis_confirmado:false,contenido_base:''};

test('una plantilla original puede guardarse sin análisis y los campos definidos siguen requiriendo revisión',()=>{
 const parsed=Plantilla.crear.parse({nombre:'Original',id_tipo_documento:2,estructura:originalOnly});
 assert.equal(parsed.estructura.analisis_confirmado,false);
 assert.deepEqual(parsed.estructura.campos,[]);
 assert.equal(Plantilla.estructura.safeParse({...originalOnly,campos:[{
  clave:'nombre',etiqueta:'Nombre',tipo:'texto'
 }]}).success,false);
 assert.equal(Plantilla.estructura.safeParse({...originalOnly,analisis_confirmado:true,campos:[{
  clave:'nombre',etiqueta:'Nombre',tipo:'texto',requiere_confirmacion_visual:true,ubicacion_confirmada:false
 }]}).success,false);
});

test('guarda y lee originales DOCX, PDF sin texto e imagen sin extraer texto ni usar IA',async t=>{
 const savedJson=new Map();
 const savedFiles=new Map();
 const references=[];
 let current=null;
 let extractionCalls=0;
 const paths=[];
 const originals=new Map();
 function mock(name,exports){
  const filename=require.resolve(name);
  originals.set(filename,require.cache[filename]);
  const replacement=new Module(filename);replacement.filename=filename;replacement.loaded=true;replacement.exports=exports;
  require.cache[filename]=replacement;paths.push(filename);
 }
 mock('../repository/PlantillaRepository',{
  async crear(data){current={id_plantilla:8,estado:'activa',...data};return current;},
  async buscar(){return current;},
  async actualizar(id,data){current={...current,...data};return current;}
 });
 mock('../repository/TipoDocumentoRepository',{async buscar(){return {id_tipo_documento:2,estado:'activo'};}});
 mock('../repository/ArchivoRepository',{
  async crear(data){references.push(data);return {id_archivo:references.length,...data};},
  async listarPlantilla(){return references.filter(file=>file.id_plantilla===8);}
 });
 mock('../service/AlmacenamientoService',{
  async guardarJSONReferencia(name,key,value){savedJson.set(key,structuredClone(value));return {clave_blob:key,tamano_bytes:Buffer.byteLength(JSON.stringify(value))};},
  async guardarArchivoReferencia(name,key,bytes){savedFiles.set(key,Buffer.from(bytes));return {clave_blob:key,tamano_bytes:bytes.length};},
  async leerJSONReferencia(name,key){return savedJson.get(key);},
  async leerReferencia(name,key){return savedFiles.get(key);},
  async eliminarReferencia(){}
 });
 mock('../config/db',{transaction:fn=>fn({})});
 mock('mammoth',{async extractRawText(){extractionCalls++;throw new Error('La extracción no debe ejecutarse');}});
 mock('pdf-parse',{PDFParse:class {constructor(){extractionCalls++;throw new Error('La extracción no debe ejecutarse');}}});
 const servicePath=require.resolve('../service/PlantillaService');
 const originalService=require.cache[servicePath];
 delete require.cache[servicePath];
 t.after(()=>{
  for(const path of paths){const original=originals.get(path);if(original)require.cache[path]=original;else delete require.cache[path];}
  if(originalService)require.cache[servicePath]=originalService;else delete require.cache[servicePath];
 });
 const Service=require('../service/PlantillaService');
 const docx=await Packer.toBuffer(new Document({sections:[{children:[new Paragraph('Plantilla intacta')]}]}));
 const pdf=await PDFDocument.create();pdf.addPage([500,700]);
 const png=await sharp({create:{width:20,height:30,channels:3,background:'#ffffff'}}).png().toBuffer();
 const fixtures=[['original.docx',docx],['original.pdf',Buffer.from(await pdf.save())],['original.png',png]];
 for(const [name,buffer] of fixtures){
  await t.test(name,async()=>{
   const before=Buffer.from(buffer);
   const result=await Service.crear({nombre:'Original sin analizar',id_tipo_documento:2,estructura:originalOnly},{id_usuario:4},{originalname:name,buffer,size:buffer.length});
   assert.equal(result.id_plantilla,8);
   assert.equal(result.contenido_base_extraido,false);
   const read=await Service.leer(8,false);
   assert.equal(read.estructura.modo,'campos');
   assert.equal(read.estructura.analisis_confirmado,false);
   assert.equal(read.estructura.contenido_base,'');
   assert.deepEqual(read.estructura.campos,[]);
   assert.deepEqual(savedFiles.get(references.at(-1).clave_blob),before);
   assert.deepEqual(buffer,before);
  });
 }
 await t.test('una edición sin campos también conserva el original',async()=>{
  const original=references.at(-1);
  const bytes=Buffer.from(savedFiles.get(original.clave_blob));
  await Service.editar(8,{nombre:'Original renombrado',estructura:originalOnly});
  assert.deepEqual((await Service.leer(8,false)).estructura.campos,[]);
  assert.deepEqual(savedFiles.get(original.clave_blob),bytes);
 });
 await t.test('rechaza archivos dañados y demasiado grandes aunque no se analicen',async()=>{
  const zip=new PizZip();zip.file('archivo.txt','No es un Word');
  const corrupt=[['dañado.docx',zip.generate({type:'nodebuffer'})],['dañado.pdf',Buffer.from('%PDF-ARCHIVO INVALIDO')],['dañado.png',Buffer.from([137,80,78,71,13,10,26,10,1,2,3])]];
  for(const [name,buffer] of corrupt){
   await assert.rejects(Service.crear({nombre:'Original dañado',id_tipo_documento:2,estructura:originalOnly},{id_usuario:4},{originalname:name,buffer,size:buffer.length}));
  }
  const oversized=Buffer.alloc(8*1024*1024+1);oversized.write('%PDF-');
  await assert.rejects(Service.crear({nombre:'Original enorme',id_tipo_documento:2,estructura:originalOnly},{id_usuario:4},{originalname:'enorme.pdf',buffer:oversized,size:oversized.length}),error=>error.code==='FILE_TOO_LARGE');
 });
 await t.test('un DOC guarda el original y una copia DOCX independiente para el editor',async sub=>{
  const Converter=require('../service/ConversionWordService');
  const previous=Converter.convertir;
  Converter.convertir=async file=>({...file,originalname:'original.docx',buffer:docx,size:docx.length});
  sub.after(()=>{Converter.convertir=previous;});
  const binary=Buffer.alloc(512);
  Buffer.from([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1]).copy(binary);
  Buffer.from('WordDocument','utf16le').copy(binary,64);
  const before=references.length;
  await Service.crear({nombre:'Word antiguo',id_tipo_documento:2,estructura:originalOnly},{id_usuario:4},{originalname:'original.doc',buffer:binary,size:binary.length});
  const added=references.slice(before);
  assert.equal(added.length,2);
  assert.equal(added[0].descripcion,'Archivo original de la plantilla');
  assert.equal(added[0].tipo_mime,'application/msword');
  assert.deepEqual(savedFiles.get(added[0].clave_blob),binary);
  assert.equal(added[1].descripcion,'Archivo editable de la plantilla');
  assert.equal(added[1].tipo_mime,'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  assert.deepEqual(savedFiles.get(added[1].clave_blob),docx);
 });
 assert.equal(extractionCalls,0);
});
