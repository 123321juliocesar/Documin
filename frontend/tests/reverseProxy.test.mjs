import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile,writeFile,mkdir,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {createServer as httpsServer} from 'node:https';
import {request as httpRequest} from 'node:http';
import {createServer as netServer} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';

const shell=process.env.PROXY_SHELL_BINARY||(process.platform==='win32'?'C:/Program Files/Git/bin/bash.exe':'/bin/sh');
test('arranque del proxy valida variables y mantiene compatibilidad con Compose', {skip:!existsSync(shell)},async t=>{
  const temp=await mkdtemp(join(tmpdir(),'documenta-proxy-env-'));t.after(()=>rm(temp,{recursive:true,force:true}));
  const script=join(temp,'proxy.envsh');await writeFile(script,(await readFile(new URL('../docker/15-documenta.envsh',import.meta.url),'utf8')).replaceAll('\r\n','\n'));
  const run=(PORT,API_UPSTREAM)=>spawnSync(shell,['-c','. "$1"; printf "%s\\n" "$PORT" "$API_UPSTREAM" "$API_UPSTREAM_HOST" "$NGINX_ENVSUBST_FILTER"','proxy-test',script.replaceAll('\\','/')],{env:{...process.env,PORT,API_UPSTREAM},encoding:'utf8',windowsHide:true});
  for(const [value,expected,host] of [['https://documin-production.up.railway.app','https://documin-production.up.railway.app','documin-production.up.railway.app'],['backend:3000','http://backend:3000','backend'],['http://backend:3000','http://backend:3000','backend']]) {
    const result=run('8080',value);assert.equal(result.status,0,result.stderr);assert.deepEqual(result.stdout.trim().split(/\r?\n/),['8080',expected,host,'^(PORT|API_UPSTREAM|API_UPSTREAM_HOST)$']);
  }
  for(const [port,upstream] of [['0','http://backend'],['65536','http://backend'],['80;include bad','http://backend'],['3002','https://user:secret@backend'],['3002','https://backend/api'],['3002','https://backend?secret=value'],['3002','http://backend:99999'],['3002','http://backend\ninclude bad']]) {
    assert.notEqual(run(port,upstream).status,0,`Debe rechazar la configuración inválida (${port})`);
  }
});

const nginx=process.env.NGINX_BINARY;
const openssl=process.env.OPENSSL_BINARY||(process.platform==='win32'?'C:/Program Files/Git/usr/bin/openssl.exe':'openssl');
const freePort=()=>new Promise(resolvePort=>{const s=netServer();s.listen(0,'127.0.0.1',()=>{const port=s.address().port;s.close(()=>resolvePort(port));});});
const listen=server=>new Promise(resolveListen=>server.listen(0,()=>resolveListen(server.address().port)));

test('Nginx real: API HTTPS del mismo origen, OAuth, cookies, sesiones y archivos', {skip:!nginx,timeout:30000},async t=>{
  const temp=await mkdtemp(join(tmpdir(),'documenta-nginx-'));const path=p=>p.replaceAll('\\','/');
  let child;
  t.after(async()=>{if(child&&!child.killed){child.kill();await new Promise(resolveExit=>{if(child.exitCode!==null)return resolveExit();child.once('exit',resolveExit);});}await rm(temp,{recursive:true,force:true});});
  await mkdir(join(temp,'logs'));await mkdir(join(temp,'temp'));await mkdir(join(temp,'html','ingresar'),{recursive:true});await mkdir(join(temp,'html','auth','google'),{recursive:true});
  await writeFile(join(temp,'html','ingresar','index.html'),'login-static');await writeFile(join(temp,'html','auth','google','index.html'),'callback-static');
  const key=join(temp,'key.pem'),cert=join(temp,'cert.pem'),opensslConfig=join(temp,'openssl.cnf');
  await writeFile(opensslConfig,'[req]\ndistinguished_name=dn\n[dn]\n');
  const generated=spawnSync(openssl,['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-days','1','-config',opensslConfig,'-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost','-addext','basicConstraints=critical,CA:TRUE'],{encoding:'utf8',windowsHide:true});
  assert.equal(generated.status,0,generated.stderr||generated.error?.message);
  const origin='https://documenta-ia.up.railway.app';const observed=[];
  const upstream=httpsServer({key:await readFile(key),cert:await readFile(cert)},async(req,res)=>{
    const chunks=[];for await(const chunk of req)chunks.push(chunk);const body=Buffer.concat(chunks);
    observed.push({url:req.url,method:req.method,headers:req.headers,body});
    if(req.url.startsWith('/api/auth/google/callback')){res.writeHead(303,{'Set-Cookie':'documenta_google_ticket=test-ticket; Path=/api/auth/google/sesion; HttpOnly; Secure; SameSite=Strict',Location:origin+'/auth/google'});return res.end();}
    if(req.url.startsWith('/api/auth/google/sesion')){res.writeHead(req.headers.origin===origin?200:403,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:req.headers.origin===origin}));}
    if(req.url==='/api/upload'){res.writeHead(200,{'Content-Type':'application/octet-stream'});return res.end(body);}
    if(req.url==='/api/missing'){res.writeHead(404,{'Content-Type':'application/json'});return res.end('{"code":"NOT_FOUND"}');}
    res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({url:req.url,headers:req.headers}));
  });
  t.after(()=>{upstream.closeAllConnections();return new Promise(done=>upstream.close(done));});
  const upstreamPort=await listen(upstream),port=await freePort(),badTlsPort=await freePort();
  const template=await readFile(new URL('../nginx.conf',import.meta.url),'utf8');
  const rendered=template.replaceAll('${PORT}',String(port)).replaceAll('${API_UPSTREAM}',`https://localhost:${upstreamPort}`).replaceAll('${API_UPSTREAM_HOST}','localhost')
    .replace('/etc/ssl/cert.pem',path(cert)).replace('/var/log/nginx/access.log',path(join(temp,'logs','access.log'))).replace('/usr/share/nginx/html',path(join(temp,'html')));
  const badServer=rendered.slice(rendered.indexOf('\nserver {')).replace(`listen ${port};`,`listen ${badTlsPort};`).replace('proxy_ssl_name localhost;','proxy_ssl_name wrong-host.example;');
  const configuration=`daemon off;\nmaster_process off;\nworker_processes 1;\npid "${path(join(temp,'logs','nginx.pid'))}";\nerror_log "${path(join(temp,'logs','error.log'))}" warn;\nevents { worker_connections 128; }\nhttp {\n${rendered}\n${badServer}\n}`;
  await writeFile(join(temp,'nginx.conf'),configuration);
  const args=['-p',path(temp)+'/', '-c','nginx.conf'];
  const checked=spawnSync(nginx,[...args,'-t'],{encoding:'utf8',windowsHide:true});assert.equal(checked.status,0,checked.stderr||checked.error?.message);
  child=spawn(nginx,args,{stdio:'ignore',windowsHide:true});
  const base=`http://127.0.0.1:${port}`;
  let ready=false;for(let attempt=0;attempt<100;attempt++){try{ready=(await fetch(base+'/health')).status===200;if(ready)break;}catch{}await delay(50);}
  assert.ok(ready,'Nginx debe arrancar');
  await t.test('archivos estáticos y healthcheck no se envían a la API',async()=>{
    assert.equal(await (await fetch(base+'/ingresar/')).text(),'login-static');assert.equal(await (await fetch(base+'/auth/google/')).text(),'callback-static');assert.equal(observed.length,0);
  });
  const headers={Host:'documenta-ia.up.railway.app','X-Forwarded-Proto':'https',Origin:origin,Authorization:'Bearer test-only-jwt',Cookie:'documenta_google_browser=test-browser'};
  await t.test('conserva /api, query, Host del upstream, Origin, Authorization y Cookie',async()=>{
    // fetch/Undici normaliza Host al origen de la URL; HTTP nativo permite
    // simular el Host público que Railway entrega a Nginx.
    const data=await new Promise((done,reject)=>{
      const request=httpRequest(base+'/api/probe?value=a%2Bb',{headers},response=>{
        const chunks=[];response.on('data',chunk=>chunks.push(chunk));response.on('end',()=>{
          try{assert.equal(response.statusCode,200);done(JSON.parse(Buffer.concat(chunks)));}catch(error){reject(error);}
        });
      });request.on('error',reject);request.end();
    });
    assert.equal(data.url,'/api/probe?value=a%2Bb');assert.equal(data.headers.host,`localhost:${upstreamPort}`);
    assert.equal(data.headers['x-forwarded-host'],'documenta-ia.up.railway.app');assert.equal(data.headers['x-forwarded-proto'],'https');
    for(const key of ['origin','authorization','cookie'])assert.equal(data.headers[key],headers[{origin:'Origin',authorization:'Authorization',cookie:'Cookie'}[key]]);
  });
  await t.test('callback no pierde code/state ni modifica Location o atributos de cookies',async()=>{
    const response=await fetch(base+'/api/auth/google/callback?code=test-code-private&state=test-state-private',{headers,redirect:'manual'});
    assert.equal(response.status,303);assert.equal(response.headers.get('location'),origin+'/auth/google');
    const cookie=response.headers.get('set-cookie');assert.match(cookie,/HttpOnly/);assert.match(cookie,/Secure/);assert.match(cookie,/SameSite=Strict/);assert.doesNotMatch(cookie,/Domain=/i);
    assert.equal(observed.at(-1).url,'/api/auth/google/callback?code=test-code-private&state=test-state-private');
  });
  await t.test('POST del canje conserva su cuerpo y el control de Origin',async()=>{
    const result=await fetch(base+'/api/auth/google/sesion',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:'{}'});assert.equal(result.status,200);assert.equal(observed.at(-1).body.toString(),'{}');
    const denied=await fetch(base+'/api/auth/google/sesion',{method:'POST',headers:{Origin:'https://attacker.example'}});assert.equal(denied.status,403);
  });
  await t.test('los archivos binarios y errores de la API pasan sin convertirse en HTML',async()=>{
    const binary=Buffer.from([0,255,127,128,13,10]);const uploaded=await fetch(base+'/api/upload',{method:'POST',body:binary});assert.deepEqual(Buffer.from(await uploaded.arrayBuffer()),binary);
    const missing=await fetch(base+'/api/missing');assert.equal(missing.status,404);assert.equal((await missing.json()).code,'NOT_FOUND');
  });
  await t.test('rechaza certificados que no corresponden al hostname del upstream',async()=>{
    const response=await fetch(`http://127.0.0.1:${badTlsPort}/api/probe`);assert.equal(response.status,502);
  });
  await t.test('el access log omite códigos y state del callback',async()=>{
    const log=await readFile(join(temp,'logs','access.log'),'utf8');assert.ok(log.includes('/api/auth/google/callback'));assert.ok(!log.includes('test-code-private'));assert.ok(!log.includes('test-state-private'));
  });
});
