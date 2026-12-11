const HttpError=require('../utils/HttpError');

module.exports=(req,res,next)=>{
 if(typeof req.body?.datos!=='string')return next(new HttpError(400,'Faltan los datos de la plantilla','INVALID_TEMPLATE_DATA'));
 try{req.body=JSON.parse(req.body.datos);}
 catch{return next(new HttpError(400,'Los datos de la plantilla no son JSON válido','INVALID_TEMPLATE_DATA'));}
 next();
};
