// routes/Client.js
const express = require('express');
const router  = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_uutru');

// GET all clients
router.get('/', async (req, res, next) => {
  try {
    await poolConnect;
    const result = await pool.request()
      .query('SELECT * FROM tbl_clients;');
    res.json({Response:result.recordset});
  } catch (err) {
    next(err);
  }
});

// GET client by transid
router.get('/:id', async (req, res, next) => {
  try {
    await poolConnect;
    const result = await pool.request()
      .input('transid', sql.VarChar, req.params.id)
      .query('SELECT * FROM tbl_clients WHERE transid = @transid;');
    if (result.recordset.length === 0) {
      return res.status(404).json({ message: 'Not found' });
    }
    res.json({Response:result.recordset});
  } catch (err) {
    next(err);
  }
});

// CREATE client
router.post('/', async (req, res, next) => {
  try {
    const data   = req.body;
    const fields = [
      'transid','name','dob','profile','address',
      'mobile','email','depositcans','depositamount',
      'referredby','amountpaid','totalamount',
      'damagedcans','damagedamount',
      'missingcans','missingamount',
      'cans','status','rcu'
    ];

    const cols   = [];
    const vals   = [];
    const request = pool.request();

    fields.forEach(f => {
      if (data[f] != null) {
        cols.push(f);
        vals.push(`@${f}`);
        request.input(f, sql.NVarChar, data[f]);
      }
    });

    if (cols.length === 0) {
      return res.status(400).json({ message: 'No data provided' });
    }

    const columnStr = cols.join(', ');
    const valueStr  = vals.join(', ');

    await poolConnect;
    const result = await request.query(`
      INSERT INTO tbl_clients (${columnStr})
      OUTPUT INSERTED.*
      VALUES (${valueStr});
    `);

    res.status(201).json(result.recordset[0]);
  } catch (err) {
    next(err);
  }
});

// UPDATE client by transid
router.put('/', async (req, res, next) => {
  try {
    const data   = req.body;
    const id     = data.transid;
    const fields = [
      'name','dob','profile','address',
      'mobile','email','depositcans','depositamount',
      'referredby','amountpaid','totalamount',
      'damagedcans','damagedamount',
      'missingcans','missingamount',
      'cans','status','luu'
    ];

    const updates = [];
    const request = pool.request();

    request.input('transid', sql.VarChar, id);

    fields.forEach(f => {
      if (data[f] != null) {
        updates.push(`${f} = @${f}`);
        request.input(f, sql.NVarChar, data[f]);
      }
    });

    // always bump the "last‐modified" timestamp
    updates.push('lum = DATEADD(MINUTE, 330, GETUTCDATE())');

    // if only lum was added, no real fields to update
    if (updates.length === 1) {
      return res.status(400).json({ message: 'No fields provided to update' });
    }

    const setClause = updates.join(', ');

    await poolConnect;
    const result = await request.query(`
      UPDATE tbl_clients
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

// DELETE client by transid
router.delete('/', async (req, res, next) => {
  try {
    const id = req.body.transid;
    await poolConnect;
    const result = await pool.request()
      .input('transid', sql.VarChar, id)
      .query(`
        DELETE FROM tbl_clients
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
