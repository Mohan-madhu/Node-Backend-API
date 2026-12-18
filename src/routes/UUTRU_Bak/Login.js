// routes/Login.js
const express = require('express');
const router  = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_uutru');

const stripPasswordFields = (record) => Object.fromEntries(
  Object.entries(record || {}).filter(([key]) => !/^(password|passwordhash|password_hash)$/i.test(key))
);

// POST /Login
router.post('/', async (req, res, next) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      // Missing credentials → 405 Method Not Allowed
      return res.status(405).json({ message: 'Username and password are required' });
    }

    // ensure pool is connected
    await poolConnect;

    // build request: two inputs + two outputs
    const request = pool.request()
      .input('username', sql.NVarChar(sql.MAX), username)
      .input('password', sql.NVarChar(sql.MAX), password)
      .output('sts', sql.Int)
      .output('msg', sql.NVarChar(sql.MAX));

    // execute your login SP
    const result = await request.execute('sp_login');

    // result.recordset is like your DataTable dt
    const finalResponse = {
      Status:   result.output.sts.toString(),      // keep as string for parity
      Message:  result.output.msg,
      Response: (result.recordset || []).map(stripPasswordFields),
      ResponseCode: '200',
      RequestReceived: { username }
    };

    res.json(finalResponse);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
