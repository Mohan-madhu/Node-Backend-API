const express = require('express');
const router = express.Router();


// pull in each table-file
router.use("/Admin", require("./Admin"));
router.use("/Carousel", require("./Carousel"));





module.exports = router;
