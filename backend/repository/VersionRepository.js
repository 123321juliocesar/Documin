const {pool}=require('../config/db');
const listar=async(id,db=pool)=>(await db.execute('SELECT * FROM versiones_documento WHERE id_documento=? ORDER BY numero_version DESC',[id]))[0];
const buscar=async(id,n,db=pool)=>(await db.execute('SELECT * FROM versiones_documento WHERE id_documento=? AND numero_version=?',[id,n]))[0][0]||null;
const siguienteNumero=async(id,db)=>{const [r]=await db.execute('SELECT COALESCE(MAX(numero_version),0)+1 AS siguiente FROM versiones_documento WHERE id_documento=?',[id]);return r[0].siguiente;};
const crear=async(data,db)=>db.execute('INSERT INTO versiones_documento (id_documento,id_usuario_editor,numero_version,clave_blob) VALUES (?,?,?,?)',[data.id_documento,data.id_usuario_editor,data.numero_version,data.clave_blob]);
const eliminarPorDocumento=async(id,db=pool)=>db.execute('DELETE FROM versiones_documento WHERE id_documento=?',[id]);
module.exports={listar,buscar,siguienteNumero,crear,eliminarPorDocumento};
