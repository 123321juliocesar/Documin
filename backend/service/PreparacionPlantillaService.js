const {createHash}=require('node:crypto');
const {PDFDocument}=require('pdf-lib');
const Plantilla=require('../model/Plantilla');
const DocxLocator=require('./DocxLocatorService');
const PlantillaService=require('./PlantillaService');
const HttpError=require('../utils/HttpError');
const DOCX='application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function keyFor(label,used){
 let base=String(label).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'').slice(0,65);
 if(!/^[a-z]/.test(base)||base.length<2)base='campo_'+(base||'dato');
 let key=base,index=2;
 while(used.has(key))key=base+'_'+index++;
 used.add(key);return key;
}
function field(label,key,ubicacion,extra={}){
 return Plantilla.campo.parse({clave:key,etiqueta:label.length<2?'Campo '+label:label.slice(0,150),tipo:'texto',obligatorio:false,significado:'Rellena únicamente el dato indicado por el usuario para '+label,longitud_maxima:255,confianza:1,requiere_confirmacion_visual:false,ubicacion_confirmada:true,ubicacion,...extra});
}
async function detectarExplicitos(buffer,mimeType){
 const fields=[],used=new Set();
 if(mimeType===DOCX){
  for(const paragraph of DocxLocator.inspect(buffer).paragraphs){
   for(const match of paragraph.text.matchAll(/\{\{?\s*([a-zA-Z][a-zA-Z0-9_]{0,79})\s*\}?\}/g)){
    const label=match[1].replace(/_/g,' ');
    fields.push(field(label,keyFor(match[1],used),{tipo:'docx_anchor',texto_ancla:match[0],docx_locator:{parte:paragraph.part,parrafo:paragraph.paragraph,tabla:paragraph.table,fila:paragraph.row,celda:paragraph.cell,inicio:match.index,fin:match.index+match[0].length}}));
   }
  }
 }else if(mimeType==='application/pdf'){
  const pdf=await PDFDocument.load(buffer);
  for(const pdfField of pdf.getForm().getFields()){
   if(typeof pdfField.setText!=='function'&&typeof pdfField.select!=='function')continue;
   const label=pdfField.getName();
   if(label.length>150)continue;
   const options=pdfField.getOptions?.();
   if(options?.some(option=>option.length>100)||options?.length>50)continue;
   fields.push(field(label,keyFor(label,used),{tipo:'pdf_form',nombre_campo_pdf:label,pagina:1},{...(options?.length?{tipo:'seleccion',opciones:options}:{}),longitud_maxima:Math.max(1,Math.min(2000,pdfField.getMaxLength?.()||255))}));
  }
 }
 if(fields.length>100)throw new HttpError(422,'La plantilla contiene más de 100 campos; indica los espacios que deseas completar.','TEMPLATE_FIELDS_LIMIT');
 return fields;
}
async function preparar({buffer,mimeType,nombre,provider,userId,userRole,requestId,allowAI=false}){
 let fields=await detectarExplicitos(buffer,mimeType);
 if(!fields.length&&allowAI){
  const AI=require('./AIService');
  const analysis=await AI.analizarPlantilla({provider,userId,userRole,requestId:requestId?createHash('sha256').update(requestId+':prepare').digest('hex'):undefined,file:{buffer,nombre,tipo_mime:mimeType},textoDocumento:mimeType===DOCX?DocxLocator.inspect(buffer).paragraphs.map(p=>p.text).join('\n'):'',docxStructure:mimeType===DOCX?DocxLocator.structureForModel(buffer):[]});
  fields=analysis.campos.map(campo=>({...campo,obligatorio:false}));
 }
 if(!fields.length)return [];
 const extension=mimeType===DOCX?'docx':mimeType==='application/pdf'?'pdf':nombre.split('.').pop().toLowerCase();
 if(mimeType===DOCX){
  fields=DocxLocator.resolveFields(buffer,fields).fields;
  if(fields.some(campo=>!campo.ubicacion?.docx_locator))throw new HttpError(422,'No se pudo identificar con seguridad dónde rellenar el Word. Indica los campos en la plantilla.','TEMPLATE_FIELD_ANCHOR_AMBIGUOUS');
  fields=fields.map(campo=>({...campo,requiere_confirmacion_visual:false,ubicacion_confirmada:true}));
 }else if(fields.some(campo=>campo.requiere_confirmacion_visual&&!campo.ubicacion_confirmada)){
  throw new HttpError(422,'Indica la ubicación de los campos pendientes para completar el original sin alterar otras áreas.','TEMPLATE_LOCATION_CONFIRMATION_REQUIRED');
 }
 await PlantillaService.validarUbicaciones({buffer,originalname:nombre},extension,fields);
 return fields;
}
module.exports={detectarExplicitos,preparar};
