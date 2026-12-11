/**
 * Local development entry point for the Dear-Basket API.
 *
 * Production already has its own server bootstrap. If you deploy this folder,
 * copy the webhook raw-body mount below into the production app.js BEFORE
 * express.json() - signature verification needs the untouched raw body.
 */
require("dotenv").config();

const express = require("express");
const cors = require("cors");
const path = require("path");

const app = express();

app.use(cors());

// Razorpay webhooks MUST receive the raw request body. Mount this before express.json().
app.use(
  "/API/DEARBASKET/Payment/webhook",
  express.raw({ type: "*/*", limit: "2mb" })
);

app.use(express.json({ limit: "10mb" }));

// Catalog/profile records store virtual paths such as
// ~/Uploads/DearBasket/Product Images/<file>.jpg. Expose the upload root at
// /Uploads so the shared-domain /node/ prefix can serve those files directly.
app.use("/Uploads", express.static(path.join(process.cwd(), "Uploads"), {
  fallthrough: false,
  index: false,
}));

app.get("/health", (req, res) => {
  res.json({ status: "ok", service: "dear-basket-backend", time: new Date().toISOString() });
});

app.use("/API/DEARBASKET", require("./routes/dearbasket"));

// Fallback error handler (the production server has its own).
app.use((err, req, res, next) => {
  console.error("[api] unhandled error:", err);
  if (res.headersSent) return next(err);
  res.status(err.status || 500).json({
    message: err.message || "Internal server error",
  });
});

const port = Number(process.env.PORT || 15000);
module.exports = app;

