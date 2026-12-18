// routes/API/DEARBASKET/Login.js
const express = require('express');
const router = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_dearbasket');
const { issueAccessToken } = require('./auth/jwt');

const stripPasswordFields = (record) => Object.fromEntries(
  Object.entries(record || {}).filter(([key]) => !/^(password|passwordhash|password_hash)$/i.test(key))
);

// POST /API/DEARBASKET/Login
router.post('/', async (req, res, next) => {
  try {
    const { username, password } = req.body;

    // require both inputs
    if (!username || !password) {
      return res.status(400).json({
        message: 'Missing required fields. Please provide username and password.',
      });
    }

    await poolConnect;
    const request = pool.request();

    // input parameters
    request.input('username', sql.NVarChar, username);
    request.input('password', sql.NVarChar, password);

    // output parameters
    request.output('sts', sql.Int);
    request.output('msg', sql.NVarChar(500));

    // execute stored procedure
    const result = await request.execute('sp_login');

    // grab result‐set and outputs
    const responseTable = result.recordset || [];
    const safeResponse = responseTable.map(stripPasswordFields);
    const sts = result.output.sts;
    const msg = result.output.msg;

    const accessToken =
      String(msg || '').toLowerCase() === 'login successful' && safeResponse[0]
        ? issueAccessToken(safeResponse[0])
        : null;

    // envelope
    res.json({
      Status:          sts,
      Message:         msg,
      Response:        safeResponse,
      ResponseCode:    '200',
      RequestReceived: { username },
      ...(accessToken ? { accessToken, tokenType: 'Bearer' } : {}),
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
