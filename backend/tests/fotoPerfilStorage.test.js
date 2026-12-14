const test=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module');
const {env}=require('../config/env');

test('las fotos respetan el almacenamiento configurado y compensan errores de MySQL',async t=>{
 const originalDriver=env.storageDriver;
 const files=new Map();
 const deleted=[];
 const image=Buffer.from([0xff,0xd8,0xff,0x00]);
 let photo=null,failSave=false;
 const mocks={
  '../config/cloudinary':{uploader:{upload_stream(){throw new Error('No debe usar Cloudinary');}}},
  '../repository/UsuarioRepository':{
   async buscarPorId(){return {id_usuario:7,foto_perfil_clave_blob:photo};},
   async cambiarFoto(id,key){if(failSave)throw new Error('MySQL no disponible');photo=key;}
  },
  '../service/AlmacenamientoService':{
   async guardar(store,key,bytes){assert.equal(store,'perfiles');files.set(key,bytes);},
   async leer(store,key){assert.equal(store,'perfiles');return files.get(key)||null;},
   async eliminar(store,key){assert.equal(store,'perfiles');deleted.push(key);files.delete(key);}
  }
 };
 const originals=new Map();
 for(const [name,exports] of Object.entries(mocks)){
  const filename=require.resolve(name);
  originals.set(filename,require.cache[filename]);
  const mocked=new Module(filename);mocked.filename=filename;mocked.loaded=true;mocked.exports=exports;
  require.cache[filename]=mocked;
 }
 const servicePath=require.resolve('../service/UsuarioService');
 const originalService=require.cache[servicePath];
 delete require.cache[servicePath];
 t.after(()=>{
  env.storageDriver=originalDriver;
  for(const [filename,original] of originals){if(original)require.cache[filename]=original;else delete require.cache[filename];}
  if(originalService)require.cache[servicePath]=originalService;else delete require.cache[servicePath];
 });
 const Service=require('../service/UsuarioService');
 for(const driver of ['local','netlify']){
  await t.test(`sube y recupera la foto con ${driver}`,async()=>{
   env.storageDriver=driver;
   const previous=photo;
   const result=await Service.subirFoto(7,{buffer:image});
   assert.equal(result.foto_perfil_url,null);
   assert.equal(result.foto_perfil_clave_blob,photo);
   assert.match(photo,/^usuario-7\/[a-f0-9-]+\.jpg$/);
   assert.deepEqual(await Service.obtenerFoto(7),{bytes:image,tipoMime:'image/jpeg'});
   if(previous)assert.ok(deleted.includes(previous));
  });
 }
 await t.test('limpia la nueva carga y conserva la foto anterior si falla la base',async()=>{
  const previous=photo;
  failSave=true;
  await assert.rejects(Service.subirFoto(7,{buffer:image}),/MySQL no disponible/);
  assert.equal(photo,previous);
  assert.deepEqual([...files.keys()],[previous]);
 });
});
