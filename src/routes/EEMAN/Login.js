// routes/Login.js (EEMAN)
const express = require('express');
const router = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_eeman');

const FIELD_TYPES = {
  username: { type: sql.NVarChar, maxLength: 100 },
  password: { type: sql.NVarChar, maxLength: 255 }
};

router.post('/', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ success: false, message: 'Username and password required' });

    await poolConnect;
    const request = pool.request()
      .input('username', FIELD_TYPES.username.type, username)
      .input('password', FIELD_TYPES.password.type, password);

    const result = await request.execute('sp_UserLogin');
    // stored proc returns recordset with columns Success, Message, LoginID, Role, UserDetails
    res.json({ success: true, data: result.recordset });
  } catch (err) {
    console.error('EEMAN Login error:', err);
    res.status(500).json({ success: false, message: 'Internal server error', error: err.message });
  }
});

module.exports = router;
