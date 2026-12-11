const PDFDocument=require('pdfkit');
const {Document,Packer,Paragraph,TextRun,HeadingLevel}=require('docx');
const Docxtemplater=require('docxtemplater');
const PizZip=require('pizzip');
const HttpError=require('../utils/HttpError');
function textoPlano(value){
 return String(value||'')
  .replace(/<br\s*\/?>/gi,'\n')
  .replace(/<\/(?:p|div|h[1-6]|li|blockquote|pre|ul|ol)>/gi,'\n')
  .replace(/<[^>]*>/g,'')
  .replace(/&nbsp;/gi,' ')
  .replace(/&amp;/gi,'&')
  .replace(/&lt;/gi,'<')
  .replace(/&gt;/gi,'>')
  .replace(/&quot;/gi,'"')
  .replace(/&#39;/gi,"'")
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g,'');
}
function textoMarcador(value){
 if(value===null||value===undefined)return '';
 if(['string','number','boolean'].includes(typeof value))return String(value);
 if(Array.isArray(value))return value.map(textoMarcador).filter(Boolean).join(', ');
 return '';
}
function generarDocxBasico(titulo,texto){
 const parrafos=texto.split(/\r?\n/).slice(0,1500).map(t=>new Paragraph({children:[new TextRun(t)]}));
 const doc=new Document({sections:[{children:[new Paragraph({text:titulo,heading:HeadingLevel.HEADING_1}),...parrafos]}]});
 return Packer.toBuffer(doc);
}
function asegurarMarcadorContenido(zip){
 const archivo=zip.file('word/document.xml');
 if(!archivo)throw new HttpError(422,'La plantilla DOCX no contiene un documento principal válido','INVALID_DOCX_TEMPLATE');
 const xml=archivo.asText();
 if(xml.includes('{contenido}'))return;
 const bodyEnd=xml.lastIndexOf('</w:body>');
 if(bodyEnd<0)throw new HttpError(422,'La plantilla DOCX no contiene un cuerpo válido','INVALID_DOCX_TEMPLATE');
 const sections=[...xml.matchAll(/<w:sectPr(?=[\s/>])/g)];
 const sectionStart=sections.length?sections[sections.length-1].index:-1;
 const position=sectionStart>=0&&sectionStart<bodyEnd?sectionStart:bodyEnd;
 const marcador='<w:p><w:r><w:t>{contenido}</w:t></w:r></w:p>';
 zip.file('word/document.xml',xml.slice(0,position)+marcador+xml.slice(position));
}
function generarDesdePlantillaDocx(titulo,texto,opciones){
 const textoGenerado=texto.replace(/\s+/g,' ').trim();
 let doc;
 try{
  const zip=new PizZip(opciones.plantillaDocx);
  asegurarMarcadorContenido(zip);
  doc=new Docxtemplater(zip,{
   paragraphLoop:true,
   linebreaks:true,
   stripInvalidXMLChars:true,
   nullGetter:part=>part.module?'':`{${part.value}}`
  });
  const formData=opciones.formData||{};
  const datos=Object.fromEntries(Object.entries(formData).map(([clave,valor])=>[clave,textoMarcador(valor)]));
  for(const campo of opciones.campos||[])if(!(campo.clave in datos))datos[campo.clave]='';
  doc.render({...datos,titulo,contenido:texto,contenido_base:texto,contexto:opciones.contexto||''});
  const textoFinal=doc.getFullText().replace(/\s+/g,' ').trim();
  if(!textoGenerado||!textoFinal.includes(textoGenerado)){
   throw new HttpError(422,'La plantilla DOCX no pudo incluir el texto generado','DOCX_CONTENT_NOT_INSERTED');
  }
  return {
   bytes:doc.getZip().generate({type:'nodebuffer',compression:'DEFLATE'}),
   tipoMime:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
   extension:'docx'
  };
 }catch(error){
  if(error instanceof HttpError)throw error;
  throw new HttpError(422,'No se pudo procesar la plantilla DOCX. Revisa que el archivo esté íntegro y que los marcadores usen llaves simples, por ejemplo {contenido}.','INVALID_DOCX_TEMPLATE');
 }
}
async function convertir(titulo,texto,formato,opciones={}){
 texto=textoPlano(texto);
 if(formato==='docx'){
  if(opciones.plantillaDocx){
   try{return generarDesdePlantillaDocx(titulo,texto,opciones);}
   catch(error){
    if(!['INVALID_DOCX_TEMPLATE','DOCX_CONTENT_NOT_INSERTED'].includes(error.code))throw error;
    console.warn('No se pudo aplicar la plantilla DOCX; se exportará el texto sin la plantilla.',{code:error.code});
   }
  }
  return {bytes:await generarDocxBasico(titulo,texto),tipoMime:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',extension:'docx'};
 }
 if(formato==='pdf'){
  const bytes=await new Promise((resolve,reject)=>{
   const pdf=new PDFDocument({size:'A4',margin:60,info:{Title:titulo}});
   const pedazos=[];
   pdf.on('data',chunk=>pedazos.push(chunk));pdf.on('error',reject);pdf.on('end',()=>resolve(Buffer.concat(pedazos)));
   pdf.fontSize(16).text(titulo,{align:'center'}).moveDown(2);
   pdf.fontSize(11).text(texto,{align:'left',lineGap:4});pdf.end();
  });
  return {bytes,tipoMime:'application/pdf',extension:'pdf'};
 }
 throw new HttpError(400,'Formato permitido: pdf o docx','INVALID_FORMAT');
}
module.exports={convertir,generarDesdePlantillaDocx};
