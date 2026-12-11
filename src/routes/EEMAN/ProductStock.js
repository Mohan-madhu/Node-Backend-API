// routes/ProductStock.js (EEMAN)
const express = require('express');
const router = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_eeman');

const FIELD_TYPES = {
  stockid: { type: sql.NVarChar, maxLength: 50 },
  productid: { type: sql.NVarChar, maxLength: 50 },
  stockkg: { type: sql.Decimal(10,2) },
  balancestock: { type: sql.Decimal(10,2) },
  stockdate: { type: sql.Date }
};

const INSERT_FIELDS = ['productid','productname','productcategory','productpriceperkg','stockkg','balancestock','rcu'];
const UPDATE_FIELDS = ['stockkg','balancestock','luu'];

const prepareInputValue = (f,v) => {
  if (v === null || v === undefined || v === '') return null;
  if (FIELD_TYPES[f] && FIELD_TYPES[f].type.name === 'Decimal') return parseFloat(v);
  return typeof v === 'string' ? v.trim() : v;
};

router.get('/', async (req,res) => {
  try {
    await poolConnect;
    const result = await pool.request().query('SELECT * FROM tbl_product_stock;');
    res.json({ success:true, data: result.recordset, count: result.recordset.length });
  } catch (err) {
    console.error('EEMAN ProductStock get error:', err);
    res.status(500).json({ success:false, message:'Internal server error', error: err.message });
  }
});

router.post('/', async (req,res) => {
  try {
    const data = req.body; if (!data) return res.status(400).json({ success:false, message:'No data' });
    const cols = []; const vals = []; const request = pool.request();
    INSERT_FIELDS.forEach(f=>{ if (data[f] != null){ const v = prepareInputValue(f,data[f]); if (v !== null){ cols.push(f); vals.push('@'+f); request.input(f, FIELD_TYPES[f] ? FIELD_TYPES[f].type : sql.NVarChar, v); }}});
    if (cols.length === 0) return res.status(400).json({ success:false, message:'No valid fields' });
    await poolConnect;
    const result = await request.query(`INSERT INTO tbl_product_stock (${cols.join(',')}) OUTPUT INSERTED.* VALUES (${vals.join(',')});`);
    res.status(201).json({ success:true, data: result.recordset });
  } catch (err) {
    console.error('EEMAN ProductStock post error:', err);
    res.status(500).json({ success:false, message:'Internal server error', error: err.message });
  }
});

router.put('/', async (req,res) => {
  try {
    const data = req.body; if (!data || !data.stockid) return res.status(400).json({ success:false, message:'stockid required' });
    const updates = []; const request = pool.request(); request.input('stockid', FIELD_TYPES.stockid.type, data.stockid);
    UPDATE_FIELDS.forEach(f=>{ if (data[f] != null){ const v = prepareInputValue(f,data[f]); if (v !== null){ updates.push(`${f} = @${f}`); request.input(f, FIELD_TYPES[f].type, v); }}});
    updates.push('lum = DATEADD(MINUTE, 330, GETUTCDATE())');
    const setClause = updates.join(', ');
    await poolConnect;
    const result = await request.query(`UPDATE tbl_product_stock SET ${setClause} WHERE stockid = @stockid; SELECT @@ROWCOUNT AS affected;`);
    if (result.recordset[0].affected === 0) return res.status(404).json({ success:false, message:'Stock not found' });
    res.json({ success:true, message:'Stock updated' });
  } catch (err) {
    console.error('EEMAN ProductStock put error:', err);
    res.status(500).json({ success:false, message:'Internal server error', error: err.message });
  }
});

router.delete('/', async (req,res)=>{
  try {
    const { stockid } = req.body; if (!stockid) return res.status(400).json({ success:false, message:'stockid required' });
    await poolConnect;
    const result = await pool.request().input('stockid', FIELD_TYPES.stockid.type, stockid).query('DELETE FROM tbl_product_stock WHERE stockid = @stockid; SELECT @@ROWCOUNT AS affected;');
    if (result.recordset[0].affected === 0) return res.status(404).json({ success:false, message:'Stock not found' });
    res.json({ success:true, message:'Stock deleted' });
  } catch (err) {
    console.error('EEMAN ProductStock delete error:', err);
    res.status(500).json({ success:false, message:'Internal server error', error: err.message });
  }
});

module.exports = router;
