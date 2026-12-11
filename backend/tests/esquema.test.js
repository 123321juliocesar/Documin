const test=require('node:test');
const assert=require('node:assert/strict');
const {assertId,tokenSeguro,hashToken,safeName}=require('../utils/helpers');
const {pool}=require('../config/db');
const {env}=require('../config/env');

test('La base MySQL configurada tiene las tablas requeridas y no generaciones_ia',async()=>{
 const [filas]=await pool.execute(
  `SELECT TABLE_NAME FROM information_schema.TABLES
   WHERE TABLE_SCHEMA=? AND TABLE_TYPE='BASE TABLE'`,
  [env.db.database]
 );
 const nombres=filas.map(fila=>fila.TABLE_NAME);
 const requeridas=['roles','usuarios','tipos_documento','plantillas','documentos','versiones_documento','archivos_referencia','recuperaciones_password'];
 for(const nombre of requeridas)assert.ok(nombres.includes(nombre),`Falta la tabla ${nombre} en MySQL`);
 assert.equal(nombres.includes('generaciones_ia'),false);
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

test.after(async()=>pool.end());
