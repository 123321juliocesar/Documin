const {pool}=require('../config/db');
const listar=async(incluirInactivos=false)=> (await pool.execute(`SELECT * FROM tipos_documento ${incluirInactivos?'':"WHERE estado='activo'"} ORDER BY nombre`))[0];
const buscar=async(id)=> (await pool.execute('SELECT * FROM tipos_documento WHERE id_tipo_documento=?',[id]))[0][0]||null;
const crear=async({nombre,descripcion})=> { const [r]=await pool.execute('INSERT INTO tipos_documento (nombre,descripcion) VALUES (?,?)',[nombre,descripcion||null]);return buscar(r.insertId); };
const actualizar=async(id,data)=> {const f=[],v=[]; for(const k of ['nombre','descripcion','estado']) if(data[k]!==undefined){f.push(`${k}=?`);v.push(data[k]);} if(f.length) await pool.execute(`UPDATE tipos_documento SET ${f.join(',')} WHERE id_tipo_documento=?`,[...v,id]);return buscar(id);};
module.exports={listar,buscar,crear,actualizar};
