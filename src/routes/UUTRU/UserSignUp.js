// routes/UserSignUp.js
const express = require("express");
const router = express.Router();
const { pool, poolConnect, sql } = require("../../config/db_uutru");

const stripPasswordFields = (record) => Object.fromEntries(
  Object.entries(record || {}).filter(([key]) => !/^(password|passwordhash|password_hash)$/i.test(key))
);

// Error messages
const ERROR_MESSAGES = {
  DB_CONNECTION: "Database connection error",
  SIGNUP_FAILED: "User signup failed",
  INVALID_DATA: "Invalid data provided",
  MISSING_CREDENTIALS: "Username and password are required",
  SERVER_ERROR: "Internal server error",
  USERNAME_EXISTS: "Username already exists",
  UNEXPECTED_RESPONSE: "Unexpected stored procedure response format"
};

// Field type definitions
const FIELD_TYPES = {
  fullname: { type: sql.NVarChar, maxLength: 100 },
  dob: { type: sql.DateTime },
  profile: { type: sql.NVarChar, maxLength: 255 },
  address: { type: sql.NVarChar, maxLength: 255 },
  mobile: { type: sql.NVarChar, maxLength: 20 },
  usertype: { type: sql.NVarChar, maxLength: 50 },
  username: { type: sql.NVarChar, maxLength: 50 },
  password: { type: sql.NVarChar, maxLength: 255 },
  createdby: { type: sql.NVarChar, maxLength: 100 }
};

// POST /UserSignUp
router.post("/", async (req, res) => {
  try {
    const {
      fullname,
      dob,
      profile,
      address,
      mobile,
      usertype,
      username,
      password,
      createdby
    } = req.body;

    // Validate required fields
    if (!username || !password) {
      return res.status(400).json({ 
        success: false,
        message: ERROR_MESSAGES.MISSING_CREDENTIALS
      });
    }

    // Connect to the database
    await poolConnect;

    // Prepare the request with input parameters
    const request = pool.request()
      .input("fullname", FIELD_TYPES.fullname.type, fullname || null)
      .input("dob", FIELD_TYPES.dob.type, dob ? new Date(dob) : null)
      .input("profile", FIELD_TYPES.profile.type, profile || null)
      .input("address", FIELD_TYPES.address.type, address || null)
      .input("mobile", FIELD_TYPES.mobile.type, mobile || null)
      .input("usertype", FIELD_TYPES.usertype.type, usertype || null)
      .input("username", FIELD_TYPES.username.type, username)
      .input("password", FIELD_TYPES.password.type, password)
      .input("createdby", FIELD_TYPES.createdby.type, createdby || null)
      .output("sts", sql.Int)
      .output("msg", sql.NVarChar(sql.MAX));

    // Execute the stored procedure
    const result = await request.execute("sp_insertuser");

    // Validate the stored procedure response
    if (!result || result.output === undefined) {
      return res.status(500).json({
        success: false,
        message: ERROR_MESSAGES.UNEXPECTED_RESPONSE
      });
    }

    const status = parseInt(result.output.sts);
    const message = result.output.msg || "";

    // Handle error responses from stored procedure
    if (status !== 1) {
      let errorMessage = message;
      let statusCode = 400;
      
      if (message.includes("already exists") || message.includes("duplicate")) {
        errorMessage = ERROR_MESSAGES.USERNAME_EXISTS;
        statusCode = 409;
      }

      return res.status(statusCode).json({
        success: false,
        message: errorMessage,
        data: {
          storedProcedureStatus: status,
          storedProcedureMessage: message
        }
      });
    }

    // Successful response with safe recordset access
    const userInfo = result.recordset && result.recordset.length > 0
      ? stripPasswordFields(result.recordset[0])
      : null;

    res.status(201).json({
      success: true,
      message: "User signed up successfully",
      data: {
        storedProcedureStatus: status,
        storedProcedureMessage: message,
        userInfo: userInfo
      }
    });

  } catch (err) {
    console.error("Error during user signup:", err);
    
    // Handle specific SQL errors
    if (err.number === 2627) { // Duplicate key error
      return res.status(409).json({
        success: false,
        message: ERROR_MESSAGES.USERNAME_EXISTS,
        error: err.message
      });
    }

    // Handle connection errors
    if (err.code === 'ETIMEOUT' || err.code === 'ESOCKET') {
      return res.status(503).json({
        success: false,
        message: ERROR_MESSAGES.DB_CONNECTION,
        error: err.message
      });
    }

    // Generic error handler
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.SERVER_ERROR,
      error: err.message
    });
  }
});

module.exports = router;
