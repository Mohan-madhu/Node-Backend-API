// Admin controller
// routes/API/ConstructionDelivery/Admin.js
const express = require('express');
const router = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_buildmate'); 
// ^ change this path to your actual DB config file

/**
 * =========================
 * CRUD
 * =========================
 */

// GET all admins (optional pagination)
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
        FROM tbl_admin_details
        ORDER BY TRY_CONVERT(datetime, lastupdatedat) DESC, TRY_CONVERT(datetime, createdat) DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;
      `);

    res.json({ Response: result.recordset, page, limit });
  } catch (err) {
    next(err);
  }
});

// GET admin by transid
router.get('/:id', async (req, res, next) => {
  try {
    await poolConnect;

    const result = await pool.request()
      .input('transid', sql.VarChar(sql.MAX), req.params.id)
      .query(`
        SELECT *
        FROM tbl_admin_details
        WHERE transid = @transid;
      `);

    res.json({ Response: result.recordset });
  } catch (err) {
    next(err);
  }
});

// CREATE admin
router.post('/', async (req, res, next) => {
  try {
    const { fullname, email, phone, role, createdby } = req.body;

    // (ASP.NET version didn't validate, but adding minimal guard helps)
    if (!fullname) return res.status(400).json({ message: 'fullname is required' });
    if (!email) return res.status(400).json({ message: 'email is required' });
    if (!phone) return res.status(400).json({ message: 'phone is required' });
    if (!role) return res.status(400).json({ message: 'role is required' });
    if (!createdby) return res.status(400).json({ message: 'createdby is required' });

    await poolConnect;

    const result = await pool.request()
      .input('fullname', sql.VarChar(sql.MAX), fullname)
      .input('email', sql.VarChar(sql.MAX), email)
      .input('phone', sql.VarChar(sql.MAX), phone)
      .input('role', sql.VarChar(sql.MAX), role)
      .input('createdby', sql.VarChar(sql.MAX), createdby)
      .query(`
        INSERT INTO tbl_admin_details (fullname, email, phone, role, createdby)
        OUTPUT INSERTED.*
        VALUES (@fullname, @email, @phone, @role, @createdby);
      `);

    res.status(201).json({ Response: result.recordset[0] });
  } catch (err) {
    next(err);
  }
});

// UPDATE admin (by transid in body)
router.put('/', async (req, res, next) => {
  try {
    const { transid } = req.body;
    if (!transid) return res.status(400).json({ message: 'transid required' });

    const allowed = ['fullname', 'email', 'phone', 'role', 'lastupdatedby'];
    const updates = [];
    const request = pool.request().input('transid', sql.VarChar(sql.MAX), transid);

    for (const f of allowed) {
      if (req.body[f] != null) {
        updates.push(`${f} = @${f}`);
        request.input(f, sql.VarChar(sql.MAX), req.body[f]);
      }
    }

    // always set lastupdatedat like your ASP.NET code
    updates.push(`lastupdatedat = GETDATE()`);

    if (updates.length === 1) {
      // means only lastupdatedat was added (no user fields)
      return res.status(400).json({ message: 'No fields provided to update' });
    }

    await poolConnect;

    const result = await request.query(`
      UPDATE tbl_admin_details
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

// DELETE admin (hard delete by transid in body)
router.delete('/', async (req, res, next) => {
  try {
    const { transid } = req.body;
    if (!transid) return res.status(400).json({ message: 'transid required' });

    await poolConnect;

    const result = await pool.request()
      .input('transid', sql.VarChar(sql.MAX), transid)
      .query(`
        DELETE FROM tbl_admin_details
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
