// User controller
// routes/API/ConstructionDelivery/User.js
const express = require('express');
const router = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_buildmate');
// ^ change to your actual DB config for DB_Construction

/**
 * =========================
 * CRUD
 * =========================
 */

// GET all users (optional pagination)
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
        FROM tbl_user_details
        ORDER BY rcm DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;
      `);

    res.json({ Response: result.recordset, page, limit });
  } catch (err) {
    next(err);
  }
});

// GET by transid
router.get('/:id', async (req, res, next) => {
  try {
    await poolConnect;

    const result = await pool.request()
      .input('transid', sql.VarChar(sql.MAX), req.params.id)
      .query(`
        SELECT *
        FROM tbl_user_details
        WHERE transid = @transid;
      `);

    res.json({ Response: result.recordset });
  } catch (err) {
    next(err);
  }
});

// CREATE user
router.post('/', async (req, res, next) => {
  try {
    const {
      fullname,
      email,
      phone,
      dateofbirth,
      gender,
      address,
      city,
      state,
      country,
      postalcode,
      latitude,
      longtitude,
      profileimageurl,
      createdby,
    } = req.body;

    if (!fullname) return res.status(400).json({ message: 'fullname is required' });
    if (!phone) return res.status(400).json({ message: 'phone is required' });
    if (!createdby) return res.status(400).json({ message: 'createdby is required' });

    await poolConnect;

    // Note: ASP.NET doesn't insert transid; assume DB default handles it (NEWID()).
    // If your table doesn't have default NEWID(), tell me — I’ll change to explicit NEWID().
    const result = await pool.request()
      .input('fullname', sql.VarChar(sql.MAX), fullname)
      .input('email', sql.VarChar(sql.MAX), email ?? null)
      .input('phone', sql.VarChar(sql.MAX), phone)
      .input('dateofbirth', sql.VarChar(sql.MAX), dateofbirth ?? null)
      .input('gender', sql.VarChar(sql.MAX), gender ?? null)
      .input('address', sql.VarChar(sql.MAX), address ?? null)
      .input('city', sql.VarChar(sql.MAX), city ?? null)
      .input('state', sql.VarChar(sql.MAX), state ?? null)
      .input('country', sql.VarChar(sql.MAX), country ?? null)
      .input('postalcode', sql.VarChar(sql.MAX), postalcode ?? null)
      .input('latitude', sql.VarChar(sql.MAX), latitude ?? null)
      .input('longtitude', sql.VarChar(sql.MAX), longtitude ?? null)
      .input('profileimageurl', sql.VarChar(sql.MAX), profileimageurl ?? null)
      .input('createdby', sql.VarChar(sql.MAX), createdby)
      .query(`
        INSERT INTO tbl_user_details
          (fullname, email, phone, dateofbirth, gender, address, city, state, country, postalcode,
           latitude, longtitude, profileimageurl, createdby)
        OUTPUT INSERTED.*
        VALUES
          (@fullname, @email, @phone, @dateofbirth, @gender, @address, @city, @state, @country, @postalcode,
           @latitude, @longtitude, @profileimageurl, @createdby);
      `);

    res.status(201).json({ Response: result.recordset[0] });
  } catch (err) {
    next(err);
  }
});

// UPDATE user (by transid in body)
router.put('/', async (req, res, next) => {
  try {
    const { transid } = req.body;
    if (!transid) return res.status(400).json({ message: 'transid required' });

    const allowed = [
      'fullname',
      'email',
      'phone',
      'dateofbirth',
      'gender',
      'address',
      'city',
      'state',
      'country',
      'postalcode',
      'latitude',
      'longtitude',
      'profileimageurl',
      'lastupdatedby',
    ];

    const updates = [];
    const request = pool.request().input('transid', sql.VarChar(sql.MAX), transid);

    for (const f of allowed) {
      if (req.body[f] != null) {
        updates.push(`${f} = @${f}`);
        request.input(f, sql.VarChar(sql.MAX), req.body[f]);
      }
    }

    // always set lastupdatedat
    updates.push(`lastupdatedat = GETDATE()`);

    if (updates.length === 1) {
      return res.status(400).json({ message: 'No fields provided to update' });
    }

    await poolConnect;

    const result = await request.query(`
      UPDATE tbl_user_details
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

// DELETE user (hard delete by transid in body)
router.delete('/', async (req, res, next) => {
  try {
    const { transid } = req.body;
    if (!transid) return res.status(400).json({ message: 'transid required' });

    await poolConnect;

    const result = await pool.request()
      .input('transid', sql.VarChar(sql.MAX), transid)
      .query(`
        DELETE FROM tbl_user_details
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
