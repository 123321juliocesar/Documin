const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {assertId,tokenSeguro,hashToken,safeName}=require('../utils/helpers');

const requeridas=['roles','usuarios','usuarios_google','auth_google_flujos','auth_google_entregas','tipos_documento','plantillas','documentos','versiones_documento','archivos_referencia','recuperaciones_password','auth_rate_limits','ai_usage','ai_quota_requests'];
const esquema=fs.readFileSync(path.join(__dirname,'../database/schema.sql'),'utf8');
const tablas=new Map([...esquema.matchAll(/CREATE TABLE (\w+)\s*\(([\s\S]*?)\n\) ENGINE/gi)].map(([,nombre,cuerpo])=>[
 nombre,new Map([...cuerpo.matchAll(/^\s+(\w+)\s+((?:INT|BIGINT|SMALLINT|VARCHAR|TEXT|JSON|TIMESTAMP|DATETIME|TINYINT|ENUM|CHAR)\b[^\n]*)/gmi)].map(([,columna,definicion])=>[columna,definicion]))
]));

test('El esquema local incluye las tablas actuales y las columnas que escriben los repositorios',()=>{
 for(const nombre of requeridas)assert.ok(tablas.has(nombre),`Falta la tabla ${nombre} en schema.sql`);
 assert.equal(tablas.has('generaciones_ia'),false);
 const carpeta=path.join(__dirname,'../repository');
 for(const nombre of fs.readdirSync(carpeta).filter(nombre=>nombre.endsWith('.js'))){
  const codigo=fs.readFileSync(path.join(carpeta,nombre),'utf8');
  for(const [,tabla,columnas] of codigo.matchAll(/INSERT INTO (\w+)\s*\(([^)]+)\)/gi)){
   assert.ok(tablas.has(tabla),`${nombre} inserta en una tabla ausente: ${tabla}`);
   for(const columna of columnas.split(',').map(valor=>valor.trim())){
    assert.ok(tablas.get(tabla).has(columna),`${nombre} usa ${tabla}.${columna}, ausente en schema.sql`);
   }
  }
 }
});

test('Las claves foraneas del esquema apuntan a columnas compatibles',()=>{
 for(const [,nombre,cuerpo] of esquema.matchAll(/CREATE TABLE (\w+)\s*\(([\s\S]*?)\n\) ENGINE/gi)){
  for(const [,origen,destino,columna] of cuerpo.matchAll(/FOREIGN KEY \((\w+)\) REFERENCES (\w+) \((\w+)\)/gi)){
   assert.ok(tablas.get(nombre).has(origen),`No existe ${nombre}.${origen}`);
   assert.ok(tablas.get(destino)?.has(columna),`No existe ${destino}.${columna}`);
   const tipoOrigen=tablas.get(nombre).get(origen).match(/^\w+(?: UNSIGNED)?/)[0];
   const tipoDestino=tablas.get(destino).get(columna).match(/^\w+(?: UNSIGNED)?/)[0];
   assert.equal(tipoOrigen,tipoDestino,`${nombre}.${origen} y ${destino}.${columna} deben tener el mismo tipo`);
  }
 }
 assert.match(esquema,/INSERT INTO roles \(nombre\) VALUES \('Administrador'\), \('Usuario'\)/);
});

test('La base MySQL configurada tiene las tablas y columnas requeridas',{
 skip:process.env.RUN_MYSQL_TESTS!=='true',
},async()=>{
 const {pool}=require('../config/db');
 const {env}=require('../config/env');
 try{
  const [filas]=await pool.execute(
   `SELECT TABLE_NAME FROM information_schema.TABLES
    WHERE TABLE_SCHEMA=? AND TABLE_TYPE='BASE TABLE'`,
   [env.db.database]
  );
  const nombres=filas.map(fila=>fila.TABLE_NAME);
  for(const nombre of requeridas)assert.ok(nombres.includes(nombre),`Falta la tabla ${nombre} en MySQL`);
  assert.equal(nombres.includes('generaciones_ia'),false);
  const [columnas]=await pool.execute(
   'SELECT TABLE_NAME,COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=?',
   [env.db.database]
  );
  for(const nombre of requeridas){
   const actuales=new Set(columnas.filter(fila=>fila.TABLE_NAME===nombre).map(fila=>fila.COLUMN_NAME));
   for(const columna of tablas.get(nombre).keys())assert.ok(actuales.has(columna),`Falta la columna ${nombre}.${columna} en MySQL`);
  }
 }finally{await pool.end();}
});
test('Tokens aleatorios se almacenan como hash SHA256',()=>{
 const a=tokenSeguro(),b=tokenSeguro();
 assert.equal(a.token.length,64);assert.equal(a.hash.length,64);
 assert.equal(hashToken(a.token),a.hash);
 assert.notEqual(a.hash,b.hash);
 assert.notEqual(a.token,a.hash);
});
test('ID y nombre para descarga se validan',()=>{
 assert.equal(assertId('42'),42);
 assert.throws(()=>assertId('../etc/passwd'));
 assert.equal(safeName('contrato/privado.pdf'),'contrato_privado.pdf');
});
