const Gemini=require('../service/GeminiService');

const responder=async(req,res)=>res.json(await Gemini.responderChat(req.body));

module.exports={responder};
