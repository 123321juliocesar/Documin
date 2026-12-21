import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';
import {isPublicPwaAsset,isPrivateRequest,pwaPrecacheEntries} from '../src/lib/pwaPolicy.js';
import {setupOfflineRecovery} from '../src/lib/offlineRecovery.js';

test('la política solo permite estáticos y rechaza API, documentos, autenticación y URL malformadas',()=>{
 for(const path of ['_astro/client.ABC.js','/_astro/pdf.worker.ABC.mjs','/offline/index.html','/offline-bear.png','/icons/pwa-512.png'])assert.equal(isPublicPwaAsset(path),true,path);
 for(const path of ['/app/index.html','/ingresar/index.html','/auth/google/index.html','/api/documentos/60','/files/private.pdf','/model/osito.glb','/%invalid','/_astro/../private.js'])assert.equal(isPublicPwaAsset(path),false,path);
 const origin='https://documenta.test';
 for(const url of ['/api/documentos','/app?token=secret','/private.pdf','https://private.test/a.js'])assert.equal(isPrivateRequest(new Request(origin+'/'),new URL(url,origin),origin),true,url);
 assert.equal(isPrivateRequest(new Request(origin+'/',{headers:{Authorization:'Bearer fake'}}),new URL('/_astro/a.js',origin),origin),true);
});

test('Workbox no cachea navegaciones ni mutaciones y solo activa una actualización con una ventana',async()=>{
 const routes=[],listeners={},precached=[],messages=[];let fetchCalls=0,skip=0,windows=2,cleaned=0;
 const self={location:{origin:'https://documenta.test'},__WB_MANIFEST:[{url:'offline/index.html'},{url:'offline-bear.png'},{url:'api/documentos/60'},{url:'app/index.html'}],clients:{claim:async()=>{},matchAll:async()=>Array.from({length:windows},()=>({}))},skipWaiting:async()=>skip++,addEventListener:(name,fn)=>{listeners[name]=fn;}};
 const code=ts.transpileModule(await readFile(new URL('../src/sw.js',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 vm.runInNewContext(code,{exports:{},self,Request,Response,fetch:async()=>{fetchCalls++;throw new TypeError('offline');},require:name=>name==='workbox-routing'?{registerRoute:(match,handler)=>routes.push({match,handler})}:name==='workbox-precaching'?{precacheAndRoute:entries=>precached.push(...entries),cleanupOutdatedCaches:()=>cleaned++,matchPrecache:async()=>new Response('offline page')}:{pwaPrecacheEntries,isPrivateRequest}});
 assert.deepEqual(precached.map(e=>e.url),['offline/index.html','offline-bear.png']);assert.equal(cleaned,1);assert.equal(skip,0);
 const context={request:new Request('https://documenta.test/api/documentos'),url:new URL('https://documenta.test/api/documentos')};
 assert.equal(routes[0].match(context),true);await assert.rejects(routes[0].handler(context));
 const offline=await routes[1].handler({request:new Request('https://documenta.test/app')});assert.equal(await offline.text(),'offline page');assert.equal(fetchCalls,2);
 let done;listeners.message({data:{type:'DOCUMENTA_UPDATE'},source:{postMessage:message=>messages.push(message)},waitUntil:promise=>{done=promise;}});await done;
 assert.equal(skip,0);assert.equal(messages[0].type,'DOCUMENTA_UPDATE_BLOCKED');windows=1;
 listeners.message({data:{type:'DOCUMENTA_UPDATE'},waitUntil:promise=>{done=promise;}});await done;assert.equal(skip,1);
});

async function controls({ios=false,standalone=false}={}){
 const slots=[],effects=[],events=new Map(),workerEvents=new Map();let cursor=0,reloads=0,prompted=0;
 const React={createElement:(type,props,...children)=>({type,props:{...props,children}}),Fragment:'fragment',
  useState(initial){const i=cursor++;if(!(i in slots))slots[i]=initial;return[slots[i],next=>{slots[i]=typeof next==='function'?next(slots[i]):next;}];},
  useRef(initial){const i=cursor++;return slots[i]||={current:initial};},useEffect(fn){const i=cursor++;if(!slots[i]){slots[i]=true;effects.push(fn);}}};
 const posted=[],form={},reg={waiting:{postMessage:message=>posted.push(message)},addEventListener(){}};
 const window={isSecureContext:true,location:{reload:()=>reloads++},matchMedia:()=>({matches:standalone,addEventListener(){},removeEventListener(){}}),addEventListener:(name,fn)=>events.set(name,fn),removeEventListener(){}};
 const navigator={onLine:true,userAgent:ios?'iPhone':'Chrome',serviceWorker:{register:async()=>reg,addEventListener:(name,fn)=>workerEvents.set(name,fn),removeEventListener(){}}};
 const document={addEventListener:(name,fn)=>events.set(name,fn),removeEventListener(){},querySelectorAll:()=>[form]};
 const exports={};const code=ts.transpileModule(await readFile(new URL('../src/components/PwaControls.jsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText;
 vm.runInNewContext(code,{exports,window,navigator,document,require:()=>({__esModule:true,default:React,...React})});
 const render=()=>{cursor=0;const tree=exports.default({});while(effects.length)effects.shift()();return tree;};render();await new Promise(setImmediate);
 const find=(node,predicate)=>!node||typeof node!=='object'?null:Array.isArray(node)?node.map(child=>find(child,predicate)).find(Boolean):predicate(node)?node:find(node.props.children,predicate);
 return{render,posted,events,guard:fn=>{window.__documentaAntesSalir=fn;},button:label=>find(render(),node=>node.type==='button'&&node.props.children.includes(label)),workerEvents,reloads:()=>reloads,prompted:()=>prompted,
  prompt(){events.get('beforeinstallprompt')({preventDefault(){},prompt:async()=>prompted++,userChoice:Promise.resolve({outcome:'accepted'})});},dirty(){events.get('input')({target:{closest:()=>form}});}};
}
test('instalación requiere el evento del navegador, soporta instrucciones iOS y se oculta en standalone',async()=>{
 const app=await controls();assert.equal(app.button('Instalar aplicación'),undefined);app.prompt();await app.button('Instalar aplicación').props.onClick();assert.equal(app.prompted(),1);
 const ios=await controls({ios:true});assert.ok(ios.button('Instalar aplicación'));ios.button('Instalar aplicación').props.onClick();assert.ok(ios.button('Cerrar'));
 const installed=await controls({ios:true,standalone:true});assert.equal(installed.button('Instalar aplicación'),undefined);
});
test('actualizar no recarga por sorpresa y bloquea formularios modificados',async()=>{
 const app=await controls();app.workerEvents.get('controllerchange')();assert.equal(app.reloads(),0);
 app.dirty();await app.button('Actualizar aplicación').props.onClick();assert.equal(app.posted.length,0);assert.equal(app.reloads(),0);
 const clean=await controls();await clean.button('Actualizar aplicación').props.onClick();assert.equal(clean.posted[0].type,'DOCUMENTA_UPDATE');assert.equal(clean.reloads(),0);
 clean.workerEvents.get('controllerchange')();assert.equal(clean.reloads(),1);
});

test('los cambios del editor se vuelven a proteger antes de recargar tras activar el worker',async()=>{
 const app=await controls();let checks=0;app.guard(async()=>++checks===1);
 await app.button('Actualizar aplicación').props.onClick();assert.equal(app.posted.length,1);
 await app.workerEvents.get('controllerchange')();assert.equal(checks,2);assert.equal(app.reloads(),0);
});

test('la página offline comprueba la red sin credenciales, evita duplicados y recupera al volver internet',async()=>{
 const events=new Map(),status={textContent:''},label={textContent:''},calls=[];let reloads=0,resolve;
 const button={disabled:false,querySelector:()=>label,setAttribute(){},classList:{add(){},remove(){}},addEventListener:(name,fn)=>events.set(name,fn),removeEventListener(){}};
 const browser={setTimeout:()=>1,clearTimeout(){},location:{reload:()=>reloads++},addEventListener:(name,fn)=>events.set(name,fn),removeEventListener(){}};
 const connection={onLine:false};
 setupOfflineRecovery(button,status,browser,connection,(...args)=>{calls.push(args);return new Promise(done=>{resolve=done;});});
 await events.get('click')();assert.equal(calls.length,0);assert.match(status.textContent,/Sigues sin conexión/);
 connection.onLine=true;const retry=events.get('online')();await events.get('click')();
 assert.equal(button.disabled,true);assert.equal(label.textContent,'Comprobando conexión...');assert.equal(calls.length,1);
 assert.equal(calls[0][1].credentials,'omit');assert.equal(calls[0][1].cache,'no-store');assert.equal(calls[0][1].body,undefined);
 resolve({ok:false});await retry;assert.equal(reloads,0);assert.equal(button.disabled,false);assert.match(status.textContent,/Todavía no podemos/);
 const again=events.get('click')();resolve({ok:true});await again;assert.equal(reloads,1);
});
