// routes/Payment.js
const express = require('express');
const router  = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_uutru');

// GET /Payment — all payments
router.get('/', async (req, res, next) => {
  try {
    await poolConnect;
    const result = await pool.request()
      .query('SELECT * FROM tbl_payments;');
   res.json({Response:result.recordset});
  } catch (err) {
    next(err);
  }
});

// GET /Payment/:id — by transid
router.get('/:id', async (req, res, next) => {
  try {
    await poolConnect;
    const result = await pool.request()
      .input('transid', sql.VarChar, req.params.id)
      .query('SELECT * FROM tbl_payments WHERE transid = @transid;');
    if (result.recordset.length === 0) {
      return res.status(404).json({ message: 'Not found' });
    }
   res.json({Response:result.recordset});
  } catch (err) {
    next(err);
  }
});

// POST /Payment — insert + cascade updates
router.post('/', async (req, res, next) => {
  try {
    const {
      orderid,
      clientid,
      oldamount,
      amountpaid,
      newamount,
      totalamount,
      rcu
    } = req.body;

    // require all inputs
    if (!orderid || !clientid || oldamount == null ||
        amountpaid == null || newamount == null || !rcu)
    {
      return res.status(400).json({
        message: 'orderid, clientid, oldamount, amountpaid, newamount and rcu are all required'
      });
    }

    await poolConnect;
    // 1) insert into tbl_payments
    await pool.request()
      .input('orderid',    sql.VarChar, orderid)
      .input('clientid',   sql.VarChar, clientid)
      .input('totalamount',sql.NVarChar, totalamount)
      .input('oldamount',  sql.NVarChar, oldamount)
      .input('amountpaid', sql.NVarChar, amountpaid)
      .input('newamount',  sql.NVarChar, newamount)
      .input('rcu',        sql.VarChar, rcu)
      .query(`
        INSERT INTO tbl_payments
          (orderid, clientid, totalamount, oldamount, amountpaid, newamount, rcu)
        VALUES
          (@orderid, @clientid, @totalamount, @oldamount, @amountpaid, @newamount, @rcu);
      `);

    // 2) bump client's amountpaid
    await pool.request()
      .input('clientid',   sql.VarChar, clientid)
      .input('amountpaid', sql.NVarChar, amountpaid)
      .query(`
        UPDATE tbl_clients
           SET amountpaid = ISNULL(amountpaid, 0) + @amountpaid
         WHERE transid = @clientid;
      `);

    // 3) bump order's amountreceived
    await pool.request()
      .input('orderid',        sql.VarChar, orderid)
      .input('amountreceived', sql.NVarChar, amountpaid)
      .query(`
        UPDATE tbl_orders
           SET amountreceived = ISNULL(amountreceived, 0) + @amountreceived
         WHERE transid = @orderid;
      `);

    res.status(201).json({ message: 'Payment recorded and related totals updated' });
  } catch (err) {
    next(err);
  }
});

// PUT /Payment — update payment fields
router.put('/', async (req, res, next) => {
  try {
    const data = req.body;
    const updates = [];
    const request = pool.request();

    // collect updatable fields
    if (data.orderid      != null) { updates.push('orderid    = @orderid');     request.input('orderid',    sql.VarChar, data.orderid); }
    if (data.clientid     != null) { updates.push('clientid   = @clientid');    request.input('clientid',   sql.VarChar, data.clientid); }
    if (data.oldamount    != null) { updates.push('oldamount  = @oldamount');   request.input('oldamount',  sql.NVarChar, data.oldamount); }
    if (data.amountpaid   != null) { updates.push('amountpaid = @amountpaid');  request.input('amountpaid', sql.NVarChar, data.amountpaid); }
    if (data.newamount    != null) { updates.push('newamount  = @newamount');   request.input('newamount',  sql.NVarChar, data.newamount); }

    if (!data.transid) {
      return res.status(400).json({ message: 'transid is required' });
    }
    request.input('transid', sql.VarChar, data.transid);

    if (updates.length === 0) {
      return res.status(400).json({ message: 'No fields provided to update' });
    }

    const setClause = updates.join(', ');

    await poolConnect;
    const result = await request.query(`
      UPDATE tbl_payments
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

// DELETE /Payment — delete by transid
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
        DELETE FROM tbl_payments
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
