const PDFDocument=require('pdfkit');
const {Document,Packer,Paragraph,TextRun,HeadingLevel}=require('docx');
const Docxtemplater=require('docxtemplater');
const PizZip=require('pizzip');
const {PDFDocument:PdfLibDocument,StandardFonts,rgb}=require('pdf-lib');
const HttpError=require('../utils/HttpError');
const {validarValores,camposPendientes}=require('./PlantillaCamposService');
const DocxLocator=require('./DocxLocatorService');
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
function prepararAnclasDocx(zip,campos,values){
 const resolved=DocxLocator.resolveFields(zip.generate({type:'nodebuffer'}),campos);
 return DocxLocator.prepareMarkers(zip,resolved.fields,values);
}
function generarDocxConCampos(source,campos,values){
 try{
  const zip=new PizZip(source);
  const internalValues=prepararAnclasDocx(zip,campos,values);
  const encode=value=>String(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').split(/\r\n?|\n/).join('</w:t><w:br/><w:t xml:space="preserve">');
  for(const entry of zip.file(/^word\/.*\.xml$/)){
   const xml=entry.asText();
   const filled=xml.replace(/<w:t(\s[^>]*)?>([\s\S]*?)<\/w:t>/g,(token,attributes='',text)=>{
    let changed=false;
    const replaced=text.replace(/\{(__DOCUMIN_[a-zA-Z0-9_]+__)\}/g,(marker,key)=>{
     if(!Object.hasOwn(internalValues,key))return marker;
     changed=true;return encode(internalValues[key]);
    });
    if(!changed)return token;
    if(!/\bxml:space\s*=/.test(attributes))attributes+=' xml:space="preserve"';
    return '<w:t'+attributes+'>'+replaced+'</w:t>';
   });
   if(filled!==xml)zip.file(entry.name,filled);
  }
  return {bytes:zip.generate({type:'nodebuffer',compression:'DEFLATE'}),tipoMime:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',extension:'docx'};
 }catch(error){
  if(error instanceof HttpError)throw error;
  throw new HttpError(422,'No se pudo completar la copia DOCX sin alterar el original','INVALID_DOCX_TEMPLATE');
 }
}
function wrapLine(text,font,size,width){
 const words=String(text).split(/\s+/).filter(Boolean);
 if(!words.length)return [''];
 const lines=[];
 let line='';
 for(const word of words){
  const candidate=line?`${line} ${word}`:word;
  if(font.widthOfTextAtSize(candidate,size)<=width){line=candidate;continue;}
  if(line)lines.push(line);
  line='';
  if(font.widthOfTextAtSize(word,size)<=width){line=word;continue;}
  let chunk='';
  for(const character of Array.from(word)){
   const next=chunk+character;
   if(font.widthOfTextAtSize(next,size)>width){
    if(!chunk)throw new HttpError(422,'El texto no cabe en la ubicación de la plantilla','TEMPLATE_FIELD_OVERFLOW');
    lines.push(chunk);
    chunk=character;
   }else chunk=next;
  }
  line=chunk;
 }
 if(line)lines.push(line);
 return lines;
}
function ajustarTexto(text,font,width,height,ubicacion){
 if(width<=0||height<=0)throw new HttpError(422,'La ubicación del campo no tiene dimensiones válidas','TEMPLATE_FIELD_POSITION_INVALID');
 const maxLines=ubicacion.lineas_maximas||1;
 const startSize=ubicacion.tamano_fuente||11;
 for(let size=startSize;size>=6;size-=0.5){
  const lines=String(text).split(/\r?\n/).flatMap(line=>wrapLine(line,font,size,width));
  if(lines.length<=maxLines&&lines.length*size*1.2<=height){
   return {lines,size,lineHeight:size*1.2};
  }
 }
 throw new HttpError(422,'El valor no cabe en el espacio de la plantilla. Acórtalo antes de exportar.','TEMPLATE_FIELD_OVERFLOW');
}
function alinearX(alineacion,line,font,size,x,width){
 const textWidth=font.widthOfTextAtSize(line,size);
 if(alineacion==='center')return x+Math.max(0,(width-textWidth)/2);
 if(alineacion==='right')return x+Math.max(0,width-textWidth);
 return x;
}
function dibujarTexto(page,font,text,ubicacion,box){
 const {lines,size,lineHeight}=ajustarTexto(text,font,box.width,box.height,ubicacion);
 const top=box.y+box.height;
 lines.forEach((line,index)=>{
  page.drawText(line,{
   x:alinearX(ubicacion.alineacion,line,font,size,box.x,box.width),
   y:top-size-(index*lineHeight),
   size,
   font,
   color:rgb(0,0,0),
   maxWidth:box.width,
  });
 });
}
function posicionPdf(page,ubicacion){
 if(!ubicacion||!['pdf_position','image_position'].includes(ubicacion.tipo)||ubicacion.ancho<=0||ubicacion.alto<=0){
  throw new HttpError(422,'El campo no tiene una posición de salida válida','TEMPLATE_FIELD_POSITION_INVALID');
 }
 const {width,height}=page.getSize();
 const x=width*ubicacion.x/1000;
 const top=height*ubicacion.y/1000;
 const boxWidth=width*ubicacion.ancho/1000;
 const boxHeight=height*ubicacion.alto/1000;
 if(x+boxWidth>width||top+boxHeight>height)throw new HttpError(422,'La posición del campo excede los límites de la página','TEMPLATE_FIELD_POSITION_INVALID');
 return {x,y:height-top-boxHeight,width:boxWidth,height:boxHeight};
}
async function rellenarPdf(pdf,campos,values){
 const font=await pdf.embedFont(StandardFonts.Helvetica);
 const form=pdf.getForm();
 const changedFormFields=[];
 for(const campo of campos){
  const value=values[campo.clave]||'';
  if(!value)continue;
  const ubicacion=campo.ubicacion;
  if(ubicacion?.tipo==='pdf_form'){
   if(!ubicacion.nombre_campo_pdf)throw new HttpError(422,`El campo "${campo.etiqueta}" no tiene un nombre de formulario PDF`,'TEMPLATE_FIELD_POSITION_INVALID');
   let pdfField;
   try{pdfField=form.getField(ubicacion.nombre_campo_pdf);}
   catch{throw new HttpError(422,`No se encontró el campo PDF "${ubicacion.nombre_campo_pdf}"`,'TEMPLATE_FIELD_POSITION_INVALID');}
   if(typeof pdfField.setText==='function'){
    const maxLength=pdfField.getMaxLength?.();
    if(maxLength&&Array.from(value).length>maxLength)throw new HttpError(422,`El campo PDF "${campo.etiqueta}" excede su longitud`,'TEMPLATE_FIELD_TOO_LONG');
    const widget=pdfField.acroField.getWidgets()[0];
    const rect=widget?.getRectangle?.();
    if(rect){
     const fit=ajustarTexto(value,font,rect.width,rect.height,ubicacion);
     pdfField.setFontSize?.(fit.size);
    }
    pdfField.setText(value);
    changedFormFields.push(pdfField);
    continue;
   }
   if(typeof pdfField.select==='function'){
    pdfField.select(value);
    formChanged=true;
    continue;
   }
   throw new HttpError(422,`El campo PDF "${campo.etiqueta}" no admite texto ni selección`,'TEMPLATE_FIELD_POSITION_INVALID');
  }
  const pageIndex=(ubicacion?.pagina||0)-1;
  const page=pdf.getPages()[pageIndex];
  if(!page)throw new HttpError(422,`No existe la página configurada para "${campo.etiqueta}"`,'TEMPLATE_FIELD_POSITION_INVALID');
  dibujarTexto(page,font,value,ubicacion,posicionPdf(page,ubicacion));
 }
 for(const pdfField of changedFormFields)pdfField.updateAppearances?.(font);
 return {
  bytes:Buffer.from(await pdf.save({updateFieldAppearances:false})),
  tipoMime:'application/pdf',
  extension:'pdf',
 };
}
async function generarPdfConCampos(source,campos,values){
 let pdf;
 try{pdf=await PdfLibDocument.load(source);}
 catch{throw new HttpError(422,'No se pudo leer el PDF original de la plantilla','INVALID_TEMPLATE_PDF');}
 return rellenarPdf(pdf,campos,values);
}
async function generarPdfDesdeImagen(source,campos,values){
 let imagen;
 try{
  const sharp=require('sharp');
  const result=await sharp(source).rotate().png().toBuffer({resolveWithObject:true});
  imagen={bytes:result.data,width:result.info.width,height:result.info.height};
 }catch{throw new HttpError(422,'No se pudo preparar la imagen original de la plantilla','INVALID_TEMPLATE_IMAGE');}
 const pdf=await PdfLibDocument.create();
 const embedded=await pdf.embedPng(imagen.bytes);
 const scale=Math.min(72/96,14400/imagen.width,14400/imagen.height);
 const width=imagen.width*scale,height=imagen.height*scale;
 const page=pdf.addPage([width,height]);
 page.drawImage(embedded,{x:0,y:0,width,height});
 return rellenarPdf(pdf,campos,values);
}
async function renderizarPlantillaOriginal({source,mimeType,fields=[],values,manualEdits=[],allowPending=false}){
 const normalizados=validarValores(fields,values||{});
 const pendientes=camposPendientes(fields.filter(field=>!require('./WordEdicionService').isManualField(manualEdits,field)),normalizados);
if(pendientes.length&&!allowPending)throw new HttpError(422,'Completa los campos obligatorios antes de generar el documento final','REQUIRED_TEMPLATE_FIELDS',{campos:pendientes});
 const activos=fields.filter(campo=>String(normalizados[campo.clave]??'').trim());
 if(mimeType==='application/vnd.openxmlformats-officedocument.wordprocessingml.document'){
  const output=activos.length?generarDocxConCampos(source,activos,normalizados):{bytes:Buffer.from(source),tipoMime:mimeType,extension:'docx'};
  if(manualEdits.length)output.bytes=require('./WordEdicionService').apply(output.bytes,manualEdits);
  return output;
 }
 if(manualEdits.length)throw new HttpError(400,'La edición directa de la hoja requiere un archivo Word DOCX.','WORD_EDITOR_NOT_AVAILABLE');
 if(mimeType==='application/pdf'){
  if(!activos.length)return {bytes:Buffer.from(source),tipoMime:mimeType,extension:'pdf'};
  return generarPdfConCampos(source,activos,normalizados);
 }
 if(mimeType.startsWith('image/'))return generarPdfDesdeImagen(source,activos,normalizados);
 throw new HttpError(415,'El formato de plantilla no admite exportación con conservación del original','UNSUPPORTED_TEMPLATE_FORMAT');
}
function asegurarMarcadorContenido(zip){
 const archivo=zip.file('word/document.xml');
 if(!archivo)throw new HttpError(422,'La plantilla DOCX no contiene un documento principal válido','INVALID_DOCX_TEMPLATE');
 const xml=archivo.asText();
 const parrafos=[...xml.matchAll(/<w:p(?=[\s>])[^>]*>[\s\S]*?<\/w:p>/g)];
 const tieneMarcador=parrafos.some(([parrafo])=>{
  const texto=[...parrafo.matchAll(/<w:t(?=[\s>])[^>]*>([\s\S]*?)<\/w:t>/g)]
   .map(([,fragmento])=>fragmento).join('');
  return texto.includes('{contenido}');
 });
 if(tieneMarcador)return;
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
module.exports={
 convertir,
 generarDesdePlantillaDocx,
 renderizarPlantillaOriginal,
};
