// Material Types controller
// routes/API/ConstructionDelivery/MaterialTypes.js
const express = require('express');
const router = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_buildmate');
// ^ change to your actual DB config for DB_Construction

/**
 * =========================
 * CRUD
 * =========================
 */

// GET all material types (optional pagination)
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
        FROM fn_material_types()
        ORDER BY
          ISNULL(TRY_CONVERT(int, sort_order), 999999) ASC,
          rcm DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;
      `);

    res.json({ Response: result.recordset, page, limit });
  } catch (err) {
    next(err);
  }
});

// GET by transid (ASP.NET uses tbl_material_types here)
router.get('/:id', async (req, res, next) => {
  try {
    await poolConnect;

    const result = await pool.request()
      .input('transid', sql.VarChar(sql.MAX), req.params.id)
      .query(`
        SELECT *
        FROM tbl_material_types
        WHERE transid = @transid;
      `);

    res.json({ Response: result.recordset });
  } catch (err) {
    next(err);
  }
});

// CREATE material type
router.post('/', async (req, res, next) => {
  try {
    const {
      material_typename,
      material_imageurl,
      description,
      sort_order,
      command,
      createdby,
    } = req.body;

    if (!material_typename) return res.status(400).json({ message: 'material_typename is required' });
    if (!createdby) return res.status(400).json({ message: 'createdby is required' });

    await poolConnect;

    // Note: ASP.NET doesn't insert transid; assume DB default handles it.
    const result = await pool.request()
      .input('material_typename', sql.VarChar(sql.MAX), material_typename)
      .input('material_imageurl', sql.VarChar(sql.MAX), material_imageurl ?? null)
      .input('description', sql.VarChar(sql.MAX), description ?? null)
      .input('sort_order', sql.VarChar(sql.MAX), sort_order ?? null)
      .input('command', sql.VarChar(sql.MAX), command ?? null)
      .input('createdby', sql.VarChar(sql.MAX), createdby)
      .query(`
        INSERT INTO tbl_material_types
          (material_typename, material_imageurl, description, sort_order, command, createdby)
        OUTPUT INSERTED.*
        VALUES
          (@material_typename, @material_imageurl, @description, @sort_order, @command, @createdby);
      `);

    res.status(201).json({ Response: result.recordset[0] });
  } catch (err) {
    next(err);
  }
});

// UPDATE material type (by transid in body)
router.put('/', async (req, res, next) => {
  try {
    const { transid } = req.body;
    if (!transid) return res.status(400).json({ message: 'transid required' });

    const allowed = [
      'material_typename',
      'material_imageurl',
      'description',
      'isactive',
      'sort_order',
      'command',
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

    // always set lastupdatedat = getdate()
    updates.push(`lastupdatedat = GETDATE()`);

    if (updates.length === 1) {
      return res.status(400).json({ message: 'No fields provided to update' });
    }

    await poolConnect;

    const result = await request.query(`
      UPDATE tbl_material_types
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

// DELETE material type (hard delete by transid in body)
router.delete('/', async (req, res, next) => {
  try {
    const { transid } = req.body;
    if (!transid) return res.status(400).json({ message: 'transid required' });

    await poolConnect;

    const result = await pool.request()
      .input('transid', sql.VarChar(sql.MAX), transid)
      .query(`
        DELETE FROM tbl_material_types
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
