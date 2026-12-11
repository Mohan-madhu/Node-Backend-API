// routes/Order.js
const express = require('express');
const router  = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_uutru');

// GET all orders
router.get('/', async (req, res, next) => {
  try {
    await poolConnect;
    const result = await pool.request()
      .query('SELECT * FROM tbl_orders ORDER BY rcm DESC;');
    res.json({Response:result.recordset});
  } catch (err) {
    next(err);
  }
});

// GET single order by transid
router.get('/:id', async (req, res, next) => {
  try {
    await poolConnect;
    const result = await pool.request()
      .input('transid', sql.VarChar, req.params.id)
      .query(`
        SELECT * 
          FROM tbl_orders 
         WHERE transid = @transid 
         ORDER BY rcm DESC;
      `);
    if (result.recordset.length === 0) {
      return res.status(404).json({ message: 'Not found' });
    }
 res.json({Response:result.recordset});
  } catch (err) {
    next(err);
  }
});

// POST – create order
router.post('/', async (req, res, next) => {
  try {
    const d      = req.body;
    const cols   = [];
    const params = [];
    const request= pool.request();

    // build column list & parameters (mirroring your StringBuilder logic)
    [
      'transid','clientid','name','mobile','address',
      'latitude','longitude','ordertype','deliveryremarks',
      'amount','amountreceived','cansreceived',
      'damagecount','damageamount','missingcount','missingamount',
      'driverid','drivername','drivermobile',
      'orderedat',
      'orderconfirmed','orderconfirmedat','orderconfirmedby',
      'readytodeliver','readytodeliverat','readytodeliverby',
      'dispatched','dispatchedat','dispatcheddby',
      'delivered','deliveredat','deliveredby',
      'paymentcompleted','paymentcompletedat','paymentcompletedby',
      'cancelled','cancelledat','cancelledby',
      'orderstatus','rcu'
    ].forEach(f => {
      if (d[f] != null) {
        cols.push(f);
        params.push(`@${f}`);
        request.input(f, sql.NVarChar, d[f]);
      }
    });

    if (cols.length === 0) {
      return res.status(400).json({ message: 'No data provided' });
    }

    const colStr = cols.join(', ');
    const valStr = params.join(', ');

    await poolConnect;
    // insert + return the new order
    const insertResult = await request.query(`
      INSERT INTO tbl_orders (${colStr})
      OUTPUT INSERTED.*
      VALUES (${valStr});
    `);
    const newOrder = insertResult.recordset[0];

    // then bump the client’s totalamount
    await pool.request()
      .input('clientid', sql.VarChar, newOrder.clientid)
      .input('amount',   sql.NVarChar, newOrder.amount)
      .query(`
        UPDATE tbl_clients
           SET totalamount = ISNULL(totalamount, 0) + @amount
         WHERE transid = @clientid;
      `);

    res.status(201).json(newOrder);
  } catch (err) {
    next(err);
  }
});

// PUT – update order (and if damagecount present, run business‐logic)
router.put('/', async (req, res, next) => {
  try {
    const d       = req.body;
    const updates = [];
    const request = pool.request();

    request.input('transid', sql.VarChar, d.transid);

    [
      'clientid','name','mobile','address',
      'latitude','longitude','ordertype','deliveryremarks',
      'amount','amountreceived','cansreceived',
      'damagecount','damageamount','missingcount','missingamount',
      'driverid','drivername','drivermobile',
      'orderedat',
      'orderconfirmed','orderconfirmedat','orderconfirmedby',
      'readytodeliver','readytodeliverat','readytodeliverby',
      'dispatched','dispatchedat','dispatcheddby',
      'delivered','deliveredat','deliveredby',
      'paymentcompleted','paymentcompletedat','paymentcompletedby',
      'cancelled','cancelledat','cancelledby',
      'orderstatus','luu'
    ].forEach(f => {
      if (d[f] != null) {
        updates.push(`${f} = @${f}`);
        request.input(f, sql.NVarChar, d[f]);
      }
    });

    // always bump last‐modified
    updates.push('lum = DATEADD(MINUTE, 330, GETUTCDATE())');

    if (updates.length <= 1) {
      return res.status(400).json({ message: 'No fields specified for update' });
    }

    const setClause = updates.join(', ');

    await poolConnect;
    // perform the update
    const updateRes = await request.query(`
      UPDATE tbl_orders
         SET ${setClause}
       WHERE transid = @transid;
      SELECT @@ROWCOUNT AS affected;
    `);

    if (updateRes.recordset[0].affected === 0) {
      return res.status(404).json({ message: 'Not found' });
    }

    // if there's a damagecount, run your extra logic
    if (d.damagecount != null) {
      // 1) call SP to recalc cans
      await pool.request()
        .input('clientid', sql.VarChar, d.clientid)
        .input('luu',      sql.VarChar, d.luu)
        .execute('sp_calculatemissingdamagedcans');

      // 2) insert into payments
      await pool.request()
        .input('orderid',     sql.VarChar, d.transid)
        .input('clientid',    sql.VarChar, d.clientid)
        .input('totalamount', sql.NVarChar, d.totalamount)
        .input('oldamount',   sql.NVarChar, 0)
        .input('amountpaid',  sql.NVarChar, d.amountreceived)
        .input('newamount',   sql.NVarChar, d.amountreceived)
        .input('rcu',         sql.VarChar, d.luu)
        .query(`
          INSERT INTO tbl_payments
            (orderid, clientid, totalamount, oldamount, amountpaid, newamount, rcu)
          VALUES 
            (@orderid, @clientid, @totalamount, @oldamount, @amountpaid, @newamount, @rcu);
        `);

      // 3) bump client's amountpaid
      await pool.request()
        .input('clientid',       sql.VarChar, d.clientid)
        .input('amountreceived', sql.NVarChar, d.amountreceived)
        .query(`
          UPDATE tbl_clients
             SET amountpaid = ISNULL(amountpaid, 0) + @amountreceived
           WHERE transid = @clientid;
        `);
    }

    res.json({ message: 'Updated successfully' });
  } catch (err) {
    next(err);
  }
});

// DELETE – remove order by transid in body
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
        DELETE FROM tbl_orders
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
