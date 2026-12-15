const PizZip=require('pizzip');
const HttpError=require('../utils/HttpError');
const PART='word/document.xml';
const PART_PATTERN=/^word\/(?:document|header\d*|footer\d*|footnotes|endnotes)\.xml$/;
const TAG=/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<\/?[A-Za-z_][\w:.-]*(?:\s[^<>]*?)?\/?>/g;
const ENTITIES={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"};
function decode(value){
 return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi,(token,key)=>{
  if(Object.hasOwn(ENTITIES,key))return ENTITIES[key];
  const number=key[1]?.toLowerCase()==='x'?parseInt(key.slice(2),16):parseInt(key.slice(1),10);
  return Number.isSafeInteger(number)&&number>=0&&number<=0x10ffff?String.fromCodePoint(number):token;
 });
}
function textTokens(xml,from,to){
 const tokens=[],units=[];let text='';
 const regex=/<w:t(?=[\s>])[^>]*>([\s\S]*?)<\/w:t\s*>|<(w:tab|w:br|w:cr)(?=[\s/>])[^>]*\/>/g;
 const inner=xml.slice(from,to);let match;
 while((match=regex.exec(inner))){
  const start=from+match.index;
  if(match[1]!==undefined){
   const contentStart=start+match[0].indexOf('>')+1;
   const token={kind:'text',openStart:start,contentStart,contentEnd:contentStart+match[1].length};tokens.push(token);
   const raw=match[1];const pieces=/&(?:#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);|[\s\S]/gi;let piece;
   while((piece=pieces.exec(raw))){
    const value=decode(piece[0]);
    for(let i=0;i<value.length;i++)units.push({character:value[i],start:contentStart+piece.index,end:contentStart+piece.index+piece[0].length,kind:'text'});
    text+=value;
   }
  }else{
   const character=match[2]==='w:tab'?'\t':'\n';
   const token={kind:'control',start,end:start+match[0].length};tokens.push(token);
   units.push({...token,character});text+=character;
  }
 }
 return {tokens,units,text};
}
function paragraphs(xml,part=PART){
 const results=[],stack=[];let next=0;TAG.lastIndex=0;let token;
 while((token=TAG.exec(xml))){
  const parsed=/^<\s*(\/?)\s*([A-Za-z_][\w:.-]*)/.exec(token[0]);
  if(!parsed||parsed[2]!=='w:p')continue;
  const closing=Boolean(parsed[1]),selfClosing=/\/\s*>$/.test(token[0]);
  if(!closing){
   for(const parent of stack)parent.nested=true;
   const paragraph={part,paragraph:next++,start:token.index,openEnd:token.index+token[0].length,nested:false};
   if(selfClosing){paragraph.closeStart=paragraph.openEnd;paragraph.end=paragraph.openEnd;paragraph.selfClosing=true;results.push(paragraph);}
   else stack.push(paragraph);
  }else if(stack.length){
   const paragraph=stack.pop();paragraph.closeStart=token.index;paragraph.end=token.index+token[0].length;results.push(paragraph);
  }
 }
 if(stack.length)throw new HttpError(422,'El Word contiene párrafos que no se pudieron leer.','INVALID_DOCX_TEMPLATE');
 return results.sort((a,b)=>a.paragraph-b.paragraph).map(paragraph=>({...paragraph,...textTokens(xml,paragraph.openEnd,paragraph.closeStart)}));
}
function inspect(source){
 let zip;try{zip=new PizZip(source);}catch{throw new HttpError(422,'No se pudo leer la copia Word.','INVALID_DOCX_TEMPLATE');}
 const entry=zip.file(PART);if(!entry)throw new HttpError(422,'El Word no contiene un documento principal.','INVALID_DOCX_TEMPLATE');
 const parts=Object.keys(zip.files).filter(name=>PART_PATTERN.test(name)&&!zip.files[name].dir).sort((a,b)=>a===PART?-1:b===PART?1:a.localeCompare(b)).map(part=>{
  const xml=zip.file(part).asText();return {part,xml,paragraphs:paragraphs(xml,part)};
 });
 return {zip,parts,paragraphs:parts.flatMap(part=>part.paragraphs)};
}
function manifest(source){
 return inspect(source).paragraphs.filter(paragraph=>paragraph.part===PART||paragraph.text.trim()).map(paragraph=>({parte:paragraph.part,parrafo:paragraph.paragraph,texto:paragraph.text,editable:!paragraph.nested&&paragraph.text.length<=10000}));
}
function validate(edits){
 if(!Array.isArray(edits)||edits.length>1000)throw new HttpError(400,'Las ediciones manuales no son válidas.','INVALID_MANUAL_EDITS');
 const seen=new Set();let total=0;
 for(const edit of edits){
  if(!edit||typeof edit.parte!=='string'||!PART_PATTERN.test(edit.parte)||!Number.isInteger(edit.parrafo)||edit.parrafo<0||edit.parrafo>10000||typeof edit.antes!=='string'||typeof edit.despues!=='string'||edit.antes.length>10000||edit.despues.length>10000||Object.keys(edit).some(key=>!['parte','parrafo','antes','despues','formato'].includes(key)))throw new HttpError(400,'Una edición manual no es válida.','INVALID_MANUAL_EDITS');
  if(edit.formato!==undefined)require('./WordFormatoService').validate(edit.formato);
  const key=edit.parte+':'+edit.parrafo;if(seen.has(key))throw new HttpError(400,'Un párrafo tiene ediciones manuales repetidas.','INVALID_MANUAL_EDITS');seen.add(key);
  if(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/.test(edit.despues)||(typeof edit.despues.isWellFormed==='function'&&!edit.despues.isWellFormed()))throw new HttpError(400,'El texto contiene caracteres que Word no admite.','INVALID_MANUAL_EDITS');
  total+=edit.antes.length+edit.despues.length;
 }
 if(total>250000)throw new HttpError(413,'Las ediciones manuales superan el límite permitido.','MANUAL_EDITS_TOO_LARGE');
 return edits;
}
function encode(text){return text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').split(/\r\n?|\n/).join('</w:t><w:br/><w:t xml:space="preserve">').split('\t').join('</w:t><w:tab/><w:t xml:space="preserve">');}
function textNode(text){return '<w:t xml:space="preserve">'+encode(text)+'</w:t>';}
function operations(xml,paragraph,after){
 const oldPoints=Array.from(paragraph.text),newPoints=Array.from(after);let prefix=0,suffix=0;
 while(prefix<oldPoints.length&&prefix<newPoints.length&&oldPoints[prefix]===newPoints[prefix])prefix++;
 while(suffix<oldPoints.length-prefix&&suffix<newPoints.length-prefix&&oldPoints[oldPoints.length-1-suffix]===newPoints[newPoints.length-1-suffix])suffix++;
 const start=oldPoints.slice(0,prefix).join('').length,end=oldPoints.slice(0,oldPoints.length-suffix).join('').length;
 const replacement=newPoints.slice(prefix,newPoints.length-suffix).join('');
 if(start===end&&!replacement)return [];
 const units=paragraph.units;
 if(start<end){
  const ranges=[...new Map(units.slice(start,end).map(unit=>[unit.start+':'+unit.end,unit])).values()];
  const first=ranges[0];
  return ranges.map(range=>({start:range.start,end:range.end,text:range===first?(range.kind==='text'?encode(replacement):textNode(replacement)):''}));
 }
 const next=units[start],previous=units[start-1];
 if(next)return [{start:next.start,end:next.start,text:next.kind==='text'?encode(replacement):textNode(replacement)}];
 if(previous)return [{start:previous.end,end:previous.end,text:previous.kind==='text'?encode(replacement):textNode(replacement)}];
 const empty=paragraph.tokens.find(token=>token.kind==='text');
 if(empty)return [{start:empty.contentStart,end:empty.contentStart,text:encode(replacement)}];
 const run='<w:r>'+textNode(replacement)+'</w:r>';
 if(paragraph.selfClosing){const opening=xml.slice(paragraph.start,paragraph.end).replace(/\/\s*>$/,'>');return [{start:paragraph.start,end:paragraph.end,text:opening+run+'</w:p>'}];}
 return [{start:paragraph.closeStart,end:paragraph.closeStart,text:run}];
}
function apply(source,edits=[]){
 validate(edits);const effective=edits.filter(edit=>edit.antes!==edit.despues||Object.keys(edit.formato||{}).length);if(!effective.length)return Buffer.from(source);
 const document=inspect(source),patchesByPart=new Map();
 for(const edit of effective){
  const part=document.parts.find(part=>part.part===edit.parte);
  const paragraph=part?.paragraphs.find(paragraph=>paragraph.paragraph===edit.parrafo);
  if(!paragraph||paragraph.nested)throw new HttpError(409,'No se pudo ubicar el párrafo editado. Recarga la hoja antes de continuar.','MANUAL_EDIT_TARGET_CHANGED');
  const textChanged=edit.antes!==edit.despues;
  if(textChanged&&paragraph.text!==edit.antes)throw new HttpError(409,'El párrafo cambió desde que lo editaste. Tus cambios se conservan; recarga la hoja para combinarlos.','MANUAL_EDIT_TARGET_CHANGED',{parte:edit.parte,parrafo:edit.parrafo});
  const changes=textChanged?operations(part.xml,paragraph,edit.despues):[];
  for(const token of paragraph.tokens.filter(token=>token.kind==='text'&&changes.some(change=>change.start>=token.contentStart&&change.start<=token.contentEnd))){
   const opening=part.xml.slice(token.openStart,token.contentStart);
   const attribute=/xml:space\s*=\s*["']([^"']*)["']/.exec(opening);
   if(!attribute)changes.push({start:token.contentStart-1,end:token.contentStart-1,text:' xml:space="preserve"'});
   else if(attribute[1]!=='preserve')changes.push({start:token.openStart+attribute.index,end:token.openStart+attribute.index+attribute[0].length,text:'xml:space="preserve"'});
  }
  if(!patchesByPart.has(part.part))patchesByPart.set(part.part,[]);
  patchesByPart.get(part.part).push(...changes);
 }
 if(![...patchesByPart.values()].some(patches=>patches.length)&&!effective.some(edit=>edit.formato))return Buffer.from(source);
 for(const [part,patches] of patchesByPart){
  let xml=document.parts.find(item=>item.part===part).xml;
  for(const patch of patches.sort((a,b)=>b.start-a.start))xml=xml.slice(0,patch.start)+patch.text+xml.slice(patch.end);
  document.zip.file(part,xml);
 }
 for(const part of document.parts){
  const formatted=effective.filter(edit=>edit.parte===part.part&&Object.keys(edit.formato||{}).length);
  if(!formatted.length)continue;
  let xml=document.zip.file(part.part).asText();
  const current=paragraphs(xml,part.part);
  const patches=formatted.map(edit=>{
   const paragraph=current.find(item=>item.paragraph===edit.parrafo);
   return {start:paragraph.start,end:paragraph.end,text:require('./WordFormatoService').apply(xml.slice(paragraph.start,paragraph.end),edit.formato)};
  });
  for(const patch of patches.sort((a,b)=>b.start-a.start))xml=xml.slice(0,patch.start)+patch.text+xml.slice(patch.end);
  document.zip.file(part.part,xml);
 }
 return document.zip.generate({type:'nodebuffer',compression:'DEFLATE'});
}
function isManualField(edits,field){
 const locator=field.ubicacion?.docx_locator;
 return Boolean(locator&&(edits||[]).some(edit=>edit.antes!==edit.despues&&edit.parte===locator.parte&&edit.parrafo===locator.parrafo));
}
function assertFieldChanges(draft,updates,fields){
 const edited=new Set((draft.manualEdits||[]).filter(edit=>edit.antes!==edit.despues).map(edit=>edit.parte+':'+edit.parrafo));
 for(const field of fields){
  if(!Object.hasOwn(updates,field.clave)||String(updates[field.clave]??'')===String(draft.formData?.[field.clave]??''))continue;
  const location=field.ubicacion?.docx_locator;
  if(location&&edited.has(location.parte+':'+location.parrafo))throw new HttpError(409,'Ese campo está dentro de un párrafo que editaste en la hoja. Modifícalo directamente allí para conservar tus cambios manuales.','MANUAL_FIELD_CONFLICT',{clave:field.clave,parte:location.parte,parrafo:location.parrafo});
 }
}
module.exports={manifest,apply,validate,isManualField,assertFieldChanges};
