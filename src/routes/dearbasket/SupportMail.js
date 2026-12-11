// routes/API/DEARBASKET/SupportMail.js
//
// Server-side support-ticket mail sender.
// SMTP credentials live ONLY on the server (.env) and are never shipped in the app.
// The mobile app calls POST /SupportMail/send with the ticket content.

const express = require("express");
const https = require("https");
const { URL } = require("url");

const router = express.Router();

const clean = (value) => String(value ?? "").trim();

const MAIL_GATEWAY_URL =
  process.env.MAIL_GATEWAY_URL || "https://mailserver.metatronnest.com/send-dynamic";
const SMTP_HOST = process.env.SMTP_HOST || "mail.metatronnest.com";
const SMTP_PORT = Number(process.env.SMTP_PORT || 587);
const SMTP_SECURE =
  String(process.env.SMTP_SECURE || "false").trim().toLowerCase() === "true";
const SMTP_USER = clean(process.env.SMTP_USER);
const SMTP_PASS = String(process.env.SMTP_PASS ?? "");
const MAIL_FROM =
  process.env.MAIL_FROM || "Dear-Basket Support <admin@metatronnest.com>";
const MAIL_API_KEY = clean(process.env.MAIL_API_KEY);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_MESSAGE_BYTES = 200 * 1024;

// Simple in-memory rate limit (per IP). Enough to stop casual abuse until the
// auth phase adds proper admin authentication.
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX_REQUESTS = 30;
const rateBuckets = new Map();

const isRateLimited = (ip) => {
  const now = Date.now();
  const bucket = rateBuckets.get(ip);
  if (!bucket || now - bucket.startedAt > RATE_WINDOW_MS) {
    rateBuckets.set(ip, { startedAt: now, count: 1 });
    return false;
  }
  bucket.count += 1;
  return bucket.count > RATE_MAX_REQUESTS;
};

const postToGateway = (payload) =>
  new Promise((resolve, reject) => {
    let target;
    try {
      target = new URL(MAIL_GATEWAY_URL);
    } catch (error) {
      reject(new Error("Invalid MAIL_GATEWAY_URL."));
      return;
    }

    const body = JSON.stringify(payload);
    const req = https.request(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port || 443,
        path: `${target.pathname}${target.search}`,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
        },
        timeout: 20000,
      },
      (res) => {
        let raw = "";
        res.on("data", (chunk) => (raw += chunk));
        res.on("end", () => {
          let json = null;
          try {
            json = JSON.parse(raw);
          } catch (error) {
            /* non-JSON response */
          }
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve({ status: res.statusCode, json, raw });
          } else {
            reject(
              new Error(
                `Mail gateway returned HTTP ${res.statusCode}: ${raw.slice(0, 200)}`
              )
            );
          }
        });
      }
    );

    req.on("timeout", () => req.destroy(new Error("Mail gateway timed out.")));
    req.on("error", reject);
    req.write(body);
    req.end();
  });

// POST /SupportMail/send
router.post("/send", async (req, res) => {
  try {
    // Shared app key (not the SMTP password). Rejects open-relay abuse.
    if (MAIL_API_KEY && clean(req.body.mailKey) !== MAIL_API_KEY) {
      return res
        .status(401)
        .json({ success: false, message: "Unauthorized." });
    }

    const to = req.body.to;
    const subject = clean(req.body.subject);
    const message = String(req.body.message ?? "");

    if (!to || !subject || !message) {
      return res.status(400).json({
        success: false,
        message: "to, subject and message are required.",
      });
    }

    const recipients = (Array.isArray(to) ? to : [to])
      .map((value) => clean(value))
      .filter(Boolean);

    if (recipients.length === 0 || !recipients.every((value) => EMAIL_RE.test(value))) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid recipient email address." });
    }

    if (Buffer.byteLength(message, "utf8") > MAX_MESSAGE_BYTES) {
      return res
        .status(413)
        .json({ success: false, message: "Message is too large." });
    }

    if (isRateLimited(req.ip)) {
      return res
        .status(429)
        .json({ success: false, message: "Too many requests. Try again later." });
    }

    if (!SMTP_USER || !SMTP_PASS) {
      console.error("[SupportMail] SMTP credentials are not configured.");
      return res
        .status(500)
        .json({ success: false, message: "Mail service is not configured." });
    }

    const gatewayResult = await postToGateway({
      smtp: {
        host: SMTP_HOST,
        port: SMTP_PORT,
        secure: SMTP_SECURE,
        user: SMTP_USER,
        password: SMTP_PASS,
      },
      from: MAIL_FROM,
      to: recipients.join(", "),
      subject,
      message,
    });

    if (gatewayResult.json && gatewayResult.json.success === false) {
      return res
        .status(502)
        .json({ success: false, message: "Mail gateway rejected the message." });
    }

    return res.json({
      success: true,
      message: "Email sent.",
      to: recipients,
      messageId: gatewayResult.json?.details?.messageId || null,
    });
  } catch (error) {
    console.error("[SupportMail] send failed:", error.message);
    return res
      .status(502)
      .json({ success: false, message: "Unable to send email." });
  }
});

module.exports = router;