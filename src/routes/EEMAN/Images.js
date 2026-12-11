// routes/Images.js (EEMAN)
const express = require('express');
const router = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_eeman');

const FIELD_TYPES = {
  imageid: { type: sql.NVarChar, maxLength: 50 },
  parentid: { type: sql.NVarChar, maxLength: 50 },
  imagename: { type: sql.NVarChar, maxLength: 150 },
  imagedescription: { type: sql.NVarChar, maxLength: 300 },
  imageurl: { type: sql.NVarChar, maxLength: 500 },
  isprimaryimage: { type: sql.Bit }
};

const INSERT_FIELDS = ['parentid','imagename','imagedescription','imageurl','isprimaryimage','rcu'];
const UPDATE_FIELDS = ['imagename','imagedescription','imageurl','isprimaryimage','luu'];

const prepare = (f,v) => { if (v === null || v === undefined || v === '') return null; if (FIELD_TYPES[f].type.name === 'Bit') return Boolean(v); return typeof v === 'string' ? v.trim() : v; };

router.get('/', async (req,res) => {
  try { await poolConnect; const result = await pool.request().query('SELECT * FROM tbl_images;'); res.json({ success:true, data: result.recordset, count: result.recordset.length }); } catch (err) { console.error('EEMAN Images get error:', err); res.status(500).json({ success:false, message:'Internal server error', error: err.message }); }
});

router.post('/', async (req,res)=>{
  try {
    const data = req.body; if (!data) return res.status(400).json({ success:false, message:'No data' });
    const cols=[]; const vals=[]; const request = pool.request();
    INSERT_FIELDS.forEach(f=>{ if (data[f] != null){ const v = prepare(f,data[f]); if (v !== null){ cols.push(f); vals.push('@'+f); request.input(f, FIELD_TYPES[f].type, v); }}});
    if (cols.length === 0) return res.status(400).json({ success:false, message:'No valid fields' });
    await poolConnect; const result = await request.query(`INSERT INTO tbl_images (${cols.join(',')}) OUTPUT INSERTED.* VALUES (${vals.join(',')});`);
    res.status(201).json({ success:true, data: result.recordset });
  } catch (err) { console.error('EEMAN Images post error:', err); res.status(500).json({ success:false, message:'Internal server error', error: err.message }); }
});

router.put('/', async (req,res)=>{
  try {
    const data = req.body; if (!data || !data.imageid) return res.status(400).json({ success:false, message:'imageid required' });
    const updates=[]; const request = pool.request(); request.input('imageid', FIELD_TYPES.imageid.type, data.imageid);
    UPDATE_FIELDS.forEach(f=>{ if (data[f] != null){ const v = prepare(f,data[f]); if (v !== null){ updates.push(`${f} = @${f}`); request.input(f, FIELD_TYPES[f].type, v); }}});
    updates.push('lum = DATEADD(MINUTE, 330, GETUTCDATE())'); const setClause = updates.join(', ');
    await poolConnect; const result = await request.query(`UPDATE tbl_images SET ${setClause} WHERE imageid = @imageid; SELECT @@ROWCOUNT AS affected;`);
    if (result.recordset[0].affected === 0) return res.status(404).json({ success:false, message:'Image not found' });
    res.json({ success:true, message:'Image updated' });
  } catch (err) { console.error('EEMAN Images put error:', err); res.status(500).json({ success:false, message:'Internal server error', error: err.message }); }
});

router.delete('/', async (req,res)=>{
  try { const { imageid } = req.body; if (!imageid) return res.status(400).json({ success:false, message:'imageid required' }); await poolConnect; const result = await pool.request().input('imageid', FIELD_TYPES.imageid.type, imageid).query('DELETE FROM tbl_images WHERE imageid = @imageid; SELECT @@ROWCOUNT AS affected;'); if (result.recordset[0].affected === 0) return res.status(404).json({ success:false, message:'Image not found' }); res.json({ success:true, message:'Image deleted' }); } catch (err) { console.error('EEMAN Images delete error:', err); res.status(500).json({ success:false, message:'Internal server error', error: err.message }); }
});

module.exports = router;
