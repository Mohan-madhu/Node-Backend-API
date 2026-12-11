const express = require("express");
const router = express.Router();

router.use("/DearKitchen/MealTypes", require("../Dear-Kitchen/DK_MealTypes"));
router.use("/DearKitchen/Kitchens", require("../Dear-Kitchen/DK_Kitchens"));
router.use("/DearKitchen/KitchenImages", require("../Dear-Kitchen/DK_KitchenImages"));
router.use("/DearKitchen/Timeslots", require("../Dear-Kitchen/DK_Timeslots"));
router.use("/DearKitchen/MenuCategories", require("../Dear-Kitchen/DK_MenuCategories"));
router.use("/DearKitchen/MenuItems", require("../Dear-Kitchen/DK_MenuItems"));
router.use("/DearKitchen/Orders", require("../Dear-Kitchen/DK_Orders"));
router.use("/DearKitchen/OrderItems", require("../Dear-Kitchen/DK_OrderItems"));
router.use("/DearKitchen/Ratings", require("../Dear-Kitchen/DK_Ratings"));

module.exports = router;
