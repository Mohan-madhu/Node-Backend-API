const express = require("express");
const router = express.Router();

router.use("/Payment", require("../Payment"));
router.use("/ProductOrder", require("../ProductOrder"));
router.use("/ProductOrderDetails", require("../ProductOrderDetails"));
router.use("/ProductReturn", require("../ProductReturn"));

module.exports = router;
