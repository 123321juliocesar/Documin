const test=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module');
const {Writable}=require('node:stream');
const {env}=require('../config/env');

const cloudinaryPath=require.resolve('../config/cloudinary');
const usuarioRepositoryPath=require.resolve('../repository/UsuarioRepository');
const almacenamientoPath=require.resolve('../service/AlmacenamientoService');
const cloudNameOriginal=env.cloudinaryCloudName;
const storageDriverOriginal=env.storageDriver;
env.cloudinaryCloudName='prueba';
env.storageDriver='cloudinary';
const cloudinary={
 uploader:{
  upload_stream(opciones,callback){
   this.opciones=opciones;
   return new Writable({
    write(chunk,encoding,continuar){continuar();},
    final(continuar){
     callback(null,{
      public_id:`perfiles/${opciones.public_id}`,
      secure_url:'https://res.cloudinary.com/prueba/image/upload/v123/perfiles/foto.jpg'
     });
     continuar();
    }
   });
  },
  async destroy(){return {result:'ok'};}
 }
};
const repoState={foto:null};
const repository={
 async buscarPorId(){return {id_usuario:7,foto_perfil_clave_blob:repoState.foto};},
 async cambiarFoto(id,url){repoState.foto=url;}
};
function mockModule(filename,exports){
 const mocked=new Module(filename);
 mocked.filename=filename;
 mocked.loaded=true;
 mocked.exports=exports;
 require.cache[filename]=mocked;
}
mockModule(cloudinaryPath,cloudinary);
mockModule(usuarioRepositoryPath,repository);
mockModule(almacenamientoPath,{async eliminar(){},async leer(){return null;}});
const Service=require('../service/UsuarioService');

test('guarda y devuelve la URL segura de Cloudinary como foto de perfil',async t=>{
 repoState.foto=null;
 t.after(()=>{
  env.cloudinaryCloudName=cloudNameOriginal;
  env.storageDriver=storageDriverOriginal;
  delete require.cache[cloudinaryPath];
  delete require.cache[usuarioRepositoryPath];
  delete require.cache[almacenamientoPath];
  delete require.cache[require.resolve('../service/UsuarioService')];
 });

 const result=await Service.subirFoto(7,{buffer:Buffer.from([0xff,0xd8,0xff,0x00])});

 assert.equal(repoState.foto,result.foto_perfil_url);
 assert.equal(result.foto_perfil_url,'https://res.cloudinary.com/prueba/image/upload/v123/perfiles/foto.jpg');
 assert.equal(cloudinary.uploader.opciones.resource_type,'image');
 assert.equal(cloudinary.uploader.opciones.asset_folder,'imagenes/perfiles');
 assert.equal(cloudinary.uploader.opciones.use_asset_folder_as_public_id_prefix,false);
 assert.deepEqual(await Service.obtenerFoto(7),{url:result.foto_perfil_url});
 assert.equal((await Service.perfil(7)).foto_perfil_url,result.foto_perfil_url);
});
