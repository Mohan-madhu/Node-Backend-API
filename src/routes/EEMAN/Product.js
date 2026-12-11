// routes/Product.js (EEMAN)
const express = require('express');
const router = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_eeman');

const FIELD_TYPES = {
  productid: { type: sql.NVarChar, maxLength: 50 },
  productname: { type: sql.NVarChar, maxLength: 150 },
  productcategory: { type: sql.NVarChar, maxLength: 100 },
  productpriceperkg: { type: sql.Decimal(10,2) },
  productdescription: { type: sql.NVarChar, maxLength: 500 },
  status: { type: sql.Int },
  rcu: { type: sql.NVarChar, maxLength: 50 },
  luu: { type: sql.NVarChar, maxLength: 50 }
};

const INSERT_FIELDS = ['productname','productcategory','productpriceperkg','productdescription','rcu'];
const UPDATE_FIELDS = ['productname','productcategory','productpriceperkg','productdescription','status','luu'];

const prepareInputValue = (field, value) => {
  if (value === null || value === undefined || value === '') return null;
  if (FIELD_TYPES[field].type.name === 'Decimal') return parseFloat(value);
  if (FIELD_TYPES[field].type.name === 'Int') return parseInt(value);
  return typeof value === 'string' ? value.trim() : value;
};

router.get('/', async (req, res) => {
  try {
    await poolConnect;
    const result = await pool.request().query('SELECT * FROM tbl_products;');
    res.json({ success: true, data: result.recordset, count: result.recordset.length });
  } catch (err) {
    console.error('EEMAN Product get error:', err);
    res.status(500).json({ success: false, message: 'Internal server error', error: err.message });
  }
});

router.get('/:id', async (req, res) => {
  try {
    const id = req.params.id;
    if (!id) return res.status(400).json({ success:false, message: 'product id required' });
    await poolConnect;
    const result = await pool.request().input('productid', FIELD_TYPES.productid.type, id).query('SELECT * FROM tbl_products WHERE productid = @productid;');
    if (result.recordset.length === 0) return res.status(404).json({ success:false, message: 'Product not found' });
    res.json({ success:true, data: result.recordset[0] });
  } catch (err) {
    console.error('EEMAN Product get by id error:', err);
    res.status(500).json({ success:false, message:'Internal server error', error: err.message });
  }
});

router.post('/', async (req, res) => {
  try {
    const data = req.body;
    if (!data) return res.status(400).json({ success:false, message:'No data' });
    const cols = [];
    const vals = [];
    const request = pool.request();
    INSERT_FIELDS.forEach(f => {
      if (data[f] != null) {
        const v = prepareInputValue(f, data[f]);
        if (v !== null) { cols.push(f); vals.push('@'+f); request.input(f, FIELD_TYPES[f].type, v); }
      }
    });
    if (cols.length === 0) return res.status(400).json({ success:false, message:'No valid fields' });
    await poolConnect;
    const result = await request.query(`INSERT INTO tbl_products (${cols.join(',')}) OUTPUT INSERTED.* VALUES (${vals.join(',')});`);
    res.status(201).json({ success:true, data: result.recordset });
  } catch (err) {
    console.error('EEMAN Product post error:', err);
    res.status(500).json({ success:false, message:'Internal server error', error: err.message });
  }
});

router.put('/', async (req, res) => {
  try {
    const data = req.body;
    if (!data || !data.productid) return res.status(400).json({ success:false, message:'productid required' });
    const updates = [];
    const request = pool.request();
    request.input('productid', FIELD_TYPES.productid.type, data.productid);
    UPDATE_FIELDS.forEach(f => {
      if (data[f] != null) {
        const v = prepareInputValue(f, data[f]);
        if (v !== null) { updates.push(`${f} = @${f}`); request.input(f, FIELD_TYPES[f].type, v); }
      }
    });
    updates.push('lum = DATEADD(MINUTE, 330, GETUTCDATE())');
    const setClause = updates.join(', ');
    await poolConnect;
    const result = await request.query(`UPDATE tbl_products SET ${setClause} WHERE productid = @productid; SELECT @@ROWCOUNT AS affected;`);
    if (result.recordset[0].affected === 0) return res.status(404).json({ success:false, message:'Product not found' });
    res.json({ success:true, message:'Product updated' });
  } catch (err) {
    console.error('EEMAN Product put error:', err);
    res.status(500).json({ success:false, message:'Internal server error', error: err.message });
  }
});

router.delete('/', async (req, res) => {
  try {
    const { productid } = req.body;
    if (!productid) return res.status(400).json({ success:false, message:'productid required' });
    await poolConnect;
    const result = await pool.request().input('productid', FIELD_TYPES.productid.type, productid).query('DELETE FROM tbl_products WHERE productid = @productid; SELECT @@ROWCOUNT AS affected;');
    if (result.recordset[0].affected === 0) return res.status(404).json({ success:false, message:'Product not found' });
    res.json({ success:true, message:'Product deleted' });
  } catch (err) {
    console.error('EEMAN Product delete error:', err);
    res.status(500).json({ success:false, message:'Internal server error', error: err.message });
  }
});

module.exports = router;
