const {verifyPassword} = require('./auth/password');
const {randomBytes} = require('node:crypto');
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
    if (typeof username !== 'string' || !username || typeof password !== 'string' || !password) {
      return res.status(400).json({
        message: 'Missing required fields. Please provide username and password.',
      });
    }

    await poolConnect;
    const credentials = await pool.request()
      .input('identifier', sql.NVarChar, username)
      .query('SELECT TOP (2) [password] FROM dbo.tbl_login WHERE username=@identifier OR mobile=@identifier');
    const stored = credentials.recordset.length === 1 ? credentials.recordset[0].password : null;
    const verified = await verifyPassword(password, stored);
    // Retain the existing procedure's account locks, login counters and profile result.
    // Failed attempts receive an independent invalid value and can never issue a token.
    const request = pool.request();

    // input parameters
    request.input('username', sql.NVarChar, username);
    request.input('password', sql.NVarChar, verified ? stored : randomBytes(32).toString('hex'));

    // output parameters
    request.output('sts', sql.Int);
    request.output('msg', sql.NVarChar(500));

    // execute stored procedure
    const result = await request.execute('sp_login');

    if (!verified) return res.json({Status:0, Message:'Invalid login credentials.', Response:[], ResponseCode:'200'});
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
