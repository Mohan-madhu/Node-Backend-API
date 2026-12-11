const express = require('express');
const router = express.Router();

router.use('/Auth', require('./Auth'));
router.use('/FileUpload', require('./FileUpload'));

module.exports = router;
