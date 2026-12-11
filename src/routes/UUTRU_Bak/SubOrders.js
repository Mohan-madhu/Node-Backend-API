// routes/SubOrders.js
const express = require('express');
const router  = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_uutru');

// GET all sub-orders
router.get('/', async (req, res, next) => {
  try {
    await poolConnect;
    const result = await pool.request()
      .query('SELECT * FROM tbl_suborders;');
   res.json({Response:result.recordset});
  } catch (err) {
    next(err);
  }
});

// GET sub-orders for one orderId
router.get('/:orderId', async (req, res, next) => {
  try {
    await poolConnect;
    const result = await pool.request()
      .input('orderid', sql.VarChar, req.params.orderId)
      .query('SELECT * FROM tbl_suborders WHERE orderid = @orderid;');
res.json({Response:result.recordset});
  } catch (err) {
    next(err);
  }
});

// POST – insert one or many sub-orders
router.post('/', async (req, res, next) => {
  try {
    const body = req.body;
    // normalize to array
    const items = Array.isArray(body) ? body : [body];

    await poolConnect;
    let inserted = 0;

    for (const data of items) {
      const cols   = [];
      const params = [];
      const request = pool.request();

      // build dynamic column list
      if (data.orderid      != null) { cols.push('orderid');      params.push('@orderid');      request.input('orderid',      sql.VarChar, data.orderid); }
      if (data.productname  != null) { cols.push('productname');  params.push('@productname');  request.input('productname',  sql.NVarChar, data.productname); }
      if (data.productid    != null) { cols.push('productid');    params.push('@productid');    request.input('productid',    sql.VarChar, data.productid); }
      if (data.rate         != null) { cols.push('rate');         params.push('@rate');         request.input('rate',         sql.Decimal(18,2), data.rate); }
      if (data.quantity     != null) { cols.push('quantity');     params.push('@quantity');     request.input('quantity',     sql.Int, data.quantity); }
      if (data.totalprice   != null) { cols.push('totalprice');   params.push('@totalprice');   request.input('totalprice',   sql.Decimal(18,2), data.totalprice); }
      if (data.rcu          != null) { cols.push('rcu');          params.push('@rcu');          request.input('rcu',          sql.VarChar, data.rcu); }

      if (cols.length === 0) {
        // nothing to insert for this item
        continue;
      }

      const colStr = cols.join(', ');
      const valStr = params.join(', ');

      await request.query(`
        INSERT INTO tbl_suborders (${colStr})
        VALUES (${valStr});
      `);
      inserted++;
    }

    res.json({ message: `Inserted ${inserted} sub-order(s).` });
  } catch (err) {
    next(err);
  }
});

// PUT – update one or many sub-orders
router.put('/', async (req, res, next) => {
  try {
    const body = req.body;
    const items = Array.isArray(body) ? body : [body];

    await poolConnect;
    let updated = 0;

    for (const data of items) {
      const updates = [];
      const request = pool.request();

      request.input('transid', sql.VarChar, data.transid);

      if (data.orderid      != null) { updates.push('orderid = @orderid');       request.input('orderid',      sql.VarChar, data.orderid); }
      if (data.productname  != null) { updates.push('productname = @productname'); request.input('productname',  sql.NVarChar, data.productname); }
      if (data.productid    != null) { updates.push('productid = @productid');   request.input('productid',    sql.VarChar, data.productid); }
      if (data.rate         != null) { updates.push('rate = @rate');             request.input('rate',         sql.Decimal(18,2), data.rate); }
      if (data.quantity     != null) { updates.push('quantity = @quantity');     request.input('quantity',     sql.Int, data.quantity); }
      if (data.totalprice   != null) { updates.push('totalprice = @totalprice'); request.input('totalprice',   sql.Decimal(18,2), data.totalprice); }
      if (data.luu          != null) { updates.push('luu = @luu');               request.input('luu',          sql.VarChar, data.luu); }

      // always bump last‐modified
      updates.push('lum = DATEADD(MINUTE, 330, GETUTCDATE())');

      if (updates.length > 1) {
        const setClause = updates.join(', ');
        const result    = await request.query(`
          UPDATE tbl_suborders
          SET ${setClause}
          WHERE transid = @transid;
          SELECT @@ROWCOUNT AS affected;
        `);
        if (result.recordset[0].affected > 0) {
          updated++;
        }
      }
    }

    res.json({ message: `Updated ${updated} sub-order(s).` });
  } catch (err) {
    next(err);
  }
});

// DELETE – remove one sub-order by transid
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
        DELETE FROM tbl_suborders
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
