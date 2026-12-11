// Log controller
// routes/API/ConstructionDelivery/LoginDummy.js
const express = require('express');
const router = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_diary_products'); 
// ^ matches DB_DiaryProducts in ASP.NET

/**
 * Helper: artificial delay (matches APIUtils.Delay())
 */
function delay(ms = 800) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * =========================
 * LOGIN (DUMMY)
 * =========================
 * SP: sp_login
 * Inputs: @phoneno, @password
 * Outputs: @sts, @msg
 */
router.post('/', async (req, res, next) => {
  await delay(); // simulate APIUtils.Delay()

  let response = '';

  try {
    const data = req.body ?? {};

    if (!data.PhoneNumber || !data.Password) {
      return res.status(405).json({
        Status: '0',
        Message: 'Method Not Allowed / Required fields missing',
        Response: null,
        ResponseCode: '405',
        RequestReceived: data,
      });
    }

    await poolConnect;

    const request = pool.request()
      .input('phoneno', sql.VarChar(sql.MAX), data.PhoneNumber)
      .input('password', sql.VarChar(sql.MAX), data.Password)
      .output('sts', sql.Int)
      .output('msg', sql.VarChar(sql.MAX));

    const result = await request.execute('sp_login');

    const sts = result.output?.sts?.toString?.() ?? '';
    const msg = result.output?.msg?.toString?.() ?? '';

    // SP resultset (if any)
    let spResponse = result.recordset ?? null;

    const finalResponse = {
      Status: sts,
      Message: msg,
      Response: spResponse,
      ResponseCode: '200',
      RequestReceived: data,
    };

    response = finalResponse;
  } catch (err) {
    response = {
      Status: '0',
      Message: err.message,
      Response: null,
      ResponseCode: '500',
    };
  }

  res.json(response);
});

module.exports = router;
