const express = require('express');
const router = express.Router();

router.use('/Entry', require('./Entry'));


module.exports = router;
