const express = require('express');
const router = express.Router();



router.use("/users", require("./users"));
router.use("/decisions", require("./decisions"));
router.use("/analyze", require("./analyze"));
router.use("/manual", require("./manual"));
router.use("/logs", require("./logs"));

module.exports = router;
