import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

let number=0;
async function client(t,fetch,environment={PUBLIC_API_URL:'http://localhost:3000/api',DEV:true}) {
  const source=(await readFile(new URL('../src/lib/api.js',import.meta.url),'utf8')).replaceAll('import.meta.env',JSON.stringify(environment));
  const storage=()=>({getItem:()=>null,removeItem(){},setItem(){}});
  for(const name of ['localStorage','sessionStorage']){
    const previous=Object.getOwnPropertyDescriptor(globalThis,name);Object.defineProperty(globalThis,name,{configurable:true,value:storage()});
    t.after(()=>previous?Object.defineProperty(globalThis,name,previous):delete globalThis[name]);
  }
  t.mock.method(globalThis,'fetch',fetch);
  return import(`data:text/javascript;base64,${Buffer.from(source+'\n// google-test-'+(++number)).toString('base64')}`);
}
test('Google inicia en backend 3000 con parámetros públicos de login/registro',async t=>{
  const {api}=await client(t,async()=>{});
  const url=new URL(api.googleStartUrl('register',true));
  assert.equal(url.origin,'http://localhost:3000');assert.equal(url.pathname,'/api/auth/google');
  assert.equal(url.searchParams.get('modo'),'register');assert.equal(url.searchParams.get('recordar'),'1');
  assert.equal(new URL(api.googleStartUrl()).searchParams.get('modo'),'login');
});
test('canje de Google usa POST con cookies y obtiene JWT solo en el cuerpo JSON',async t=>{
  const session={token:'test-jwt',usuario:{id_usuario:3},recordar:false};
  const {api}=await client(t,async(url,options)=>{
    assert.equal(url,'http://localhost:3000/api/auth/google/sesion');assert.equal(options.method,'POST');assert.equal(options.credentials,'include');
    assert.equal(options.headers.Authorization,undefined);assert.equal(options.cache,'no-store');assert.deepEqual(JSON.parse(options.body),{});
    return Response.json(session);
  });
  assert.deepEqual(await api.googleSession(),session);
});
test('errores del canje de Google se entregan en español al componente',async t=>{
  const {api}=await client(t,async()=>Response.json({error:'La solicitud de Google ha expirado.',code:'GOOGLE_INVALID_FLOW'},{status:400}));
  await assert.rejects(api.googleSession(),{message:'La solicitud de Google ha expirado.',code:'GOOGLE_INVALID_FLOW',status:400});
});

test('en producción login, sesión y documentos usan /api aunque exista una URL externa antigua',async t=>{
  const {api,API_BASE_URL}=await client(t,async(url,options)=>{
    assert.ok(url.startsWith('/api/'));assert.ok(!url.includes('documin-production'));
    if(url.endsWith('/google/sesion'))assert.equal(options.credentials,'include');
    return Response.json({ok:true});
  },{DEV:false,PUBLIC_API_URL:'https://documin-production.up.railway.app/api'});
  assert.equal(API_BASE_URL,'/api');
  const start=new URL(api.googleStartUrl('login'),'https://documenta-ia.up.railway.app');
  assert.equal(start.origin,'https://documenta-ia.up.railway.app');
  assert.equal(start.pathname,'/api/auth/google');
  await api.googleSession();await api.login({correo:'test@example.test',password:'test'});
});
