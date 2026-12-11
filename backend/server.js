const {env,validateEnv}=require('./config/env');
const {pool}=require('./config/db');
const app=require('./app');
async function main(){
 validateEnv();
 try{
  await pool.query('SELECT 1');
 }catch(error){
  const code=error&&typeof error.code==='string'?` (${error.code})`:'';
  throw new Error(`No se pudo conectar a MySQL${code}. Verifica la red y las variables DB_HOST, DB_PORT, DB_USER y DB_NAME.`);
 }
 const server=app.listen(env.port,'0.0.0.0',()=>console.log(`Servidor disponible en http://0.0.0.0:${env.port}`));
 const apagar=async()=>{server.close(async()=>{await pool.end();process.exit(0);});};
 process.on('SIGINT',apagar);process.on('SIGTERM',apagar);
}
if(require.main===module)main().catch(e=>{console.error('No se pudo iniciar el backend:',e.message);process.exit(1);});
module.exports={main};
