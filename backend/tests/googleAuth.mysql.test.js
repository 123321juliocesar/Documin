const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID,createHash}=require('node:crypto');

test('Google integrado con MySQL: alta, concurrencia, rol, JWT y login tradicional', {skip:process.env.RUN_MYSQL_TESTS!=='true'},async t=>{
  const {OAuth2Client}=require('google-auth-library');
  const {pool}=require('../config/db');
  const {crearServicioGoogle}=require('../service/GoogleAuthService');
  const Usuarios=require('../repository/UsuarioRepository');
  const Auth=require('../service/AuthService');
  const Repo=require('../repository/GoogleAuthRepository');
  const {autenticar}=require('../middleware/autorizacion');
  const {hashToken}=require('../utils/helpers');
  const suffix=randomUUID(),email=`oidc-${suffix}@example.test`,localEmail=`local-${suffix}@example.test`,sub=`oidc-${suffix}`;
  const password='Tradicional-prueba-2026!';
  const contexts=new Map(),flowHashes=new Set(),ids=new Set();let googleUser,localUser,session;
  const config={nodeEnv:'development',frontendUrl:'http://localhost:3002',corsOrigins:['http://localhost:3002'],google:{clientId:'mysql-test.apps.googleusercontent.com',clientSecret:'test-only',callbackUrl:'http://localhost:3000/api/auth/google/callback'}};
  const client=new OAuth2Client({clientId:config.google.clientId,clientSecret:config.google.clientSecret,redirectUri:config.google.callbackUrl});
  t.mock.method(client,'getToken',async({code,codeVerifier})=>{
    assert.equal(createHash('sha256').update(codeVerifier).digest('base64url'),contexts.get(code).challenge);
    return {tokens:{id_token:code}};
  });
  // Los certificados y firmas reales se prueban en googleAuth.test.js. Aquí se
  // simula exclusivamente Google y se usan repositorios y transacciones reales.
  t.mock.method(client,'verifyIdToken',async({idToken})=>({getPayload:()=>{
    const context=contexts.get(idToken),now=Math.floor(Date.now()/1000);
    return {iss:'https://accounts.google.com',aud:config.google.clientId,sub,iat:now,exp:now+3600,nonce:context.nonce,email:context.email,email_verified:true,given_name:'Prueba',family_name:'OAuth'};
  }}));
  const service=crearServicioGoogle({config,clientFactory:()=>client});
  const start=async(mail=email)=>{
    const f=await service.iniciar();const url=new URL(f.url),state=url.searchParams.get('state');
    contexts.set(state,{nonce:url.searchParams.get('nonce'),challenge:url.searchParams.get('code_challenge'),email:mail});flowHashes.add(hashToken(state));
    return {...f,state};
  };
  const callback=f=>service.callback({state:f.state,code:f.state},f.navegador);
  const authenticate=token=>new Promise((resolve,reject)=>{const req={headers:{authorization:`Bearer ${token}`}};autenticar(req,{},error=>error?reject(error):resolve(req.usuario));});
  t.after(async()=>{
    const [ownUsers]=await pool.execute('SELECT id_usuario FROM usuarios WHERE correo IN (?,?)',[email,localEmail]);
    ownUsers.forEach(row=>ids.add(row.id_usuario));
    for(const id of ids){
      await pool.execute('DELETE FROM auth_google_entregas WHERE id_usuario=?',[id]);
      await pool.execute('DELETE FROM usuarios_google WHERE id_usuario=?',[id]);
      await pool.execute('DELETE FROM usuarios WHERE id_usuario=? AND correo IN (?,?)',[id,email,localEmail]);
    }
    for(const hash of flowHashes)await pool.execute('DELETE FROM auth_google_flujos WHERE state_hash=?',[hash]);
    await pool.end();
  });
  await t.test('registro tradicional mantiene contraseña y rol; Google rechaza vincular ese correo',async()=>{
    localUser=await Auth.registrar({nombres:'Prueba',apellidos:'Tradicional',correo:localEmail,password});ids.add(localUser.id_usuario);
    const traditional=await Auth.iniciarSesion({correo:localEmail,password});assert.equal(traditional.usuario.rol,'Usuario');await authenticate(traditional.token);
    const f=await start(localEmail);await assert.rejects(callback(f),{code:'GOOGLE_EMAIL_EXISTS'});
    assert.equal(await Repo.buscarIdentidad(sub),null);
    assert.equal((await Auth.iniciarSesion({correo:localEmail,password})).usuario.id_usuario,localUser.id_usuario);
  });
  await t.test('callbacks simultáneos crean una sola cuenta Google y sesiones JWT válidas',async()=>{
    const flows=await Promise.all([start(),start()]);
    const tickets=await Promise.all(flows.map(callback));
    googleUser=await Repo.buscarIdentidad(sub);assert.ok(googleUser);ids.add(googleUser.id_usuario);
    assert.equal(googleUser.rol,'Usuario');assert.equal(googleUser.password_hash,null);
    const [rows]=await pool.execute('SELECT id_usuario FROM usuarios WHERE correo=?',[email]);assert.equal(rows.length,1);
    session=await service.completar(tickets[0],flows[0].navegador);await authenticate(session.token);
    assert.equal((await service.completar(tickets[1],flows[1].navegador)).usuario.id_usuario,googleUser.id_usuario);
    await assert.rejects(Auth.iniciarSesion({correo:email,password}),{code:'INVALID_CREDENTIALS'});
  });
  await t.test('reutilización de callback y entrega falla, incluso con canjes simultáneos',async()=>{
    const f=await start(),ticket=await callback(f);
    await assert.rejects(callback(f),{code:'GOOGLE_INVALID_FLOW'});
    const results=await Promise.allSettled([service.completar(ticket,f.navegador),service.completar(ticket,f.navegador)]);
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  });
  await t.test('identidad vinculada conserva rol y cuenta cuando el correo del proveedor cambia',async()=>{
    const role=await Usuarios.rolNombre('Administrador');await Usuarios.cambiarRol(googleUser.id_usuario,role.id_rol);
    const f=await start(`changed-${suffix}@example.test`),ticket=await callback(f),result=await service.completar(ticket,f.navegador);
    assert.equal(result.usuario.id_usuario,googleUser.id_usuario);assert.equal(result.usuario.rol,'Administrador');assert.equal(result.usuario.correo,email);
    const current=await authenticate(result.token);assert.equal(current.rol,'Administrador');
  });
  await t.test('expiración de state y ticket comprobadas por reloj MySQL',async()=>{
    const f=await start();await pool.execute('UPDATE auth_google_flujos SET fecha_expiracion=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 SECOND) WHERE state_hash=?',[hashToken(f.state)]);
    await assert.rejects(callback(f),{code:'GOOGLE_INVALID_FLOW'});
    const other=await start(),ticket=await callback(other);await pool.execute('UPDATE auth_google_entregas SET fecha_expiracion=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 SECOND) WHERE ticket_hash=?',[hashToken(ticket)]);
    await assert.rejects(service.completar(ticket,other.navegador),{code:'GOOGLE_INVALID_FLOW'});
  });
  await t.test('usuario desactivado no accede y revocar sesión invalida entregas anteriores',async()=>{
    await Usuarios.cambiarEstado(googleUser.id_usuario,'inactivo');await assert.rejects(callback(await start()),{code:'GOOGLE_ACCOUNT_DISABLED'});
    await Usuarios.cambiarEstado(googleUser.id_usuario,'activo');
    const f=await start(),ticket=await callback(f);await pool.execute('UPDATE usuarios SET version_sesion=version_sesion+1 WHERE id_usuario=?',[googleUser.id_usuario]);
    await assert.rejects(service.completar(ticket,f.navegador),{code:'GOOGLE_INVALID_FLOW'});
    await assert.rejects(authenticate(session.token),{status:401});
  });
});
