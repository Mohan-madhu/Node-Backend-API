// Enterprise Signup controller
// routes/API/ConstructionDelivery/EnterpriseSignUp.js
const express = require('express');
const router = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_buildmate'); 
// ^ change to your actual DB config file

/**
 * =========================
 * ENTERPRISE SIGNUP (SP)
 * =========================
 * SP: sp_InsertEnterprise
 * Output: @sts, @msg
 */

router.post('/', async (req, res, next) => {
  try {
    const data = req.body ?? {};

    // ASP.NET: if username/password missing => MethodNotAllowedMessage
    // Node: we’ll return 405 with a clear message (closest equivalent)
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

    // IMPORTANT:
    // If your DB columns are varchar(max), VarChar(sql.MAX) is safe.
    // If any are numeric (latitude/longitude), adjust to sql.Float
    const request = pool.request()
      .input('businessname', sql.VarChar(sql.MAX), data.businessname ?? null)
      .input('contactperson', sql.VarChar(sql.MAX), data.contactperson ?? null)
      .input('email', sql.VarChar(sql.MAX), data.email ?? null)
      .input('phone', sql.VarChar(sql.MAX), data.phone ?? null)
      .input('businesstype', sql.VarChar(sql.MAX), data.businesstype ?? null)
      .input('registration_number', sql.VarChar(sql.MAX), data.registration_number ?? null)
      .input('taxid', sql.VarChar(sql.MAX), data.taxid ?? null)
      .input('address', sql.VarChar(sql.MAX), data.address ?? null)
      .input('city', sql.VarChar(sql.MAX), data.city ?? null)
      .input('state', sql.VarChar(sql.MAX), data.state ?? null)
      .input('country', sql.VarChar(sql.MAX), data.country ?? null)
      .input('postalcode', sql.VarChar(sql.MAX), data.postalcode ?? null)
      .input('latitude', sql.VarChar(sql.MAX), data.latitude ?? null)
      .input('longitude', sql.VarChar(sql.MAX), data.longitude ?? null)
      .input('businesslogourl', sql.VarChar(sql.MAX), data.businesslogourl ?? null)
      .input('websiteurl', sql.VarChar(sql.MAX), data.websiteurl ?? null)
      .input('username', sql.VarChar(sql.MAX), data.username)
      .input('password', sql.VarChar(sql.MAX), data.password)
      .input('createdby', sql.VarChar(sql.MAX), data.createdby ?? null)
      // output params
      .output('sts', sql.Int)
      .output('msg', sql.VarChar(sql.MAX));

    // Execute SP
    const result = await request.execute('sp_InsertEnterprise');

    const sts = result.output?.sts?.toString?.() ?? '';
    const msg = result.output?.msg?.toString?.() ?? '';

    // In mssql library:
    // result.recordset (single) or result.recordsets (multiple)
    const responseData =
      result.recordset ??
      (Array.isArray(result.recordsets) && result.recordsets.length ? result.recordsets : []);

    const finalResponse = {
      Status: sts,
      Message: msg,
      Response: responseData,
      ResponseCode: '200',
      RequestReceived: data,
    };

    return res.json(finalResponse);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
