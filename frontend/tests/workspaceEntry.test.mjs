import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';

const source=await readFile(new URL('../src/components/WorkspaceEntry.jsx',import.meta.url),'utf8');
async function fixture(guard){
 let reloads=0;const exports={},ErrorState=()=>null;
 class Component{constructor(props){this.props=props;}setState(update){this.state={...this.state,...update};}}
 const React={Component,lazy:()=>()=>null,Suspense:()=>null,createElement:(type,props,...children)=>({type,props:{...props,children}})};
 const window={__documentaAntesSalir:guard,location:{reload:()=>reloads++}};
 vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText,{
  exports,window,require:name=>name==='react'?{__esModule:true,default:React,...React}:{ErrorState,WorkspaceSkeleton:()=>null},
 });
 const boundary=new exports.WorkspaceBoundary({children:'contenido'});
 return{boundary,exports,ErrorState,reloads:()=>reloads};
}
test('el área conserva el contenido normal y ofrece recuperación con el estado ilustrado tras un fallo de React',async()=>{
 const f=await fixture();assert.equal(f.boundary.render(),'contenido');
 f.boundary.setState(f.exports.WorkspaceBoundary.getDerivedStateFromError(new Error('chunk failed')));
 const error=f.boundary.render().props.children[0];assert.equal(error.type,f.ErrorState);
 assert.ok(error.props.description);await error.props.action.props.onClick();assert.equal(f.reloads(),1);
});
test('recargar tras un fallo respeta la protección de cambios pendientes',async()=>{
 const f=await fixture(async()=>false);await f.boundary.retry();assert.equal(f.reloads(),0);
 assert.equal(f.boundary.state.recovering,false);
});
test('el HTML previo a React tiene carga, error y reintento, y deja de actuar después de hidratar',async()=>{
 const astro=await readFile(new URL('../src/pages/app.astro',import.meta.url),'utf8');
 assert.match(astro,/slot="fallback"/);assert.match(astro,/<noscript>/);assert.match(astro,/offline-bear\.png/);
 const loading={hidden:false},failed={hidden:true},listeners=new Map(),timers=new Map();let retry,reloads=0;
 const boot={isConnected:true,querySelector:selector=>selector.includes('loading')?loading:selector.includes('failed')?failed:{addEventListener:(name,fn)=>{retry=fn;}},setAttribute(){}};
 vm.runInNewContext(astro.match(/<script is:inline>([\s\S]*?)<\/script>/)[1],{
  document:{getElementById:()=>boot,addEventListener:(name,fn)=>listeners.set(name,fn)},
  window:{setTimeout:(fn,ms)=>{timers.set(ms,fn);return ms;},clearTimeout:key=>timers.delete(key),addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name),location:{reload:()=>reloads++}},
 });
 assert.equal(loading.hidden,false);timers.get(15000)();assert.equal(failed.hidden,false);assert.equal(loading.hidden,true);
 retry();assert.equal(reloads,1);
 boot.isConnected=false;listeners.get('astro:hydrate')();assert.equal(timers.size,0);assert.equal(listeners.has('error'),false);
});
