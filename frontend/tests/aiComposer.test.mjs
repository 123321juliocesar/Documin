import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';
const source = await readFile(new URL('../src/components/AIComposer.jsx', import.meta.url), 'utf8');
const code = ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText;
function render(patch = {}) {
  const calls = [], exports = {};
  const React = { createElement:(type,props,...children)=>({type,props:{...props,children}}),useId:()=> 'prompt-test',useRef:()=>({current:{click:()=>calls.push('picker')}}) };
  vm.runInNewContext(code,{exports,require:name=>name==='react'?{__esModule:true,default:React,...React}:new Proxy({},{get:()=>()=>null})});
  const file={id_archivo:3,nombre:'datos.txt',tamano_bytes:20};
  const props={value:'Completa el nombre',onChange:value=>calls.push(['text',value]),onSend:()=>calls.push('send'),provider:'gemini',onProviderChange:value=>calls.push(['provider',value]),providers:{providers:[{id:'gemini',available:true},{id:'openai',available:true}]},attachments:[file],onAttach:()=>{},onRemove:value=>calls.push(['remove',value.id_archivo]),onMicrophone:()=>calls.push('mic'),busy:false,canSend:true,...patch};
  const tree=exports.default(props);
  const find=(node,predicate)=>!node||typeof node!=='object'?null:Array.isArray(node)?node.map(item=>find(item,predicate)).find(Boolean):predicate(node)?node:find(node.props?.children,predicate);
  return {calls,tree,find:predicate=>find(tree,predicate)};
}
test('el selector, micrófono y botón de adjuntar usan sus acciones y el archivo se puede quitar',()=>{
  const view=render();
  view.find(n=>n.props?.['aria-label']==='Proveedor de IA').props.onChange({target:{value:'openai'}});
  view.find(n=>n.props?.['aria-label']==='Agregar archivos').props.onClick();
  view.find(n=>n.props?.['aria-label']==='Dictar mensaje').props.onClick();
  view.find(n=>n.props?.['aria-label']==='Quitar datos.txt').props.onClick();
  view.tree.props.onSubmit({preventDefault(){}});
  assert.deepEqual(view.calls,[['provider','openai'],'picker','mic',['remove',3],'send']);
});
test('no envía durante el dictado ni durante una subida y limita los adjuntos a tres',()=>{
  for(const patch of [{listening:true},{busy:true},{canSend:false}]){
    const view=render(patch);
    view.tree.props.onSubmit({preventDefault(){}});
    assert.equal(view.calls.includes('send'),false);
    assert.equal(view.find(n=>n.props?.['aria-label']==='Enviar al asistente').props.disabled,true);
  }
  const view=render({attachments:Array.from({length:3},(_,index)=>({id_archivo:index,nombre:`archivo${index}.txt`,tamano_bytes:10}))});
  assert.equal(view.find(n=>n.props?.['aria-label']==='Agregar archivos').props.disabled,true);
});
