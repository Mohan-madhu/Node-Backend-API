// routes/User.js
const express = require('express');
const router  = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_uutru');

const stripPasswordFields = (record) => Object.fromEntries(
  Object.entries(record || {}).filter(([key]) => !/^(password|passwordhash|password_hash)$/i.test(key))
);

// GET all users with login identity (never the password)
router.get('/', async (req, res, next) => {
  try {
    await poolConnect;
    const result = await pool.request()
      .query(`
        SELECT 
          u.*, 
          (SELECT TOP 1 username FROM tbl_login WHERE userid = u.transid) AS username
        FROM tbl_users u;
      `);
   res.json({Response:result.recordset.map(stripPasswordFields)});
  } catch (err) {
    next(err);
  }
});

// GET one user by transid
router.get('/:id', async (req, res, next) => {
  try {
    await poolConnect;
    const result = await pool.request()
      .input('transid', sql.VarChar, req.params.id)
      .query(`
        SELECT 
          u.*, 
          (SELECT TOP 1 username FROM tbl_login WHERE userid = u.transid) AS username
        FROM tbl_users u
        WHERE u.transid = @transid;
      `);
    if (result.recordset.length === 0) {
      return res.status(404).json({ message: 'Not found' });
    }
  res.json({Response:result.recordset.map(stripPasswordFields)});
  } catch (err) {
    next(err);
  }
});

// CREATE a new user
router.post('/', async (req, res, next) => {
  try {
    const data    = req.body;
    const fields  = [];
    const params  = [];
    const request = pool.request();

    // dynamically include only provided fields
    if (data.name     != null) { fields.push('Name');     params.push('@name');     request.input('name',     sql.NVarChar, data.name); }
    if (data.dob      != null) { fields.push('DOB');      params.push('@dob');      request.input('dob',      sql.NVarChar, data.dob); }
    if (data.profile  != null) { fields.push('Profile');  params.push('@profile');  request.input('profile',  sql.NVarChar, data.profile); }
    if (data.address  != null) { fields.push('Address');  params.push('@address');  request.input('address',  sql.NVarChar, data.address); }
    if (data.mobile   != null) { fields.push('Mobile');   params.push('@mobile');   request.input('mobile',   sql.NVarChar, data.mobile); }
    if (data.usertype != null) { fields.push('UserType'); params.push('@usertype'); request.input('usertype', sql.NVarChar, data.usertype); }
    if (data.status   != null) { fields.push('Status');   params.push('@status');   request.input('status',   sql.Int,      data.status); }
    if (data.rcu      != null) { fields.push('Rcu');      params.push('@rcu');      request.input('rcu',      sql.NVarChar, data.rcu); }

    if (fields.length === 0) {
      return res.status(400).json({ message: 'No data provided' });
    }

    const colStr = fields.join(', ');
    const valStr = params.join(', ');

    await poolConnect;
    const result = await request.query(`
      INSERT INTO tbl_users (${colStr})
      OUTPUT INSERTED.*
      VALUES (${valStr});
    `);

    res.status(201).json(result.recordset[0]);
  } catch (err) {
    next(err);
  }
});

// UPDATE a user by transid (in body)
router.put('/', async (req, res, next) => {
  try {
    const data    = req.body;
    const updates = [];
    const request = pool.request();

    if (!data.transid) {
      return res.status(400).json({ message: 'transid is required' });
    }
    request.input('transid', sql.VarChar, data.transid);

    if (data.name     != null) { updates.push('Name = @name');     request.input('name',     sql.NVarChar, data.name); }
    if (data.dob      != null) { updates.push('DOB = @dob');       request.input('dob',      sql.NVarChar, data.dob); }
    if (data.profile  != null) { updates.push('Profile = @profile'); request.input('profile',  sql.NVarChar, data.profile); }
    if (data.address  != null) { updates.push('Address = @address'); request.input('address',  sql.NVarChar, data.address); }
    if (data.mobile   != null) { updates.push('Mobile = @mobile');   request.input('mobile',   sql.NVarChar, data.mobile); }
    if (data.usertype != null) { updates.push('UserType = @usertype'); request.input('usertype', sql.NVarChar, data.usertype); }
    if (data.status   != null) { updates.push('Status = @status');   request.input('status',   sql.Int,      data.status); }
    if (data.luu      != null) { updates.push('Luu = @luu');         request.input('luu',      sql.NVarChar, data.luu); }

    // always bump last‐modified timestamp
    updates.push('lum = DATEADD(MINUTE, 330, GETUTCDATE())');

    if (updates.length === 1) {
      return res.status(400).json({ message: 'No fields provided to update' });
    }

    const setClause = updates.join(', ');

    await poolConnect;
    const result = await request.query(`
      UPDATE tbl_users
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

// DELETE a user by transid (in body)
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
        DELETE FROM tbl_users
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
