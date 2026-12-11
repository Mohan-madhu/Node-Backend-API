const express = require("express");
const router = express.Router();

// pull in each table-file
router.use('/Client',             require('./Client'));
router.use('/ClientProductsPrice',require('./ClientProductsPrice'));
router.use('/Login',              require('./Login'));
router.use('/Order',              require('./Order'));
router.use('/Payment',            require('./Payment'));
router.use('/Product',            require('./Product'));
router.use('/SubOrders',          require('./SubOrders'));
router.use('/User',               require('./User'));
router.use('/UserSignUp',         require('./UserSignUp'));
router.use('/FileUpload',         require('./FileUpload'));

// …more tables as you add them…

module.exports = router;
