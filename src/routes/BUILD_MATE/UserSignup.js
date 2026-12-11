// User Signup controller
// routes/API/ConstructionDelivery/UserSignUp.js
const express = require('express');
const router = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_buildmate');
// ^ DB_Construction

/**
 * =========================
 * USER SIGNUP (SP)
 * =========================
 * SP: sp_insertuser
 * Outputs: @sts, @msg
 */
router.post('/', async (req, res, next) => {
  let out = '';

  try {
    const data = req.body ?? {};

    if (!data.username || !data.password) {
      return res.status(405).json({
        Status: '0',
        Message: 'Method Not Allowed / Required fields missing (username, password)',
        Response: null,
        ResponseCode: '405',
        RequestReceived: data,
      });
    }

    await poolConnect;

    const request = pool.request()
      .input('fullname', sql.VarChar(sql.MAX), data.fullname ?? null)
      .input('email', sql.VarChar(sql.MAX), data.email ?? null)
      .input('phone', sql.VarChar(sql.MAX), data.phone ?? null)
      .input('dateofbirth', sql.VarChar(sql.MAX), data.dateofbirth ?? null)
      .input('gender', sql.VarChar(sql.MAX), data.gender ?? null)
      .input('address', sql.VarChar(sql.MAX), data.address ?? null)
      .input('city', sql.VarChar(sql.MAX), data.city ?? null)
      .input('state', sql.VarChar(sql.MAX), data.state ?? null)
      .input('country', sql.VarChar(sql.MAX), data.country ?? null)
      .input('postalcode', sql.VarChar(sql.MAX), data.postalcode ?? null)
      .input('latitude', sql.VarChar(sql.MAX), data.latitude ?? null)
      .input('longitude', sql.VarChar(sql.MAX), data.longitude ?? null)
      .input('profileimageurl', sql.VarChar(sql.MAX), data.profileimageurl ?? null)
      .input('username', sql.VarChar(sql.MAX), data.username)
      .input('password', sql.VarChar(sql.MAX), data.password)
      .input('createdby', sql.VarChar(sql.MAX), data.createdby ?? null)
      .output('sts', sql.Int)
      .output('msg', sql.VarChar(sql.MAX));

    const result = await request.execute('sp_insertuser');

    const sts = result.output?.sts?.toString?.() ?? '';
    const msg = result.output?.msg?.toString?.() ?? '';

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
