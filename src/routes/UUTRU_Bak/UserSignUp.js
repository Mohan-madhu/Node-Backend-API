const express = require('express');
const router = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_uutru');

// POST /UserSignUp
router.post('/', async (req, res, next) => {
  console.log('[1] Starting UserSignUp endpoint');
  
  try {
    // Immediately log that we're starting
    console.log('[2] Entering try block');
    
    // Add validation that req.body exists
    if (!req.body) {
      console.error('[3] ERROR: No request body received');
      return res.status(400).json({ 
        success: false,
        message: 'Request body is required' 
      });
    }

    console.log('[4] Destructuring request body');
    const {
      fullname,
      dob,
      profile = 'No File Uploaded',
      address = '',
      mobile,
      usertype = 'USER',
      username,
      password,
      rcu: createdby = 'SYSTEM'
    } = req.body;

    // Log the received values (mask sensitive data)
    console.log('[5] Received data:', {
      fullname: fullname ? '***' : null,
      mobile: mobile ? '***' : null,
      usertype,
      username: username ? '***' : null,
      password: password ? '*****' : null,
      createdby: createdby ? '***' : null
    });

    // Validate required fields with more detailed checks
    console.log('[6] Validating required fields');
    const missingFields = [];
    if (!fullname) missingFields.push('fullname');
    if (!mobile) missingFields.push('mobile');
    if (!password) missingFields.push('password');

    if (missingFields.length > 0) {
      console.error(`[7] Validation failed - missing: ${missingFields.join(', ')}`);
      return res.status(400).json({ 
        success: false,
        message: `Missing required fields: ${missingFields.join(', ')}`,
        missingFields
      });
    }

    // Use mobile as username if not provided
    const finalUsername = username || mobile;
    console.log('[8] Final username:', finalUsername ? '***' : null);

    console.log('[9] Connecting to database pool');
    try {
      await poolConnect;
      console.log('[10] Database pool connected successfully');
    } catch (poolError) {
      console.error('[11] Database pool connection failed:', poolError);
      throw new Error('Database connection failed');
    }

    // 1. First check for duplicate user (by mobile or username)
    console.log('[12] Starting duplicate user check');
    let duplicateCheck;
    try {
      const checkRequest = pool.request()
        .input('mobile', sql.NVarChar(20), mobile)
        .input('username', sql.NVarChar(50), finalUsername);

      const checkQuery = `
        SELECT COUNT(*) AS userCount 
        FROM tbl_users 
        WHERE mobile = @mobile OR username = @username
      `;

      console.log('[13] Executing duplicate check query');
      duplicateCheck = await checkRequest.query(checkQuery);
      console.log('[14] Duplicate check result:', {
        recordsets: duplicateCheck.recordsets ? duplicateCheck.recordsets.length : 0,
        recordset: duplicateCheck.recordset ? duplicateCheck.recordset.length : 0,
        output: duplicateCheck.output
      });
    } catch (queryError) {
      console.error('[15] ERROR in duplicate check query:', queryError);
      throw new Error('Duplicate check query failed');
    }

    // Add more defensive checks for the recordset
    if (!duplicateCheck || !duplicateCheck.recordset || !Array.isArray(duplicateCheck.recordset)) {
      console.error('[16] ERROR: Invalid recordset structure from duplicate check');
      throw new Error('Invalid database response format');
    }

    if (duplicateCheck.recordset.length === 0) {
      console.error('[17] ERROR: Empty recordset from duplicate check');
      throw new Error('No records returned from duplicate check');
    }

    const userCount = duplicateCheck.recordset[0].userCount;
    if (userCount === undefined || userCount === null) {
      console.error('[18] ERROR: userCount property missing');
      throw new Error('userCount property not found in response');
    }

    const userExists = userCount > 0;
    console.log('[19] User exists:', userExists);

    if (userExists) {
      console.log('[20] Duplicate user found');
      return res.status(409).json({
        success: false,
        message: 'User already exists with this mobile or username'
      });
    }

    // Rest of your code remains the same...
    // [Previous code continues from here with similar logging]

  } catch (err) {
    console.error('[99] TOP-LEVEL ERROR CAUGHT:', {
      message: err.message,
      stack: err.stack,
      type: typeof err,
      constructor: err.constructor ? err.constructor.name : 'unknown'
    });
    
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: process.env.NODE_ENV === 'development' ? {
        message: err.message,
        stack: err.stack
      } : undefined
    });
  }
});

module.exports = router;