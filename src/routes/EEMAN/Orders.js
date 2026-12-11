// routes/Orders.js (EEMAN)
const express = require('express');
const router = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_eeman');

const FIELD_TYPES = {
  orderid: { type: sql.NVarChar, maxLength: 50 },
  customerid: { type: sql.NVarChar, maxLength: 50 },
  customername: { type: sql.NVarChar, maxLength: 200 },
  customerphonenumber: { type: sql.NVarChar, maxLength: 20 },
  customeraddress: { type: sql.NVarChar, maxLength: 500 },
  totalprice: { type: sql.Decimal(10,2) },
  timeslot: { type: sql.NVarChar, maxLength: 50 },
  ordernotes: { type: sql.NVarChar, maxLength: 500 },
  orderplacedby: { type: sql.NVarChar, maxLength: 50 }
};

// Basic list and detail
router.get('/', async (req,res)=>{
  try { await poolConnect; const result = await pool.request().query('SELECT * FROM tbl_orders ORDER BY rcm DESC;'); res.json({ success:true, data: result.recordset, count: result.recordset.length }); } catch (err) { console.error('EEMAN Orders get error:', err); res.status(500).json({ success:false, message:'Internal server error', error: err.message }); }
});

router.get('/:id', async (req,res)=>{
  try { const id = req.params.id; if (!id) return res.status(400).json({ success:false, message:'orderid required' }); await poolConnect; const result = await pool.request().input('orderid', FIELD_TYPES.orderid.type, id).query('SELECT * FROM tbl_orders WHERE orderid = @orderid;'); if (result.recordset.length === 0) return res.status(404).json({ success:false, message:'Order not found' }); res.json({ success:true, data: result.recordset[0] }); } catch (err) { console.error('EEMAN Orders get by id error:', err); res.status(500).json({ success:false, message:'Internal server error', error: err.message }); }
});

// Create order via stored procedure sp_CreateOrder
router.post('/', async (req,res)=>{
  try {
    const {
      customerid, customername, customerphonenumber, customeraddress, customerlocation,
      timeslot, ordernotes, orderplacedby, orderitems
    } = req.body;

    if (!customerid || !customername || !customerphonenumber || !orderplacedby || !orderitems) {
      return res.status(400).json({ success:false, message:'Missing required fields' });
    }

    await poolConnect;
    const request = pool.request()
      .input('customerid', FIELD_TYPES.customerid.type, customerid)
      .input('customername', FIELD_TYPES.customername.type, customername)
      .input('customerphonenumber', FIELD_TYPES.customerphonenumber.type, customerphonenumber)
      .input('customeraddress', FIELD_TYPES.customeraddress.type, customeraddress || null)
      .input('customerlocation', sql.NVarChar(sql.MAX), customerlocation || null)
      .input('timeslot', FIELD_TYPES.timeslot.type, timeslot || null)
      .input('ordernotes', FIELD_TYPES.ordernotes.type, ordernotes || null)
      .input('orderplacedby', FIELD_TYPES.orderplacedby.type, orderplacedby)
      .input('orderitems', sql.NVarChar(sql.MAX), orderitems);

    const result = await request.execute('sp_CreateOrder');
    res.status(201).json({ success:true, data: result.recordset });
  } catch (err) {
    console.error('EEMAN Orders post error:', err);
    res.status(500).json({ success:false, message:'Internal server error', error: err.message });
  }
});

router.put('/', async (req,res)=>{
  try { const data = req.body; if (!data || !data.orderid) return res.status(400).json({ success:false, message:'orderid required' }); const updates = []; const request = pool.request(); request.input('orderid', FIELD_TYPES.orderid.type, data.orderid); // allow updating a few fields
    ['orderstatus','orderconfirmed','orderdispatched','orderdelivered'].forEach(f=>{ if (data[f] != null){ updates.push(`${f} = @${f}`); request.input(f, sql.NVarChar, data[f]); }});
    updates.push('lum = DATEADD(MINUTE, 330, GETUTCDATE())'); const setClause = updates.join(', ');
    await poolConnect; const result = await request.query(`UPDATE tbl_orders SET ${setClause} WHERE orderid = @orderid; SELECT @@ROWCOUNT AS affected;`);
    if (result.recordset[0].affected === 0) return res.status(404).json({ success:false, message:'Order not found' }); res.json({ success:true, message:'Order updated' }); } catch (err) { console.error('EEMAN Orders put error:', err); res.status(500).json({ success:false, message:'Internal server error', error: err.message }); }
});

router.delete('/', async (req,res)=>{
  try { const { orderid } = req.body; if (!orderid) return res.status(400).json({ success:false, message:'orderid required' }); await poolConnect; const result = await pool.request().input('orderid', FIELD_TYPES.orderid.type, orderid).query('DELETE FROM tbl_orders WHERE orderid = @orderid; SELECT @@ROWCOUNT AS affected;'); if (result.recordset[0].affected === 0) return res.status(404).json({ success:false, message:'Order not found' }); res.json({ success:true, message:'Order deleted' }); } catch (err) { console.error('EEMAN Orders delete error:', err); res.status(500).json({ success:false, message:'Internal server error', error: err.message }); }
});

module.exports = router;
