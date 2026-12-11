// Login controller
// routes/API/ConstructionDelivery/Login.js
const express = require('express');
const router = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_buildmate'); 
// ^ change to your actual DB config file for DB_Construction

/**
 * =========================
 * LOGIN
 * =========================
 * SP: sp_login
 * Inputs: @username, @password, @accounttype
 * Outputs: @sts, @msg
 */
router.post('/', async (req, res, next) => {
  let out = '';

  try {
    const data = req.body ?? {};

    if (!data.username || !data.password || !data.accounttype) {
      return res.status(405).json({
        Status: '0',
        Message: 'Method Not Allowed / Required fields missing (username, password, accounttype)',
        Response: null,
        ResponseCode: '405',
        RequestReceived: data,
      });
    }

    await poolConnect;

    const request = pool.request()
      .input('username', sql.VarChar(sql.MAX), String(data.username))
      .input('password', sql.VarChar(sql.MAX), String(data.password))
      .input('accounttype', sql.VarChar(sql.MAX), String(data.accounttype))
      .output('sts', sql.Int)
      .output('msg', sql.VarChar(sql.MAX));

    const result = await request.execute('sp_login');

    const sts = result.output?.sts?.toString?.() ?? '';
    const msg = result.output?.msg?.toString?.() ?? '';

    // SP data
    const spResponse = result.recordset ?? null;

    out = {
      Status: sts,
      Message: msg,
      Response: spResponse,
      ResponseCode: '200',
      RequestReceived: data,
    };

    return res.json(out);
  } catch (err) {
    // keep similar style to ASP.NET ErrorJson
    out = {
      Status: '0',
      Message: err.message,
      Response: null,
      ResponseCode: '500',
    };
    return res.status(500).json(out);
  }
});

module.exports = router;
