const express = require("express");
const router = express.Router();

router.use("/MenuSectionCategory", require("../MenuSectionCategory"));
router.use("/Menu", require("../Menu"));
router.use("/Section", require("../Section"));
router.use("/Category", require("../Category"));
router.use("/Type", require("../Type"));
router.use("/Product", require("../Product"));
router.use("/ProductVariant", require("../ProductVariant"));
router.use("/Products_new", require("../Products_new"));
router.use("/ProductImages", require("../ProductImages"));
router.use("/ProductAttributes", require("../ProductAttributes"));
router.use("/ProductReviews", require("../ProductReviews"));
router.use("/ProductOffers", require("../ProductOffers"));
router.use("/Offers", require("../Offers"));

module.exports = router;
