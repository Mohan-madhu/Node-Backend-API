// Quantity Types controller
// routes/API/ConstructionDelivery/QuantityTypes.js
const express = require('express');
const router = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_buildmate');
// ^ change to your actual DB config for DB_Construction

/**
 * =========================
 * CRUD
 * =========================
 */

// GET all quantity types (optional pagination)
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
        FROM tbl_quantity_types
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
        FROM tbl_quantity_types
        WHERE transid = @transid;
      `);

    res.json({ Response: result.recordset });
  } catch (err) {
    next(err);
  }
});

// CREATE quantity type
router.post('/', async (req, res, next) => {
  try {
    const { QuantityTypeName, QuantityTypeSymbol, CreatedBy } = req.body;

    if (!QuantityTypeName) return res.status(400).json({ message: 'QuantityTypeName is required' });
    if (!CreatedBy) return res.status(400).json({ message: 'CreatedBy is required' });

    await poolConnect;

    const result = await pool.request()
      .input('QuantityTypeName', sql.VarChar(sql.MAX), QuantityTypeName)
      .input('QuantityTypeSymbol', sql.VarChar(sql.MAX), QuantityTypeSymbol ?? null)
      .input('CreatedBy', sql.VarChar(sql.MAX), CreatedBy)
      .query(`
        INSERT INTO tbl_quantity_types
          (transid, QuantityTypeName, QuantityTypeSymbol, CreatedBy)
        OUTPUT INSERTED.*
        VALUES
          (CONVERT(varchar(36), NEWID()), @QuantityTypeName, @QuantityTypeSymbol, @CreatedBy);
      `);

    res.status(201).json({ Response: result.recordset[0] });
  } catch (err) {
    next(err);
  }
});

// UPDATE quantity type (by transid in body)
router.put('/', async (req, res, next) => {
  try {
    const { transid } = req.body;
    if (!transid) return res.status(400).json({ message: 'transid required' });

    const allowed = ['QuantityTypeName', 'QuantityTypeSymbol', 'IsActive', 'UpdatedBy'];
    const updates = [];
    const request = pool.request().input('transid', sql.VarChar(sql.MAX), transid);

    for (const f of allowed) {
      if (req.body[f] != null) {
        updates.push(`${f} = @${f}`);
        request.input(f, sql.VarChar(sql.MAX), req.body[f]);
      }
    }

    // always set updatedat = getdate()
    updates.push(`updatedat = GETDATE()`);

    if (updates.length === 1) {
      return res.status(400).json({ message: 'No fields provided to update' });
    }

    await poolConnect;

    const result = await request.query(`
      UPDATE tbl_quantity_types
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

// DELETE quantity type (hard delete by transid in body)
router.delete('/', async (req, res, next) => {
  try {
    const { transid } = req.body;
    if (!transid) return res.status(400).json({ message: 'transid required' });

    await poolConnect;

    const result = await pool.request()
      .input('transid', sql.VarChar(sql.MAX), transid)
      .query(`
        DELETE FROM tbl_quantity_types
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
