// Enterprise controller
// routes/API/ConstructionDelivery/Enterprise.js
const express = require('express');
const router = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_buildmate'); 
// ^ change to your actual DB config file

/**
 * =========================
 * CRUD
 * =========================
 */

// GET all enterprises (optional pagination)
router.get('/', async (req, res, next) => {
  try {
    await poolConnect;

    const page = parseInt(req.query.page ?? '1', 10);
    const limit = parseInt(req.query.limit ?? '200', 10);
    const offset = (page - 1) * limit;

    const result = await pool.request()
      .input('offset', sql.Int, offset)
      .input('limit', sql.Int, limit)
      .query(`
        SELECT *
        FROM fn_enterprises()
        ORDER BY rcm DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;
      `);

    res.json({ Response: result.recordset, page, limit });
  } catch (err) {
    next(err);
  }
});

// GET enterprise by transid
router.get('', async (req, res, next) => {
  try {
    await poolConnect;

    const result = await pool.request()
      .input('transid', sql.VarChar(sql.MAX), req.params.id)
      .query(`
        SELECT *
        FROM fn_enterprises()
        WHERE transid = @transid;
      `);

    res.json({ Response: result.recordset });
  } catch (err) {
    next(err);
  }
});

/**
 * GET nearby enterprises for a user/id
 * ASP.NET route: API/ConstructionDelivery/EnterpriseNearbyUser?id=...
 * Node route (cleaner): /nearby-user/:id
 */
router.get('/nearby-user/:id', async (req, res, next) => {
  try {
    await poolConnect;

    const id = req.params.id;

    // primary: nearest enterprises
    let result = await pool.request()
      .input('id', sql.VarChar(sql.MAX), id)
      .query(`
        SELECT *
        FROM GetNearestEnterprises(@id)
        ORDER BY distance;
      `);

    // fallback: if nothing, return all with distance = 'NIL'
    if (!result.recordset || result.recordset.length === 0) {
      result = await pool.request().query(`
        SELECT *, 'NIL' AS distance
        FROM fn_enterprises();
      `);
    }

    res.json({ Response: result.recordset });
  } catch (err) {
    next(err);
  }
});

// CREATE enterprise (tbl_enterprises_details)
router.post('/', async (req, res, next) => {
  try {
    const {
      businessname,
      contactperson,
      email,
      phone,
      businesstype,
      registration_number,
      taxid,
      gstno,
      address,
      city,
      state,
      country,
      postalcode,
      latitude,
      longtitude,
      businesslogourl,
      websiteurl,
      createdby
    } = req.body;

    if (!businessname) return res.status(400).json({ message: 'businessname is required' });
    if (!createdby) return res.status(400).json({ message: 'createdby is required' });

    await poolConnect;

    const result = await pool.request()
      .input('businessname', sql.VarChar(sql.MAX), businessname)
      .input('contactperson', sql.VarChar(sql.MAX), contactperson ?? null)
      .input('email', sql.VarChar(sql.MAX), email ?? null)
      .input('phone', sql.VarChar(sql.MAX), phone ?? null)
      .input('businesstype', sql.VarChar(sql.MAX), businesstype ?? null)
      .input('registration_number', sql.VarChar(sql.MAX), registration_number ?? null)
      .input('taxid', sql.VarChar(sql.MAX), taxid ?? null)
      .input('gstno', sql.VarChar(sql.MAX), gstno ?? null)
      .input('address', sql.VarChar(sql.MAX), address ?? null)
      .input('city', sql.VarChar(sql.MAX), city ?? null)
      .input('state', sql.VarChar(sql.MAX), state ?? null)
      .input('country', sql.VarChar(sql.MAX), country ?? null)
      .input('postalcode', sql.VarChar(sql.MAX), postalcode ?? null)
      .input('latitude', sql.VarChar(sql.MAX), latitude ?? null)
      .input('longtitude', sql.VarChar(sql.MAX), longtitude ?? null)
      .input('businesslogourl', sql.VarChar(sql.MAX), businesslogourl ?? null)
      .input('websiteurl', sql.VarChar(sql.MAX), websiteurl ?? null)
      .input('createdby', sql.VarChar(sql.MAX), createdby)
      .query(`
        INSERT INTO tbl_enterprises_details
          (businessname, contactperson, email, phone, businesstype, registration_number, taxid, gstno,
           address, city, state, country, postalcode, latitude, longtitude, businesslogourl, websiteurl, createdby)
        OUTPUT INSERTED.*
        VALUES
          (@businessname, @contactperson, @email, @phone, @businesstype, @registration_number, @taxid, @gstno,
           @address, @city, @state, @country, @postalcode, @latitude, @longtitude, @businesslogourl, @websiteurl, @createdby);
      `);

    res.status(201).json({ Response: result.recordset[0] });
  } catch (err) {
    next(err);
  }
});

// UPDATE enterprise (by transid in body)
router.put('/', async (req, res, next) => {
  try {
    const { transid } = req.body;
    if (!transid) return res.status(400).json({ message: 'transid required' });

    const allowed = [
      'businessname',
      'contactperson',
      'email',
      'phone',
      'businesstype',
      'registration_number',
      'taxid',
      'gstno',
      'address',
      'city',
      'state',
      'country',
      'postalcode',
      'latitude',
      'longtitude',
      'businesslogourl',
      'websiteurl',
      'lastupdatedby'
    ];

    const updates = [];
    const request = pool.request().input('transid', sql.VarChar(sql.MAX), transid);

    for (const f of allowed) {
      if (req.body[f] != null) {
        // NOTE: ASP.NET used "lastupdateby" in SQL (typo) but field provided is lastupdatedby.
        // We map input lastupdatedby -> column lastupdateby (to match your existing DB column usage)
        if (f === 'lastupdatedby') {
          updates.push(`lastupdateby = @lastupdatedby`);
          request.input('lastupdatedby', sql.VarChar(sql.MAX), req.body.lastupdatedby);
        } else {
          updates.push(`${f} = @${f}`);
          request.input(f, sql.VarChar(sql.MAX), req.body[f]);
        }
      }
    }

    // always set lastupdatedat like ASP.NET
    updates.push(`lastupdatedat = GETDATE()`);

    if (updates.length === 1) {
      return res.status(400).json({ message: 'No fields provided to update' });
    }

    await poolConnect;

    const result = await request.query(`
      UPDATE tbl_enterprises_details
      SET ${updates.join(', ')}
      WHERE transid = @transid;

      SELECT @@ROWCOUNT AS affected;
    `);

    if (result.recordset[0].affected === 0) {
      return res.status(404).json({ message: 'Not found' });
    }

    res.json({ message: 'Updated successfully' });
  } catch (err) {
    next(err);
  }
});

// DELETE enterprise (hard delete by transid in body)
router.delete('/', async (req, res, next) => {
  try {
    const { transid } = req.body;
    if (!transid) return res.status(400).json({ message: 'transid required' });

    await poolConnect;

    const result = await pool.request()
      .input('transid', sql.VarChar(sql.MAX), transid)
      .query(`
        DELETE FROM tbl_enterprises_details
        WHERE transid = @transid;

        SELECT @@ROWCOUNT AS affected;
      `);

    if (result.recordset[0].affected === 0) {
      return res.status(404).json({ message: 'Not found' });
    }

    res.json({ message: 'Deleted successfully' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
