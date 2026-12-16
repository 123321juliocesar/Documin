const test = require('node:test');
const assert = require('node:assert/strict');
const {generateKeyPairSync,createHash} = require('node:crypto');
const jwt = require('jsonwebtoken');
const {OAuth2Client} = require('google-auth-library');
const {crearServicioGoogle} = require('../service/GoogleAuthService');
const {hashToken,usuarioPublico} = require('../utils/helpers');

const keys = generateKeyPairSync('rsa',{modulusLength:2048,publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs8',format:'pem'}});
const otherKeys = generateKeyPairSync('rsa',{modulusLength:2048,publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs8',format:'pem'}});
const config = {nodeEnv:'development',frontendUrl:'http://localhost:3002',corsOrigins:['http://localhost:3002'],google:{clientId:'unit.apps.googleusercontent.com',clientSecret:'unit-secret',callbackUrl:'http://localhost:3000/api/auth/google/callback'}};
const sessionSecret = 'only-for-tests-not-a-deployment-secret';

function harness(t) {
  let data = {flows:new Map(),grants:new Map(),users:new Map(),identities:new Map(),nextId:1};
  let tail=Promise.resolve(),claims={},nonce,challenge,signingKey=keys.privateKey;
  const calls={tokens:0,verifiers:[]};
  const transact = async fn => {
    const previous=tail; let release; tail=new Promise(resolve=>{release=resolve;}); await previous;
    const snapshot=structuredClone(data);
    try{return await fn({});}catch(error){data=snapshot;throw error;}finally{release();}
  };
  const consume=(map,key,browser)=>{const row=map.get(key);if(!row||row.navegador_hash!==browser)return null;map.delete(key);return row.vigente?row:null;};
  const repo={
    limpiarExpirados:async()=>{},
    crearFlujo:async row=>{data.flows.set(row.state_hash,{...row,vigente:1});},
    consumirFlujo:async(key,browser)=>consume(data.flows,key,browser),
    buscarIdentidad:async sub=>data.users.get(data.identities.get(sub))||null,
    crearIdentidad:async(sub,correo,id)=>{if(data.identities.has(sub))throw Object.assign(new Error(),{code:'ER_DUP_ENTRY'});data.identities.set(sub,id);},
    crearEntrega:async row=>{data.grants.set(row.ticket_hash,{...row,vigente:1});},
    consumirEntrega:async(key,browser)=>consume(data.grants,key,browser),
  };
  const users={
    bloquear:async id=>data.users.get(id)||null,
    buscarCorreoVinculado:async correo=>[...data.users.values()].find(u=>u.correo===correo||u.correo_recuperacion===correo)||null,
    rolNombre:async name=>name==='Usuario'?{id_rol:2}:null,
    crear:async input=>{const id=data.nextId++;const user={...input,id_usuario:id,rol:'Usuario',estado:'activo',version_sesion:0};data.users.set(id,user);return user;},
  };
  const client = new OAuth2Client({clientId:config.google.clientId,clientSecret:config.google.clientSecret,redirectUri:config.google.callbackUrl});
  // Firma y verificación reales de ID tokens, con certificados de prueba locales.
  t.mock.method(client,'getFederatedSignonCertsAsync',async()=>({certs:{test:keys.publicKey},format:'PEM'}));
  t.mock.method(client,'getToken',async options=>{
    calls.tokens++;calls.verifiers.push(options.codeVerifier);
    assert.equal(createHash('sha256').update(options.codeVerifier).digest('base64url'),challenge,'Se envía el verificador PKCE correspondiente');
    assert.equal(options.redirect_uri,config.google.callbackUrl);
    const now=Math.floor(Date.now()/1000);
    const payload={iss:'https://accounts.google.com',aud:config.google.clientId,sub:'google-sub-123',iat:now,exp:now+3600,nonce,email:'persona@example.test',email_verified:true,given_name:'María',family_name:'Prueba',...claims};
    return {tokens:{id_token:jwt.sign(payload,signingKey,{algorithm:'RS256',keyid:'test'}),access_token:'never-return-this-access-token'}};
  });
  const service=crearServicioGoogle({config,repo,users,transact,clientFactory:()=>client,emitirSesion:user=>({token:jwt.sign({sv:user.version_sesion},sessionSecret,{subject:String(user.id_usuario),expiresIn:'1h'}),tipo:'Bearer',usuario:usuarioPublico(user)})});
  const start=async(recordar=false)=>{
    const flow=await service.iniciar({recordar});const url=new URL(flow.url);nonce=url.searchParams.get('nonce');challenge=url.searchParams.get('code_challenge');
    return {...flow,state:url.searchParams.get('state'),url};
  };
  const finish=flow=>service.callback({state:flow.state,code:'authorization-code-for-test'},flow.navegador);
  return {service,repo,users,start,finish,calls,config:structuredClone(config),get data(){return data;},claims:value=>{claims=value;},invalidSignature:()=>{signingKey=otherKeys.privateKey;}};
}

test('Google genera state, nonce y PKCE independientes y guarda solo sus hashes',async t=>{
  const h=harness(t),flow=await h.start();const row=[...h.data.flows.values()][0];
  assert.equal(flow.url.origin,'https://accounts.google.com');
  assert.equal(flow.url.searchParams.get('code_challenge_method'),'S256');
  assert.equal(flow.url.searchParams.get('scope'),'openid email profile');
  assert.equal(flow.url.searchParams.get('response_type'),'code');
  assert.notEqual(flow.state,flow.url.searchParams.get('nonce'));
  assert.equal(row.state_hash,hashToken(flow.state));
  assert.equal(row.nonce_hash,hashToken(flow.url.searchParams.get('nonce')));
  assert.equal(row.navegador_hash,hashToken(flow.navegador));
  assert.ok(!flow.url.href.includes(config.google.clientSecret));
  assert.ok(!flow.url.href.includes(row.pkce_verifier));
});

test('state y navegador incorrectos no canjean códigos ni consumen el flujo legítimo',async t=>{
  const h=harness(t),flow=await h.start();
  for(const [query,browser] of [[{},flow.navegador],[{state:[flow.state]},flow.navegador],[{state:'f'.repeat(64)},flow.navegador],[{state:flow.state},null],[{state:flow.state},'a'.repeat(64)]]) {
    await assert.rejects(h.service.callback(query,browser),{code:'GOOGLE_INVALID_FLOW'});
  }
  assert.equal(h.calls.tokens,0);assert.equal(h.data.flows.size,1);
  await h.finish(flow);assert.equal(h.calls.tokens,1);
  await assert.rejects(h.finish(flow),{code:'GOOGLE_INVALID_FLOW'});
});

test('rechaza flujos expirados, cancelaciones y PKCE alterado',async t=>{
  for(const kind of ['expired','cancelled','pkce'])await t.test(kind,async t=>{
    const h=harness(t),flow=await h.start(),row=[...h.data.flows.values()][0];
    if(kind==='expired')row.vigente=0;
    if(kind==='pkce')row.pkce_verifier='x'.repeat(64);
    await assert.rejects(kind==='cancelled'?h.service.callback({state:flow.state,error:'access_denied'},flow.navegador):h.finish(flow));
    assert.equal(h.data.users.size,0);assert.equal(h.data.grants.size,0);
  });
});

test('valida firma RS256, audiencia, emisor, expiración, nonce, azp y correo verificado',async t=>{
  const cases=[['signature',{}],['audience',{aud:'another-client'}],['issuer',{iss:'https://attacker.test'}],['expired',{exp:Math.floor(Date.now()/1000)-1}],['future',{iat:Math.floor(Date.now()/1000)+120}],['nonce',{nonce:'a'.repeat(64)}],['no-nonce',{nonce:undefined}],['azp',{azp:'another-client'}],['unverified',{email_verified:false}],['string-verified',{email_verified:'true'}],['invalid-email',{email:'not-an-email'}],['missing-sub',{sub:undefined}]];
  for(const [name,claims] of cases)await t.test(name,async t=>{
    const h=harness(t),flow=await h.start();h.claims(claims);if(name==='signature')h.invalidSignature();
    await assert.rejects(h.finish(flow));assert.equal(h.data.users.size,0);assert.equal(h.data.identities.size,0);assert.equal(h.data.grants.size,0);
  });
});

test('crea Usuario normal y establece el mismo formato JWT sin tokens del proveedor',async t=>{
  const h=harness(t),flow=await h.start(true),ticket=await h.finish(flow);
  const user=[...h.data.users.values()][0];assert.equal(user.id_rol,2);assert.equal(user.password_hash,null);
  assert.equal(h.data.identities.get('google-sub-123'),user.id_usuario);
  assert.equal(h.data.grants.size,1);assert.ok(h.data.grants.has(hashToken(ticket)));
  const session=await h.service.completar(ticket,flow.navegador);
  assert.equal(session.usuario.rol,'Usuario');assert.equal(session.recordar,true);
  assert.equal(jwt.verify(session.token,sessionSecret).sub,String(user.id_usuario));
  assert.ok(!JSON.stringify(session).includes('never-return-this-access-token'));
  assert.equal(session.usuario.password_hash,undefined);assert.equal(session.usuario.sub,undefined);
});

test('identidad ya vinculada conserva cuenta, datos locales y rol aunque Google cambie su correo',async t=>{
  const h=harness(t);const local={id_usuario:20,id_rol:1,rol:'Administrador',correo:'correo-local@example.test',nombres:'Nombre local',apellidos:'Apellido local',password_hash:'hash-existing',estado:'activo',version_sesion:7};
  h.data.users.set(20,local);h.data.identities.set('google-sub-123',20);
  const flow=await h.start();h.claims({email:'correo-nuevo@example.test'});
  const ticket=await h.finish(flow),session=await h.service.completar(ticket,flow.navegador);
  assert.equal(h.data.users.size,1);assert.equal(session.usuario.id_usuario,20);assert.equal(session.usuario.rol,'Administrador');
  assert.equal(session.usuario.correo,local.correo);assert.equal(session.usuario.nombres,local.nombres);assert.equal(local.password_hash,'hash-existing');
  assert.equal(jwt.verify(session.token,sessionSecret).sv,7);
});

test('no vincula cuentas por coincidencias con el correo principal o el de respaldo',async t=>{
  for(const field of ['correo','correo_recuperacion'])await t.test(field,async t=>{
    const h=harness(t);h.data.users.set(50,{id_usuario:50,[field]:'persona@example.test',rol:'Administrador'});
    const flow=await h.start();await assert.rejects(h.finish(flow),{code:'GOOGLE_EMAIL_EXISTS'});
    assert.equal(h.data.users.size,1);assert.equal(h.data.identities.size,0);assert.equal(h.data.grants.size,0);
  });
});

test('cuenta vinculada inactiva y fallo al guardar identidad no dejan altas incompletas',async t=>{
  const h=harness(t);h.data.users.set(1,{id_usuario:1,estado:'inactivo'});h.data.identities.set('google-sub-123',1);
  await assert.rejects(h.finish(await h.start()),{code:'GOOGLE_ACCOUNT_DISABLED'});
  const other=harness(t);t.mock.method(other.repo,'crearIdentidad',async()=>{throw Object.assign(new Error('fallo simulado'),{code:'TEST_DATABASE_FAILURE'});});
  await assert.rejects(other.finish(await other.start()),{code:'TEST_DATABASE_FAILURE'});assert.equal(other.data.users.size,0);
});

test('entrega ligada al navegador, expirable, de un uso y protegida ante canjes concurrentes',async t=>{
  const h=harness(t),flow=await h.start(),ticket=await h.finish(flow);
  await assert.rejects(h.service.completar(ticket,'b'.repeat(64)),{code:'GOOGLE_INVALID_FLOW'});
  const results=await Promise.allSettled([h.service.completar(ticket,flow.navegador),h.service.completar(ticket,flow.navegador)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  const other=await h.start(),expired=await h.finish(other);h.data.grants.get(hashToken(expired)).vigente=0;
  await assert.rejects(h.service.completar(expired,other.navegador),{code:'GOOGLE_INVALID_FLOW'});
});

test('desactivación y revocación de sesión antes del canje bloquean el acceso',async t=>{
  for(const action of ['disable','revoke'])await t.test(action,async t=>{
    const h=harness(t),flow=await h.start(),ticket=await h.finish(flow),user=[...h.data.users.values()][0];
    if(action==='disable')user.estado='inactivo';else user.version_sesion++;
    await assert.rejects(h.service.completar(ticket,flow.navegador),{code:'GOOGLE_INVALID_FLOW'});
    user.estado='activo';user.version_sesion=0;
    await assert.rejects(h.service.completar(ticket,flow.navegador),{code:'GOOGLE_INVALID_FLOW'});
  });
});

test('configuración incompleta, callback incorrecto o HTTP en producción se rechazan',()=>{
  for(const configBad of [{...config,google:{...config.google,clientSecret:''}},{...config,google:{...config.google,callbackUrl:'http://localhost:3000/incorrecto'}},{...config,nodeEnv:'production'},{...config,frontendUrl:'http://another-host:3002'}]) {
    const service=crearServicioGoogle({config:configBad});assert.throws(service.configuracion,{code:'GOOGLE_NOT_CONFIGURED'});
  }
});

test('Railway usa el callback público del frontend y mantiene HTTPS y mismo origen en producción',async()=>{
  const frontend='https://documenta-ia.up.railway.app';
  const production={...config,nodeEnv:'production',frontendUrl:frontend,corsOrigins:[frontend],google:{...config.google,callbackUrl:frontend+'/api/auth/google/callback'}};
  const service=crearServicioGoogle({config:production,repo:{limpiarExpirados:async()=>{},crearFlujo:async()=>{}}});
  assert.equal(service.configuracion().secure,true);
  const flow=await service.iniciar();
  const params=new URL(flow.url).searchParams;
  assert.equal(params.get('redirect_uri'),frontend+'/api/auth/google/callback');
  assert.equal(params.get('code_challenge_method'),'S256');
  assert.ok(params.get('nonce'));assert.ok(params.get('state'));
  for(const callbackUrl of ['https://documin-production.up.railway.app/api/auth/google/callback',frontend+':8443/api/auth/google/callback','http://documenta-ia.up.railway.app/api/auth/google/callback']) {
    assert.throws(crearServicioGoogle({config:{...production,google:{...production.google,callbackUrl}}}).configuracion,{code:'GOOGLE_NOT_CONFIGURED'});
  }
  assert.throws(crearServicioGoogle({config:{...production,corsOrigins:['https://other.example']}}).configuracion,{code:'GOOGLE_NOT_CONFIGURED'});
});
