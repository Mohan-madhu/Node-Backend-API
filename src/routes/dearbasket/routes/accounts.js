const express = require("express");
const router = express.Router();

router.use("/User", require("../User"));
router.use("/PartnerApplication", require("../PartnerApplication"));
router.use("/PartnerPayoutApplication", require("../PartnerPayoutApplication"));
router.use("/AdminSettings", require("../AdminSettings"));
router.use("/AdminDashboard", require("../AdminDashboard"));

module.exports = router;
