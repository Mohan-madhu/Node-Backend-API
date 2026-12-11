const express = require('express');
const router = express.Router();

router.use('/Login', require('./Login'));
router.use('/User', require('./User'));
router.use('/Product', require('./Product'));
router.use('/ProductStock', require('./ProductStock'));
router.use('/Images', require('./Images'));
router.use('/Orders', require('./Orders'));
router.use('/OrderDetails', require('./OrderDetails'));
router.use('/FileUpload', require('./FileUpload'));

module.exports = router;
