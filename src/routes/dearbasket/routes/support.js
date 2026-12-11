const express = require("express");
const router = express.Router();

router.use("/PregnancyApplication", require("../PregnancyApplication"));
router.use("/SupportMail", require("../SupportMail"));

try {
  router.use("/FileUpload", require("../FileUpload"));
} catch (error) {
  // The upload controller is supplied separately in production. Keep the API
  // bootable locally while making the missing dependency visible in logs.
  console.warn("[api] FileUpload route disabled:", error.message);
}

module.exports = router;
