const {pool}=require('../config/db');
const SELECT=`SELECT p.*, t.nombre AS tipo_documento, CONCAT(u.nombres,' ',u.apellidos) AS creador FROM plantillas p JOIN tipos_documento t ON t.id_tipo_documento=p.id_tipo_documento JOIN usuarios u ON u.id_usuario=p.id_creador`;
function parseJson(value){
 if(typeof value!=='string')return value;
 try{return JSON.parse(value);}catch{return null;}
}
const buscar=async(id,db=pool)=> {
 const plantilla=(await db.execute(`${SELECT} WHERE p.id_plantilla=?`,[id]))[0][0]||null;
 if(plantilla){
  plantilla.definicion_campos=parseJson(plantilla.definicion_campos);
  plantilla.metadatos_plantilla=parseJson(plantilla.metadatos_plantilla);
 }
 return plantilla;
};
const listar=async({inactivas=false,tipoId}={})=> {
 let where=[],params=[];
 if(!inactivas)where.push("p.estado='activa'");
 if(tipoId){where.push('p.id_tipo_documento=?');params.push(tipoId);}
 return (await pool.execute(`${SELECT} ${where.length?'WHERE '+where.join(' AND '):''} ORDER BY p.fecha_creacion DESC LIMIT 200`,params))[0];
};
const crear=async(data,db=pool)=> {
 const [r]=await db.execute(
  'INSERT INTO plantillas (id_tipo_documento,id_creador,nombre,descripcion,clave_blob,secure_url,public_id,resource_type,delivery_type,tamano_bytes,definicion_campos,metadatos_plantilla) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
  [data.id_tipo_documento,data.id_creador,data.nombre,data.descripcion||null,data.clave_blob,data.secure_url||null,data.public_id||null,data.resource_type||null,data.delivery_type||null,data.tamano_bytes||null,JSON.stringify(data.definicion_campos||[]),JSON.stringify(data.metadatos_plantilla||{})]
 );
 return buscar(r.insertId,db);
};
const actualizar=async(id,data)=> {
 const campos=[],params=[];
 for(const key of ['id_tipo_documento','nombre','descripcion','clave_blob','secure_url','public_id','resource_type','delivery_type','tamano_bytes','definicion_campos','metadatos_plantilla','estado'])if(data[key]!==undefined){
  campos.push(`${key}=?`);
  params.push(['definicion_campos','metadatos_plantilla'].includes(key)?JSON.stringify(data[key]):data[key]);
 }
 if(data.clave_blob)campos.push('revision=revision+1');
 if(campos.length)await pool.execute(`UPDATE plantillas SET ${campos.join(',')} WHERE id_plantilla=?`,[...params,id]);
 return buscar(id);
};
const listarCloudinaryPublicas=async()=> (await pool.execute("SELECT * FROM plantillas WHERE delivery_type='upload' AND secure_url IS NOT NULL"))[0];
const actualizarAlmacenamiento=async(id,data)=>pool.execute('UPDATE plantillas SET clave_blob=?,secure_url=?,public_id=?,resource_type=?,delivery_type=?,tamano_bytes=? WHERE id_plantilla=?',[data.clave_blob,data.secure_url,data.public_id,data.resource_type,data.delivery_type,data.tamano_bytes,id]);
module.exports={buscar,listar,crear,actualizar,listarCloudinaryPublicas,actualizarAlmacenamiento};
