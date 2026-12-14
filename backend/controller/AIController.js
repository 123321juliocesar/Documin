const AI = require('../service/AIService');

const proveedores = async (req, res) => res.json(AI.providerList());

module.exports = { proveedores };
