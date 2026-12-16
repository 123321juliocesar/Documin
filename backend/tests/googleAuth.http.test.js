const test=require('node:test');
const assert=require('node:assert/strict');
const Google=require('../service/GoogleAuthService');
const {env}=require('../config/env');
const {leerCookie}=require('../controller/GoogleAuthController');

test('rutas HTTP de Google: cookies, CORS, CSRF y redirecciones sin tokens',async t=>{
  const origin=new URL(env.frontendUrl).origin;
  const browser='a'.repeat(64),ticket='b'.repeat(64);
  t.mock.method(Google,'configuracion',()=>({secure:false,frontendOrigin:origin}));
  const start=t.mock.method(Google,'iniciar',async()=>({url:'https://accounts.google.com/o/oauth2/v2/auth?state=public-state',navegador:browser}));
  const callback=t.mock.method(Google,'callback',async()=>ticket);
  const complete=t.mock.method(Google,'completar',async()=>({token:'jwt-delivered-only-in-json',tipo:'Bearer',usuario:{id_usuario:1,rol:'Usuario'},recordar:false}));
  const app=require('../app');
  const server=await new Promise(resolve=>{const value=app.listen(0,'127.0.0.1',()=>resolve(value));});
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base=`http://127.0.0.1:${server.address().port}/api/auth/google`;
  await t.test('inicio utiliza state del servicio y cookie HttpOnly, Lax, con ruta restringida',async()=>{
    const response=await fetch(base+'?modo=register&recordar=1',{redirect:'manual'});
    assert.equal(response.status,302);assert.equal(start.mock.calls.at(-1).arguments[0].recordar,true);
    assert.equal(new URL(response.headers.get('location')).hostname,'accounts.google.com');
    const cookie=response.headers.getSetCookie().find(v=>v.startsWith('documenta_google_browser='+browser));
    assert.match(cookie,/HttpOnly/);assert.match(cookie,/SameSite=Lax/);assert.match(cookie,/Path=\/api\/auth\/google/);
    assert.equal(response.headers.get('cache-control'),'no-store');assert.equal(response.headers.get('referrer-policy'),'no-referrer');
  });
  await t.test('callback entrega ticket exclusivamente como cookie y redirige a ruta limpia',async()=>{
    const response=await fetch(base+'/callback?code=test-code&state=test-state',{headers:{Cookie:`documenta_google_browser=${browser}`},redirect:'manual'});
    assert.equal(response.status,303);assert.equal(response.headers.get('location'),env.frontendUrl+'/auth/google');
    assert.equal(callback.mock.calls.at(-1).arguments[1],browser);
    const cookie=response.headers.getSetCookie().find(v=>v.startsWith('documenta_google_ticket='+ticket));
    assert.match(cookie,/HttpOnly/);assert.match(cookie,/SameSite=Strict/);assert.match(cookie,/Max-Age=60/);
    assert.ok(!response.headers.get('location').includes(ticket));
  });
  await t.test('sin Origin se rechaza el canje, con Origin exacto entrega JSON y limpia cookies',async()=>{
    const missing=await fetch(base+'/sesion',{method:'POST'});assert.equal(missing.status,403);assert.equal(complete.mock.calls.length,0);
    const response=await fetch(base+'/sesion',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Cookie:`documenta_google_browser=${browser}; documenta_google_ticket=${ticket}`},body:'{}'});
    assert.equal(response.status,200);assert.equal((await response.json()).token,'jwt-delivered-only-in-json');
    assert.deepEqual(complete.mock.calls.at(-1).arguments,[ticket,browser]);
    assert.equal(response.headers.get('access-control-allow-origin'),origin);assert.equal(response.headers.get('access-control-allow-credentials'),'true');
    assert.equal(response.headers.getSetCookie().length,2);
    assert.ok(response.headers.getSetCookie().every(cookie=>cookie.includes('Expires=Thu, 01 Jan 1970')));
  });
  await t.test('errores no reflejan descripciones o credenciales del proveedor en URL ni logs',async()=>{
    const log=t.mock.method(console,'error',()=>{});
    callback.mock.mockImplementation(async()=>{throw Object.assign(new Error('SECRET-THAT-MUST-NOT-LEAK'),{code:'unsafe-code-with-private-data'});});
    const response=await fetch(base+'/callback?state=test',{redirect:'manual'});
    assert.equal(response.status,303);assert.equal(response.headers.get('location'),env.frontendUrl+'/ingresar?google_error=no_disponible');
    assert.ok(!JSON.stringify(log.mock.calls).includes('SECRET-THAT-MUST-NOT-LEAK'));
    log.mock.restore();
  });
});

test('cookies ambiguas, malformadas o ausentes se rechazan',()=>{
  const value='f'.repeat(64),name='documenta_google_browser';
  assert.equal(leerCookie({headers:{cookie:`${name}=${value}`}},name),value);
  for(const cookie of ['',`${name}=bad`,`${name}=${value}; ${name}=${value}`])assert.equal(leerCookie({headers:{cookie}},name),null);
});

test('callback público detrás del proxy conserva cookies Secure host-only y control CSRF',async t=>{
  const frontend='https://documenta-ia.up.railway.app';
  const old={nodeEnv:env.nodeEnv,frontendUrl:env.frontendUrl,corsOrigins:env.corsOrigins,google:env.google};
  Object.assign(env,{nodeEnv:'production',frontendUrl:frontend,corsOrigins:[frontend],google:{clientId:'proxy-test.apps.googleusercontent.com',clientSecret:'test-only',callbackUrl:frontend+'/api/auth/google/callback'}});
  t.after(()=>Object.assign(env,old));
  const browser='c'.repeat(64),ticket='d'.repeat(64);
  t.mock.method(Google,'iniciar',async()=>({url:'https://accounts.google.com/o/oauth2/v2/auth?state=test',navegador:browser}));
  t.mock.method(Google,'callback',async()=>ticket);
  const complete=t.mock.method(Google,'completar',async()=>({token:'test-jwt-in-json'}));
  const app=require('../app');
  const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base=`http://127.0.0.1:${server.address().port}/api/auth/google`;
  const headers={'X-Forwarded-Host':'documin-production.up.railway.app','X-Forwarded-Proto':'http'};
  const start=await fetch(base,{headers,redirect:'manual'});
  const flowCookie=start.headers.getSetCookie().find(c=>c.startsWith('documenta_google_browser='+browser));
  assert.match(flowCookie,/; Secure/);assert.match(flowCookie,/HttpOnly/);assert.match(flowCookie,/SameSite=Lax/);assert.doesNotMatch(flowCookie,/Domain=/i);
  const callback=await fetch(base+'/callback?state=test&code=test',{headers:{...headers,Cookie:`documenta_google_browser=${browser}`},redirect:'manual'});
  assert.equal(callback.headers.get('location'),frontend+'/auth/google');
  const cookie=callback.headers.getSetCookie().find(c=>c.startsWith('documenta_google_ticket='+ticket));
  assert.match(cookie,/; Secure/);assert.match(cookie,/HttpOnly/);assert.match(cookie,/SameSite=Strict/);assert.doesNotMatch(cookie,/Domain=/i);
  const missing=await fetch(base+'/sesion',{method:'POST',headers});assert.equal(missing.status,403);assert.equal(complete.mock.calls.length,0);
  const success=await fetch(base+'/sesion',{method:'POST',headers:{...headers,Origin:frontend,Cookie:`documenta_google_browser=${browser}; documenta_google_ticket=${ticket}`}});
  assert.equal(success.status,200);assert.deepEqual(complete.mock.calls.at(-1).arguments,[ticket,browser]);
  assert.equal(success.headers.getSetCookie().length,2);
  assert.ok(success.headers.getSetCookie().every(c=>c.includes('Secure')&&c.includes('Expires=Thu, 01 Jan 1970')));
  assert.equal(success.headers.get('access-control-allow-origin'),frontend);
});
