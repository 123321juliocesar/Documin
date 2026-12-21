import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';

const source=await readFile(new URL('../src/components/ConnectionStatus.jsx',import.meta.url),'utf8');
const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText;
const offlineSource=await readFile(new URL('../src/components/OfflineState.jsx',import.meta.url),'utf8');
function setup(fetchImpl=async()=>({ok:true}),earlyFailure=false){
 const slots=[],effects=[],events=new Map(),calls=[],timers=new Map();let cursor=0,number=0;
 const React={createElement:(type,props,...children)=>({type,props:{...props,children}}),
  useState(initial){const i=cursor++;if(!(i in slots))slots[i]=initial;return[slots[i],next=>{slots[i]=typeof next==='function'?next(slots[i]):next;}];},
  useRef(initial){const i=cursor++;return slots[i]||=( {current:initial});},
  useEffect(fn){const i=cursor++;if(!slots[i]){slots[i]=true;effects.push(fn);}},
 };
 const navigator={onLine:true},exports={};
 const offlineExports={};
 vm.runInNewContext(ts.transpileModule(offlineSource,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText,{exports:offlineExports,require:()=>({__esModule:true,default:React,...React})});
 const dispatched=[];
 const window={__documentaConnectionFailure:earlyFailure?{probeUrl:'http://localhost:3000/api/tipos-documento'}:null,dispatchEvent:event=>{dispatched.push(event.type);events.get(event.type)?.();},addEventListener:(key,fn)=>events.set(key,fn),removeEventListener:key=>events.delete(key),setTimeout:fn=>{timers.set(++number,fn);return number;},clearTimeout:id=>timers.delete(id)};
 vm.runInNewContext(code,{exports,window,navigator,Event,AbortController,fetch:(...args)=>{calls.push(args);return fetchImpl(...args);},require:name=>name.endsWith('OfflineState.jsx')?{__esModule:true,default:offlineExports.default}:({__esModule:true,default:React,...React})});
 const expand=node=>!node||typeof node!=='object'?node:Array.isArray(node)?node.map(expand):typeof node.type==='function'?expand(node.type(node.props)):{...node,props:{...node.props,children:expand(node.props.children)}};
 const render=()=>{cursor=0;const tree=expand(exports.default());while(effects.length)effects.shift()();return tree;};
 render();
 const find=(node,predicate)=>!node||typeof node!=='object'?null:Array.isArray(node)?node.map(child=>find(child,predicate)).find(Boolean):predicate(node)?node:find(node.props.children,predicate);
 const button=()=>find(render(),node=>node.type==='button'&&node.props.className.includes('offline-retry'));
 return {render,button,calls,timers,dispatched,failServer(){window.__documentaConnectionFailure={probeUrl:'http://localhost:3000/api/tipos-documento'};window.dispatchEvent(new Event('documenta:connection-failed'));},disconnect(){navigator.onLine=false;events.get('offline')();},connect(){navigator.onLine=true;events.get('online')();},navigator,
  close(){find(render(),node=>node.type==='button'&&node.props.className.includes('offline-dismiss')).props.onClick();}};
}

test('el osito se carga antes del corte y el aviso aparece y se puede cerrar sin desmontar formularios',()=>{
 const app=setup();assert.equal(app.render().props.hidden,true);
 const tree=app.render();const art=tree.props.children[1].props.children[0];
 assert.equal(art.props.children[1].props.src,'/offline-bear.png');
 assert.equal(art.props.children[1].props.loading,'eager');
 app.disconnect();assert.equal(app.render().props.hidden,false);
 app.close();assert.equal(app.render().props.hidden,true);
 app.connect();app.disconnect();assert.equal(app.render().props.hidden,false);
 assert.equal(app.calls.length,0);
});

test('un fallo del backend muestra el osito aunque navigator.onLine sea true y comprueba el backend al reintentar',async()=>{
 const app=setup();app.failServer();assert.equal(app.navigator.onLine,true);assert.equal(app.render().props.hidden,false);
 assert.equal(app.render().props['aria-label'],'No podemos conectar con el servidor');
 app.disconnect();assert.equal(app.render().props['aria-label'],'Sin conexión a internet');
 app.connect();assert.equal(app.render().props.hidden,false);
 await app.button().props.onClick();assert.equal(app.render().props.hidden,true);
 assert.equal(app.calls[0][0],'http://localhost:3000/api/tipos-documento');
 assert.equal(app.calls[0][1].credentials,'omit');assert.equal(app.calls[0][1].body,undefined);
 assert.ok(app.dispatched.includes('documenta:connection-restored'));
});
test('también recupera un fallo ocurrido antes de hidratar el aviso y no lo oculta si el backend sigue caído',async()=>{
 const app=setup(async()=>({ok:false,status:502}),true);
 assert.equal(app.render().props.hidden,false);
 await app.button().props.onClick();assert.equal(app.render().props.hidden,false);
 assert.ok(!app.dispatched.includes('documenta:connection-restored'));
});
test('reintentar sin red no envía peticiones, al recuperar la conexión solo comprueba un recurso público',async()=>{
 const app=setup();app.disconnect();await app.button().props.onClick();assert.equal(app.calls.length,0);
 app.navigator.onLine=true;
 await app.button().props.onClick();assert.equal(app.render().props.hidden,true);
 assert.equal(app.calls.length,1);
 assert.match(app.calls[0][0],/^\/\?connection=/);
 assert.equal(app.calls[0][1].credentials,'omit');assert.equal(app.calls[0][1].cache,'no-store');
 assert.equal(app.calls[0][1].body,undefined);assert.equal(app.timers.size,0);
});
test('un fallo conserva el aviso y bloquea clics duplicados mientras se comprueba la conexión',async()=>{
 let reject;const app=setup(()=>new Promise((resolve,fail)=>{reject=fail;}));app.disconnect();app.navigator.onLine=true;
 const retry=app.button().props.onClick;const pending=retry();await retry();
 assert.equal(app.calls.length,1);assert.equal(app.button().props.disabled,true);
 reject(new Error('network'));await pending;
 assert.equal(app.render().props.hidden,false);assert.equal(app.button().props.disabled,false);assert.equal(app.timers.size,0);
});
test('la ilustración y el componente se incluyen localmente para todas las páginas',async()=>{
 const image=await readFile(new URL('../public/offline-bear.png',import.meta.url));assert.equal(image.readUInt32BE(0),0x89504e47);
 const layout=await readFile(new URL('../src/layouts/BaseLayout.astro',import.meta.url),'utf8');assert.match(layout,/<ConnectionStatus client:load/);
});

test('el retorno de internet recupera el backend automáticamente sin repetir escrituras',async()=>{
 const app=setup(async()=>({ok:true}),true);app.disconnect();app.connect();
 await new Promise(setImmediate);
 assert.equal(app.calls.length,1);assert.equal(app.calls[0][1].body,undefined);assert.equal(app.calls[0][1].credentials,'omit');
 assert.equal(app.render().props.hidden,true);assert.ok(app.dispatched.includes('documenta:connection-restored'));
});
