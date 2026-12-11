const express = require("express");
const router = express.Router();
const authenticate = require("./middleware/authenticate");
const authorizeRequest = require("./middleware/authorizeRequest");

// Authentication is secure-by-default. Login and signup remain reachable so a
// client can establish a session; Razorpay webhooks authenticate themselves via
// their HMAC signature inside Payment.js.
router.use((req, res, next) => {
  const path = String(req.path || "").replace(/\/+$/, "") || "/";
  const isPublic =
    (req.method === "POST" && (path === "/Login" || path === "/UserSignUp")) ||
    (req.method === "POST" && path === "/Payment/webhook") ||
    req.method === "OPTIONS";

  if (isPublic) return next();
  return authenticate(req, res, (error) => {
    if (error) return next(error);
    return authorizeRequest(req, res, next);
  });
});

// Domain route registries preserve every existing public URL while keeping the
// application boundary ready for the next extraction step (controllers,
// services, repositories, and validators).
router.use(require("./routes/auth"));
router.use(require("./routes/catalog"));
router.use(require("./routes/accounts"));
router.use(require("./routes/dailyMilk"));
router.use(require("./routes/commerce"));
router.use(require("./routes/support"));
router.use(require("./routes/dearKitchen"));

module.exports = router;
