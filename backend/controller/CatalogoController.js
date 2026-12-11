const Service=require('../service/CatalogoService');
const listar=async(req,res)=>res.json(await Service.listar(req.usuario?.rol==='Administrador'&&req.query.inactivas==='true'));
const crear=async(req,res)=>res.status(201).json(await Service.crear(req.body));
const editar=async(req,res)=>res.json(await Service.editar(req.params.id,req.body));
module.exports={listar,crear,editar};
