const express = require("express");
const router = express.Router();

router.use("/DailyMilkRegistration", require("../DailyMilkRegistration"));
router.use("/DailyMilkProducts", require("../DailyMilkProducts"));
router.use("/DailyMilkBooking", require("../DailyMilkBooking"));
router.use("/DailyMilkStatus", require("../DailyMilkStatus"));
router.use("/DailyMilkOrders", require("../DailyMilkOrders"));
router.use("/DailyMilkComplaint", require("../DailyMilkComplaint"));

module.exports = router;
