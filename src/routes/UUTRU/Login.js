// routes/Login.js
const express = require("express");
const router = express.Router();
const { pool, poolConnect, sql } = require("../../config/db_uutru");

const stripPasswordFields = (record) => Object.fromEntries(
  Object.entries(record || {}).filter(([key]) => !/^(password|passwordhash|password_hash)$/i.test(key))
);

// Error Messages
const ERROR_MESSAGES = {
  DB_CONNECTION: "Database connection error",
  LOGIN_FAILED: "Login failed",
  INVALID_CREDENTIALS: "Invalid username or password",
  MISSING_CREDENTIALS: "Both username and password are required",
  ACCOUNT_LOCKED: "Account locked. Try again in 30 minutes.",
  TOO_MANY_ATTEMPTS: "Too many failed attempts. Account temporarily locked."
};

// Field Types
const FIELD_TYPES = {
  username: { type: sql.NVarChar, maxLength: 255 },
  password: { type: sql.NVarChar, maxLength: 255 }
};

// POST /Login
router.post("/", async (req, res) => {
  try {
    const { username, password } = req.body;

    // Basic validation
    if (!username?.trim() || !password?.trim()) {
      return res.status(400).json({
        success: false,
        message: ERROR_MESSAGES.MISSING_CREDENTIALS,
        error_code: "MISSING_CREDENTIALS"
      });
    }

    await poolConnect;
    
    const request = pool.request()
      .input("username", FIELD_TYPES.username.type, username.trim())
      .input("password", FIELD_TYPES.password.type, password.trim())
      .output("sts", sql.Int)
      .output("msg", sql.NVarChar(sql.MAX));

    const result = await request.execute("sp_login");

    // Handle responses
    switch (result.output.sts) {
      case 1: // Success
        return res.status(200).json({
          success: true,
          message: result.output.msg,
          data: {
            user: stripPasswordFields(result.recordset[0]),
            login_time: new Date().toISOString()
          }
        });
        
      case 0: // Failure
        const isLocked = result.output.msg.includes("locked");
        return res.status(isLocked ? 403 : 401).json({
          success: false,
          message: result.output.msg,
          error_code: isLocked ? "ACCOUNT_LOCKED" : "INVALID_CREDENTIALS"
        });
        
      default:
        return res.status(500).json({
          success: false,
          message: ERROR_MESSAGES.LOGIN_FAILED
        });
    }

  } catch (err) {
    console.error("Login error:", err);
    
    return res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.DB_CONNECTION,
      error_code: "DATABASE_ERROR",
      system_message: err.message
    });
  }
});

module.exports = router;
