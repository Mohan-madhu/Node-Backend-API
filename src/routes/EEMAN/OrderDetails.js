// routes/OrderDetails.js (EEMAN)
const express = require('express');
const router = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_eeman');

const FIELD_TYPES = {
  orderdetailsid: { type: sql.NVarChar, maxLength: 50 },
  orderid: { type: sql.NVarChar, maxLength: 50 },
  productid: { type: sql.NVarChar, maxLength: 50 },
  productname: { type: sql.NVarChar, maxLength: 150 },
  quantity: { type: sql.Decimal(10,2) },
  priceperunit: { type: sql.Decimal(10,2) }
};

const INSERT_FIELDS = ['orderid','productid','productname','productcategory','productpriceperkg','unit','quantity','priceperunit','rcu'];
const UPDATE_FIELDS = ['quantity','priceperunit','luu'];

const parseVal = (f,v) => { if (v === null || v === undefined || v === '') return null; if (FIELD_TYPES[f] && FIELD_TYPES[f].type.name === 'Decimal') return parseFloat(v); return typeof v === 'string' ? v.trim() : v; };

router.get('/:orderId', async (req,res)=>{
  try { const orderId = req.params.orderId; if (!orderId) return res.status(400).json({ success:false, message:'orderId required' }); await poolConnect; const result = await pool.request().input('orderid', FIELD_TYPES.orderid.type, orderId).query('SELECT * FROM tbl_order_details WHERE orderid = @orderid;'); res.json({ success:true, data: result.recordset, count: result.recordset.length }); } catch (err) { console.error('EEMAN OrderDetails get error:', err); res.status(500).json({ success:false, message:'Internal server error', error: err.message }); }
});

router.post('/', async (req,res)=>{
  try { const data = req.body; if (!data) return res.status(400).json({ success:false, message:'No data' }); const items = Array.isArray(data) ? data : [data]; let inserted = 0; const insertedItems = []; await poolConnect; const transaction = new sql.Transaction(pool); await transaction.begin(); try { for (const item of items) { const cols=[]; const vals=[]; const request = new sql.Request(transaction); INSERT_FIELDS.forEach(f=>{ if (item[f] != null){ const v = parseVal(f,item[f]); if (v !== null){ cols.push(f); vals.push('@'+f); request.input(f, FIELD_TYPES[f] ? FIELD_TYPES[f].type : sql.NVarChar, v); }}}); if (cols.length === 0) continue; const result = await request.query(`INSERT INTO tbl_order_details (${cols.join(',')}) OUTPUT INSERTED.* VALUES (${vals.join(',')});`); if (result.recordset && result.recordset.length>0){ inserted++; insertedItems.push(result.recordset[0]); } } await transaction.commit(); res.status(201).json({ success:true, message:`Inserted ${inserted}`, data: insertedItems }); } catch (err) { await transaction.rollback(); throw err; } } catch (err) { console.error('EEMAN OrderDetails post error:', err); res.status(500).json({ success:false, message:'Internal server error', error: err.message }); }
});

module.exports = router;
