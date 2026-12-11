// routes/Product.js
const express = require('express');
const router  = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_uutru');

// GET all products
router.get('/', async (req, res, next) => {
  try {
    await poolConnect;
    const result = await pool.request()
      .query('SELECT * FROM tbl_products;');
    res.json({Response:result.recordset});
  } catch (err) {
    next(err);
  }
});

// GET single product by transid
router.get('/:id', async (req, res, next) => {
  try {
    await poolConnect;
    const result = await pool.request()
      .input('transid', sql.VarChar, req.params.id)
      .query('SELECT * FROM tbl_products WHERE transid = @transid;');
    if (result.recordset.length === 0) {
      return res.status(404).json({ message: 'Not found' });
    }
  res.json({Response:result.recordset});
  } catch (err) {
    next(err);
  }
});

// CREATE product
router.post('/', async (req, res, next) => {
  try {
    const data    = req.body;
    const fields  = [];
    const params  = [];
    const request = pool.request();

    // only include provided fields
    ['productname','image','description','quantity','rate','rcu'].forEach(f => {
      if (data[f] != null) {
        fields.push(f);
        params.push(`@${f}`);
        request.input(f, sql.NVarChar, data[f]);
      }
    });

    if (fields.length === 0) {
      return res.status(400).json({ message: 'No data provided' });
    }

    const colStr = fields.join(', ');
    const valStr = params.join(', ');

    await poolConnect;
    const result = await request.query(`
      INSERT INTO tbl_products (${colStr})
      OUTPUT INSERTED.*
      VALUES (${valStr});
    `);

    res.status(201).json(result.recordset[0]);
  } catch (err) {
    next(err);
  }
});

// UPDATE product by transid (in body)
router.put('/', async (req, res, next) => {
  try {
    const data    = req.body;
    const id      = data.transid;
    const fields  = ['productname','image','description','quantity','rate','luu'];
    const updates = [];
    const request = pool.request();

    request.input('transid', sql.VarChar, id);

    fields.forEach(f => {
      if (data[f] != null) {
        updates.push(`${f} = @${f}`);
        request.input(f, sql.NVarChar, data[f]);
      }
    });

    // always bump last‐modified timestamp
    updates.push('lum = DATEADD(MINUTE, 330, GETUTCDATE())');

    if (updates.length === 1) {
      return res.status(400).json({ message: 'No fields provided to update' });
    }

    const setClause = updates.join(', ');

    await poolConnect;
    const result = await request.query(`
      UPDATE tbl_products
      SET ${setClause}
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

// DELETE product by transid (in body)
router.delete('/', async (req, res, next) => {
  try {
    const { transid } = req.body;
    if (!transid) {
      return res.status(400).json({ message: 'transid is required' });
    }

    await poolConnect;
    const result = await pool.request()
      .input('transid', sql.VarChar, transid)
      .query(`
        DELETE FROM tbl_products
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
