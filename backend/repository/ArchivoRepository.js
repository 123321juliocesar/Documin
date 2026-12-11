const {pool}=require('../config/db');
const buscar=async (id,db=pool) => (await db.execute('SELECT * FROM archivos_referencia WHERE id_archivo=?',[id]))[0][0]||null;
const listarPlantilla=async id => (await pool.execute('SELECT * FROM archivos_referencia WHERE id_plantilla=? ORDER BY fecha_subida DESC',[id]))[0];
const listarDocumento=async (id,db=pool) => (await db.execute('SELECT * FROM archivos_referencia WHERE id_documento=? ORDER BY fecha_subida DESC',[id]))[0];
const crear=async (data,db=pool)=>{
 const [r]=await db.execute('INSERT INTO archivos_referencia (id_plantilla,id_documento,id_usuario_subio,nombre,descripcion,clave_blob,secure_url,public_id,resource_type,delivery_type,tipo_mime,tamano_bytes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',[
 data.id_plantilla||null,data.id_documento||null,data.id_usuario_subio,data.nombre,data.descripcion||null,data.clave_blob,data.secure_url||null,data.public_id||null,data.resource_type||null,data.delivery_type||null,data.tipo_mime,data.tamano_bytes]);return buscar(r.insertId,db);
};
const eliminar=async id=>pool.execute('DELETE FROM archivos_referencia WHERE id_archivo=?',[id]);
const eliminarPorDocumento=async(id,db=pool)=>db.execute('DELETE FROM archivos_referencia WHERE id_documento=?',[id]);
const listarCloudinaryPublicos=async()=> (await pool.execute("SELECT * FROM archivos_referencia WHERE delivery_type='upload' AND secure_url IS NOT NULL"))[0];
const actualizarAlmacenamiento=async(id,data)=>pool.execute('UPDATE archivos_referencia SET clave_blob=?,secure_url=?,public_id=?,resource_type=?,delivery_type=? WHERE id_archivo=?',[data.clave_blob,data.secure_url,data.public_id,data.resource_type,data.delivery_type,id]);
module.exports={buscar,listarPlantilla,listarDocumento,crear,eliminar,eliminarPorDocumento,listarCloudinaryPublicos,actualizarAlmacenamiento};
