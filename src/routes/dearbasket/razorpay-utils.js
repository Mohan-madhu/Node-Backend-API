const crypto = require("crypto");

/**
 * HMAC-SHA256 hex digest.
 */
function hmacSha256Hex(message, secret) {
  return crypto.createHmac("sha256", String(secret)).update(message).digest("hex");
}

/**
 * Constant-time string comparison.
 */
function safeEqual(a, b) {
  const left = Buffer.from(String(a || ""), "utf8");
  const right = Buffer.from(String(b || ""), "utf8");
  if (left.length === 0 || left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

/**
 * Razorpay payment signature: HMAC_SHA256(order_id + "|" + payment_id, key_secret)
 */
function verifyPaymentSignature({ orderId, paymentId, signature, secret }) {
  if (!orderId || !paymentId || !signature || !secret) return false;
  const expected = hmacSha256Hex(`${orderId}|${paymentId}`, secret);
  return safeEqual(expected, signature);
}

/**
 * Razorpay webhook signature: HMAC_SHA256(raw request body, webhook secret)
 * rawBody must be the untouched Buffer/string, never a parsed object.
 */
function verifyWebhookSignature({ rawBody, signature, secret }) {
  if (!rawBody || !signature || !secret) return false;
  const body = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), "utf8");
  const expected = hmacSha256Hex(body, secret);
  return safeEqual(expected, signature);
}

/**
 * Razorpay receipt must be unique, ASCII and <= 40 chars.
 */
function buildReceipt(orderId) {
  const base = String(orderId || "order")
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 20);
  const stamp = Date.now().toString(36);
  return `${base}_${stamp}`.slice(0, 40);
}

module.exports = {
  hmacSha256Hex,
  safeEqual,
  verifyPaymentSignature,
  verifyWebhookSignature,
  buildReceipt,
};
