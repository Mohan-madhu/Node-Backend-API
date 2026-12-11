// // routes/UserSignUp.js
// const express = require('express');
// const router  = express.Router();
// const { pool, poolConnect, sql } = require('../../config/db_uutru');

// // POST /UserSignUp
// router.post('/', async (req, res, next) => {
//   try {
//     const {
//       fullname,
//       dob,
//       profile,
//       address,
//       mobile,
//       usertype,
//       username,
//       password,
//       createdby
//     } = req.body;

//     // must have at least username & password
//     if (!username || !password) {
//       return res.status(405).json({ message: 'Username and password are required' });
//     }

//     await poolConnect;
//     const request = pool.request()
//       .input('fullname',  sql.NVarChar(sql.MAX), fullname)
//       .input('dob',       sql.NVarChar(sql.MAX), dob)
//       .input('profile',   sql.NVarChar(sql.MAX), profile)
//       .input('address',   sql.NVarChar(sql.MAX), address)
//       .input('mobile',    sql.NVarChar(sql.MAX), mobile)
//       .input('usertype',  sql.NVarChar(sql.MAX), usertype)
//       .input('username',  sql.NVarChar(sql.MAX), username)
//       .input('password',  sql.NVarChar(sql.MAX), password)
//       .input('createdby', sql.NVarChar(sql.MAX), createdby)
//       .output('sts', sql.Int)
//       .output('msg', sql.NVarChar(sql.MAX));

//     // execute the SP
//     const result = await request.execute('sp_insertuser');

//     // build the same response shape
//     const finalResponse = {
//       Status:       result.output.sts.toString(),
//       Message:      result.output.msg,
//       Response:     result.recordset,
//       ResponseCode: '200',
//       RequestReceived: req.body
//     };

//     res.json(finalResponse);
//   } catch (err) {
//     next(err);
//   }
// });

// module.exports = router;



// routes/UserSignUp.js
const express = require('express');
const router = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_uutru');

// POST /UserSignUp
router.post('/', async (req, res, next) => {
  try {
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

    // Validate required fields
    if (!fullname || !mobile || !password) {
      return res.status(400).json({ 
        success: false,
        message: 'Full name, mobile and password are required' 
      });
    }

    // Use mobile as username if not provided
    const finalUsername = username || mobile;

    await poolConnect;

    // 1. First check for duplicate user (by mobile or username)
    const checkRequest = pool.request()
      .input('mobile', sql.NVarChar(20), mobile)
      .input('username', sql.NVarChar(50), finalUsername);

    const checkQuery = `
      SELECT COUNT(*) AS userCount 
      FROM tbl_users 
      WHERE mobile = @mobile OR username = @username
    `;

    const duplicateCheck = await checkRequest.query(checkQuery);
    const userExists = duplicateCheck.recordset[0].userCount > 0;

    if (userExists) {
      return res.status(409).json({
        success: false,
        message: 'User already exists with this mobile or username'
      });
    }

    // 2. If no duplicate, proceed with user creation
    const createRequest = pool.request()
      .input('fullname', sql.NVarChar(255), fullname)
      .input('dob', sql.Date, dob ? new Date(dob) : null)
      .input('profile', sql.NVarChar(500), profile)
      .input('address', sql.NVarChar(500), address)
      .input('mobile', sql.NVarChar(20), mobile)
      .input('usertype', sql.NVarChar(50), usertype)
      .input('username', sql.NVarChar(50), finalUsername)
      .input('password', sql.NVarChar(255), password)
      .input('createdby', sql.NVarChar(50), createdby)
      .output('sts', sql.Int)
      .output('msg', sql.NVarChar(500));

    const result = await createRequest.execute('sp_insertuser');

    // Handle stored procedure response
    if (result.output.sts !== 1) {
      return res.status(400).json({
        success: false,
        message: result.output.msg || 'User creation failed',
        error: result.output.msg
      });
    }

    // Success response
    res.json({
      success: true,
      message: result.output.msg || 'User created successfully',
      data: {
        username: finalUsername,
        mobile,
        usertype
      }
    });

  } catch (err) {
    console.error('UserSignUp Error:', err);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
});

module.exports = router;