const { Router } = require('express');
const { autenticar } = require('../middleware/autorizacion');
const controller = require('../controller/AIController');

const router = Router();
router.use(autenticar);
router.get('/providers', controller.proveedores);

module.exports = router;
