const {pool}=require('../config/db');
const buscar=async(id,db=pool,{bloquear=false}={})=>(await db.execute(`SELECT * FROM documentos WHERE id_documento=? ${bloquear?'FOR UPDATE':''}`,[id]))[0][0]||null;
const listar=async(usuarioId,estado)=> {
 const cond=['id_usuario=?'],args=[usuarioId];
 if(estado){cond.push('estado=?');args.push(estado);}
 else cond.push("estado<>'archivado'");
 return (await pool.execute(`SELECT * FROM documentos WHERE ${cond.join(' AND ')} ORDER BY fecha_actualizacion DESC LIMIT 300`,args))[0];
};
const crear=async(data)=>{const [r]=await pool.execute('INSERT INTO documentos (id_usuario,id_plantilla,nombre,descripcion,clave_blob_borrador) VALUES (?,?,?,?,?)',[data.id_usuario,data.id_plantilla||null,data.nombre,data.descripcion||null,data.clave_blob_borrador]);return buscar(r.insertId);};
const borrarFisico=async(id,db=pool)=>db.execute('DELETE FROM documentos WHERE id_documento=?',[id]);
const editar=async(id,data)=>{const campos=[],args=[];for(const key of ['nombre','descripcion','estado'])if(data[key]!==undefined){campos.push(`${key}=?`);args.push(data[key]);}if(campos.length)await pool.execute(`UPDATE documentos SET ${campos.join(',')} WHERE id_documento=?`,[...args,id]);return buscar(id);};
const actualizarBorrador=async(id,clave,db=pool)=>db.execute('UPDATE documentos SET clave_blob_borrador=?,tiene_cambios_pendientes=1 WHERE id_documento=?',[clave,id]);
const confirmarGuardado=async(id,clave,db=pool)=>db.execute(`UPDATE documentos SET clave_blob_guardado=?, estado='guardado', tiene_cambios_pendientes=0, fecha_guardado=UTC_TIMESTAMP() WHERE id_documento=?`,[clave,id]);
const restaurar=async(id,db=pool)=>db.execute("UPDATE documentos SET estado=IF(clave_blob_guardado IS NULL,'borrador','guardado') WHERE id_documento=?",[id]);
module.exports={buscar,listar,crear,borrarFisico,editar,actualizarBorrador,confirmarGuardado,restaurar};
