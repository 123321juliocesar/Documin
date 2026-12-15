import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';
import {findUniqueTextMatch,normalizedTextOffsets} from '../src/lib/templateEditing.js';
import {mergeManualEdit,annotateWordParagraphs,enableParagraphWriting} from '../src/lib/templateEditing.js';

test('editable targets are unique or explicitly disambiguated by their paragraph',()=>{
 assert.equal(findUniqueTextMatch(['Nombre: Ana','Firma: Ana'],'Ana'),null);
 assert.deepEqual(findUniqueTextMatch(['Nombre: Ana','Firma: Ana'],'Ana','Firma: Ana'),{paragraphIndex:1,start:7,length:3});
 assert.equal(findUniqueTextMatch(['Ana Ana'],'Ana','Ana Ana'),null);
 assert.equal(findUniqueTextMatch(['Nombre: Ana'],'Beatriz'),null);
});
test('normalized offsets map whitespace back to the exact DOM text',()=>{
 const raw='  Nombre:\t Ana\n López  ';
 const map=normalizedTextOffsets(raw);
 assert.equal(map.text,'Nombre: Ana López');
 const start=map.text.indexOf('Ana');
 assert.equal(raw.slice(map.offsets[start],map.offsets[start+2]+1),'Ana');
});

function find(node,predicate){
 if(!node||typeof node!=='object')return null;
 if(Array.isArray(node)){for(const child of node){const match=find(child,predicate);if(match)return match;}return null;}
 return predicate(node)?node:find(node.props?.children,predicate);
}
function text(node){return typeof node==='string'?node:Array.isArray(node)?node.map(text).join(''):text(node?.props?.children||'');}
async function openEditor({manualEdits=[],fieldDefinitions,converseDocument}={}){
 const source=await readFile(new URL('../src/components/EditorPage.jsx',import.meta.url),'utf8');
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText;
 const slots=[],effects=[],calls=[];
 let cursor=0;
 const React={Fragment:Symbol(),createElement:(type,props,...children)=>({type,props:{...props,children}}),
  useState(initial){const index=cursor++;if(!slots[index])slots[index]={value:initial};return [slots[index].value,v=>{slots[index].value=typeof v==='function'?v(slots[index].value):v;}];},
  useRef(initial){const index=cursor++;return slots[index]||(slots[index]={current:initial});},
  useCallback(fn,deps){const index=cursor++;const previous=slots[index];if(!previous||deps.some((value,i)=>!Object.is(previous.deps[i],value)))slots[index]={fn,deps};return slots[index].fn;},
  useEffect(fn,deps){const index=cursor++;const previous=slots[index];if(!previous||!deps||deps.some((value,i)=>!Object.is(previous.deps?.[i],value))){slots[index]={deps};effects.push(fn);}},
 };
 const fields=fieldDefinitions||[{clave:'nombre',etiqueta:'Nombre',tipo:'texto',longitud_maxima:255,ubicacion:{tipo:'docx_anchor',texto_ancla:'{nombre}'}}];
 let failSave=false;
 const stored={id_documento:1,nombre:'Solicitud',estado:'borrador',contenido:{revision:0,formData:{},manualEdits,contenidoBaseAplicado:true,plantillaSnapshot:{mimeArchivoOriginal:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',estructura:{modo:'campos',campos:fields}}}};
 const documentData={blob:new Blob(['word'],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}),paragraphs:[{parte:'word/document.xml',parrafo:0,texto:'Nombre: {nombre}'}]};
 const api=new Proxy({doc:async()=>structuredClone(stored),files:async()=>[],versions:async()=>[],converseDocument,aiProviders:async()=>({defaultProvider:'gemini',providers:[{id:'gemini',available:true},{id:'openai',available:true}]}),autosave:async(id,payload)=>{
  calls.push(['save',JSON.parse(JSON.stringify(payload))]);
  if(failSave){failSave=false;throw new Error('No se pudo guardar');}
  const revision=stored.contenido.revision+1;
  stored.contenido={...stored.contenido,...JSON.parse(JSON.stringify(payload)),revision};
  return {revision};
 },previewDoc:async()=>{calls.push(['document']);return new Blob(['word']);}}, {get(target,name){
  if(name in target)return target[name];
  if(/editor/i.test(String(name)))return async()=>{calls.push(['editor']);return structuredClone(documentData);};
  throw new Error('Unexpected API method: '+String(name));
 }});
 const TemplateDocumentEditor=()=>null,AIComposer=()=>null,DocumentConversation=()=>null,Stub=()=>null, exports={},timers=new Map();
 let number=0;
 vm.runInNewContext(code,{exports,AbortController,DOMException,Blob,URL,atob,Uint8Array,window:{addEventListener(){},removeEventListener(){}},setTimeout:fn=>{timers.set(++number,fn);return number;},clearTimeout:id=>timers.delete(id),require(name){
  if(name==='react')return {__esModule:true,default:React,...React};
  if(name.endsWith('/api.js'))return {api};
  if(name.endsWith('/TemplateDocumentEditor.jsx'))return {__esModule:true,default:TemplateDocumentEditor};
  if(name.endsWith('/AIComposer.jsx'))return {__esModule:true,default:AIComposer};
  if(name.endsWith('/DocumentConversation.jsx'))return {__esModule:true,default:DocumentConversation};
  if(name.endsWith('/templateEditing.js'))return {mergeManualEdit};
  if(name.endsWith('/aiQuota.js'))return {formatAiQuota:()=>'',formatAiQuotaError:e=>e.message};
  return new Proxy({__esModule:true,default:Stub},{get:(obj,key)=>obj[key]||Stub});
 }});
 const render=()=>{cursor=0;return exports.default({id:1,navigate(){},notify(){},refresh(){}});};
 render();while(effects.length)effects.shift()();
 await new Promise(setImmediate);
 return {render,calls,stored,documentData,failNextSave(){failSave=true;},editor(){return find(render(),node=>node.type===TemplateDocumentEditor)?.props;},composer(){return find(render(),node=>node.type===AIComposer)?.props;},chat(){return find(render(),node=>node.type===DocumentConversation)?.props;},TemplateDocumentEditor};
}

test('the main editor loads the template once and field edits persist before rendering the Word copy',async()=>{
 const {render,calls,TemplateDocumentEditor}=await openEditor();
 let tree=render();
 const editor=find(tree,node=>node.type===TemplateDocumentEditor);
 assert.ok(editor,'template is mounted in the primary editor');
 assert.equal(text(tree).includes('Vista previa actualizada'),false);
 assert.equal(calls.length,0,'no duplicate lower preview is requested');
 assert.equal(editor.props.format,'docx');
 editor.props.onFieldChange('nombre','Ana López');
 await editor.props.loadDocument(new AbortController().signal);
 assert.equal(calls.length,2);
 assert.equal(calls[0][0],'save');
 assert.equal(calls[0][1].formData.nombre,'Ana López');
 assert.equal(calls[1][0],'editor');
 tree=render();
 assert.equal(find(tree,node=>node.type===TemplateDocumentEditor).props.values.nombre,'Ana López');
});

const manualEdit={parte:'word/document.xml',parrafo:0,antes:'Nombre: {nombre}',despues:'Nombre: Ana López'};
const plain=value=>JSON.parse(JSON.stringify(value));

test('direct typing preserves the first paragraph baseline and saves its latest text before loading the editor',async()=>{
 const page=await openEditor();
 assert.equal(typeof page.editor().onManualEdit,'function');
 page.editor().onManualEdit(manualEdit);
 page.editor().onManualEdit({...manualEdit,antes:'Nombre: Ana López',despues:'Nombre: Beatriz Pérez'});
 assert.deepEqual(plain(page.editor().manualEdits),[{...manualEdit,despues:'Nombre: Beatriz Pérez'}]);
 const loaded=await page.editor().loadDocument(new AbortController().signal);
 assert.equal(page.calls[0][0],'save');
 assert.equal(page.calls[0][1].manualEdits[0].antes,'Nombre: {nombre}');
 assert.equal(page.calls[0][1].manualEdits[0].despues,'Nombre: Beatriz Pérez');
 assert.equal(page.calls[1][0],'editor');
 assert.ok(loaded.blob instanceof Blob);
 assert.deepEqual(plain(loaded.paragraphs),page.documentData.paragraphs);
 assert.equal(await loaded.blob.text(),'word');
 assert.deepEqual(page.stored.contenido.manualEdits,page.calls[0][1].manualEdits);
});

test('editing another field preserves manual paragraphs that were loaded from the saved document',async()=>{
 const page=await openEditor({manualEdits:[manualEdit]});
 assert.deepEqual(plain(page.editor().manualEdits),[manualEdit]);
 page.editor().onFieldChange('nombre','Ana');
 await page.editor().loadDocument(new AbortController().signal);
 assert.deepEqual(page.calls[0][1].manualEdits,[manualEdit]);
 assert.equal(page.calls[0][1].formData.nombre,'Ana');
});

test('a manually edited paragraph disables its form fields without blocking fields in another paragraph',async()=>{
 const fieldDefinitions=[
  {clave:'nombre',etiqueta:'Nombre',tipo:'texto',obligatorio:true,longitud_maxima:255,ubicacion:{tipo:'docx_anchor',texto_ancla:'{nombre}',docx_locator:{parte:'word/document.xml',parrafo:0}}},
  {clave:'direccion',etiqueta:'Dirección',tipo:'texto',obligatorio:true,longitud_maxima:255,ubicacion:{tipo:'docx_anchor',texto_ancla:'{direccion}',docx_locator:{parte:'word/document.xml',parrafo:1}}},
 ];
 const page=await openEditor({manualEdits:[manualEdit],fieldDefinitions});
 find(page.render(),node=>node.type==='button'&&text(node).includes('Datos y versiones')).props.onClick();
 const tree=page.render();
 const locked=find(tree,node=>node.type==='input'&&node.props.id==='f-nombre');
 const available=find(tree,node=>node.type==='input'&&node.props.id==='f-direccion');
 assert.ok(locked);
 assert.ok(available);
 assert.equal(locked.props.disabled,true);
 assert.equal(locked.props.required,false);
 assert.equal(locked.props['aria-invalid'],undefined);
 assert.equal(available.props.disabled,false);
 assert.equal(available.props.required,true);
 assert.equal(available.props['aria-invalid'],true);
 assert.ok(text(tree).includes('Edita este párrafo directamente en la hoja'));
});

test('undoing typed text back to its original value clears the manual replacement on the server',async()=>{
 const page=await openEditor({manualEdits:[manualEdit]});
 page.editor().onManualEdit({...manualEdit,antes:manualEdit.despues,despues:manualEdit.antes});
 assert.deepEqual(plain(page.editor().manualEdits),[]);
 await page.editor().loadDocument(new AbortController().signal);
 assert.deepEqual(page.calls[0][1].manualEdits,[]);
 assert.deepEqual(page.stored.contenido.manualEdits,[]);
});

test('a failed save keeps typed paragraphs and does not load a stale editor document',async()=>{
 const page=await openEditor();
 page.editor().onManualEdit(manualEdit);
 page.failNextSave();
 await assert.rejects(page.editor().loadDocument(new AbortController().signal),/No se pudo guardar/);
 assert.deepEqual(plain(page.editor().manualEdits),[manualEdit]);
 assert.deepEqual(page.calls.map(call=>call[0]),['save']);
 await page.editor().loadDocument(new AbortController().signal);
 assert.deepEqual(page.calls.map(call=>call[0]),['save','save','editor']);
 assert.equal(page.calls[1][1].revisionEsperada,0);
 assert.deepEqual(page.calls[1][1].manualEdits,[manualEdit]);
});

test('el chat muestra la consulta antes de recibir la respuesta, evita envíos duplicados y continúa el historial',async()=>{
 let finish;
 const requests=[];
 const page=await openEditor({converseDocument:async(id,body)=>{
  requests.push({id,...body});
  return new Promise(resolve=>{finish=resolve;});
 }});
 assert.equal(text(page.render()).includes('Asistente inteligente'),false);
 assert.equal(text(page.render()).includes('Datos del documento'),false);
 page.composer().onProviderChange('openai');
 page.composer().onChange('Completa el nombre con Ana');
 const composer=page.composer();
 const pending=composer.onSend({preventDefault(){}});
 await composer.onSend({preventDefault(){}});
 await new Promise(setImmediate);
 assert.equal(requests.length,1);
 assert.equal(requests[0].provider,'openai');
 assert.deepEqual(plain(page.chat().messages),[{role:'user',content:'Completa el nombre con Ana'}]);
 assert.equal(page.chat().sending,true);
 assert.equal(page.composer().value,'');
 const first=[{role:'user',content:'Completa el nombre con Ana'},{role:'assistant',content:'Completé el nombre.'}];
 finish({revision:1,formData:{nombre:'Ana'},conversacion:first,undoAvailable:true});
 await pending;
 assert.deepEqual(plain(page.chat().messages),first);
 assert.equal(page.chat().sending,false);
 assert.equal(page.editor().values.nombre,'Ana');
 page.composer().onChange('Ahora cambia el nombre a Beatriz');
 const second=page.composer().onSend({preventDefault(){}});
 await new Promise(setImmediate);
 assert.equal(page.chat().messages.length,3);
 const history=[...first,{role:'user',content:'Ahora cambia el nombre a Beatriz'},{role:'assistant',content:'Listo, actualicé el nombre a Beatriz.'}];
 finish({revision:2,formData:{nombre:'Beatriz'},conversacion:history,undoAvailable:true});
 await second;
 assert.deepEqual(plain(page.chat().messages),history);
 assert.equal(page.editor().values.nombre,'Beatriz');
});

test('una consulta fallida conserva el texto y se puede reintentar sin duplicar su mensaje',async()=>{
 let attempts=0;
 const page=await openEditor({converseDocument:async()=>{
  if(++attempts===1)throw new Error('El proveedor está tardando demasiado.');
  return {revision:1,respuesta:'Listo.',formData:{nombre:'Ana'},undoAvailable:true};
 }});
 page.composer().onChange('Completa el nombre con Ana');
 await page.composer().onSend({preventDefault(){}});
 assert.equal(page.chat().error,'El proveedor está tardando demasiado.');
 assert.equal(page.composer().value,'Completa el nombre con Ana');
 assert.equal(page.chat().messages.length,1);
 await page.chat().onRetry({preventDefault(){}});
 assert.equal(page.chat().messages.length,2);
 assert.equal(page.chat().error,'');
 assert.equal(page.chat().messages[1].content,'Listo.');
 assert.equal(page.composer().value,'');
});

test('manual paragraph merges preserve other paragraphs and never mutate earlier saved values',()=>{
 const first=Object.freeze({...manualEdit});
 const other=Object.freeze({...manualEdit,parrafo:2,antes:'Otro párrafo',despues:'Otro texto'});
 const original=Object.freeze([first,other]);
 const merged=mergeManualEdit(original,{...manualEdit,antes:'Nombre: Ana López',despues:'Nombre: Beatriz'});
 assert.deepEqual(original,[manualEdit,{...manualEdit,parrafo:2,antes:'Otro párrafo',despues:'Otro texto'}]);
 assert.deepEqual(merged.find(edit=>edit.parrafo===0),{...manualEdit,despues:'Nombre: Beatriz'});
 assert.equal(merged.find(edit=>edit.parrafo===2),other);
 assert.deepEqual(mergeManualEdit(merged,{...manualEdit,despues:manualEdit.antes}),[other]);
});

test('paragraph IDs follow Word body order including tables and empty paragraphs without touching headers',()=>{
 const first={type:'paragraph',className:'original-style',children:[{type:'text',text:'Uno'}]};
 const inTable={type:'paragraph',children:[]};
 const last={type:'paragraph',children:[{type:'text',text:'Tres'}]};
 const header={type:'paragraph',className:'header-style',children:[]};
 const model={documentPart:{body:{type:'document',children:[first,{type:'table',children:[{type:'row',children:[{type:'cell',children:[inTable]}]}]},last]}},parts:[{path:'word/header1.xml',rootElement:{children:[header]}}]};
 assert.equal(annotateWordParagraphs(model),3);
 assert.match(first.className,/\boriginal-style\b/);
 assert.match(first.className,/\bdocumenta-paragraph-0\b/);
 assert.match(inTable.className,/\bdocumenta-paragraph-1\b/);
 assert.match(last.className,/\bdocumenta-paragraph-2\b/);
 assert.equal(header.className,'header-style');
});

function paragraph(index,textContent,{drawing=false}={}){
 const attributes={};
 return {className:`docx documenta-paragraph documenta-paragraph-${index}`,textContent,dataset:{},classList:{add(){}},querySelector:()=>drawing?{}:null,setAttribute:(key,value)=>{attributes[key]=value;},attributes};
}
test('only matching body paragraphs become editable; blank text is writable and drawings remain protected',()=>{
 const nodes=[paragraph(0,'  Nombre:\tAna  '),paragraph(1,''),paragraph(2,'Texto diferente'),paragraph(3,'Imagen',{drawing:true}),paragraph(4,'No autorizado')];
 const metadata=[{parte:'word/document.xml',parrafo:0,texto:'Nombre: Ana'},{parte:'word/document.xml',parrafo:1,texto:''},{parte:'word/document.xml',parrafo:2,texto:'Texto esperado'},{parte:'word/document.xml',parrafo:3,texto:'Imagen'},{parte:'word/header1.xml',parrafo:4,texto:'No autorizado'}];
 enableParagraphWriting({querySelectorAll:()=>nodes},metadata,false);
 assert.equal(nodes[0].contentEditable,'plaintext-only');
 assert.equal(nodes[0].dataset.wordParagraph,'0');
 assert.equal(nodes[0].dataset.wordBefore,'Nombre: Ana');
 assert.equal(nodes[0].attributes.role,'textbox');
 assert.equal(nodes[0].attributes['aria-multiline'],'true');
 assert.equal(nodes[1].contentEditable,'plaintext-only');
 for(const node of nodes.slice(2))assert.equal(node.contentEditable,undefined);
});
test('read-only mode disables a bound paragraph even if the user has typed unsaved text',()=>{
 const node=paragraph(0,'Texto original');
 const element={querySelectorAll:()=>[node]};
 const metadata=[{parte:'word/document.xml',parrafo:0,texto:'Texto original'}];
 enableParagraphWriting(element,metadata,false);
 node.textContent='Texto escrito ahora';
 enableParagraphWriting(element,metadata,true);
 assert.equal(node.contentEditable,'false');
 assert.equal(node.dataset.wordBefore,'Texto original');
});
