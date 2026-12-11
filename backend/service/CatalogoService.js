const Tipos=require('../repository/TipoDocumentoRepository');
const HttpError=require('../utils/HttpError');
const {assertId}=require('../utils/helpers');
const listar=(admin=false)=>Tipos.listar(admin);
const crear=(data)=>Tipos.crear(data);
async function editar(id,data){id=assertId(id);if(!await Tipos.buscar(id))throw new HttpError(404,'Tipo de documento no existe');return Tipos.actualizar(id,data);}
module.exports={listar,crear,editar};
