const express = require("express");
const router = express.Router();

router.use("/UserSignUp", require("../UserSignUp"));
router.use("/Login", require("../Login"));

module.exports = router;
