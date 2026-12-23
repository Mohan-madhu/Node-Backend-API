// routes/API/DEARBASKET/DailyMilkRegistration.js
const express = require('express');
const router = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_dearbasket');

router.use((req,res,next) => {
  if (req.auth?.role === 'ADMIN') return next();
  const owner = id => req.auth?.role === 'USER' && !!id && id === req.auth.userId;
  if (req.method === 'POST' && (req.path === '/' ||
      (req.path === '/cancellation-request' && owner(req.body?.userid)))) return next();
  if (req.method === 'GET' && ['/CheckUserForRegistration/', '/cancellation-status/']
      .some(prefix => req.path === prefix + req.auth.userId && owner(req.auth.userId))) return next();
  return res.status(403).json({message:'Milk registration access denied.'});
});

router.get("/CheckUserForRegistration/:id", async (req, res, next) => {
  try {
 
    await poolConnect;
    
    const result = await pool
      .request()
      .input("transid", sql.VarChar, req.params.id)
      .query(
        `SELECT * FROM tbl_dailymilkregistration
         WHERE userid = @transid
         ORDER BY CASE WHEN status = 1 THEN 0 WHEN status = 0 THEN 1 ELSE 2 END, rcm DESC;`
      );
    // if (!result.recordset.length) {
    //   return res.status(404).json({ message: 'Not found' });
    // }
    res.json({ Response: result.recordset });
  } catch (err) {
    next(err);
  }
});

// GET all registrations
router.get('/', async (req, res, next) => {
  try {
    await poolConnect;
    const result = await pool.request()
      //.query('SELECT * FROM tbl_dailymilkregistration;');
      .query('select a.* from tbl_dailymilkregistration a inner join tbl_user b on a.userid = b.transid order by mappedpartnerid');
    // e.g. "E-wz369"
    res.json({ Response: result.recordset });
  } catch (err) {
    next(err);
  }
});

router.get('/getalldailymilkusers', async (req, res, next) => {
  try {
    await poolConnect;
    const result = await pool.request()
      //.query('SELECT * FROM tbl_dailymilkregistration;');
      .query('select * from fn_get_all_dailymilk_active_users()');
    // e.g. "E-wz369"
    res.json({ Response: result.recordset });
  } catch (err) {
    next(err);
  }
});


router.get('/View', async (req, res, next) => {
  try {
    await poolConnect;
    const result = await pool.request()
      //.query('SELECT * FROM tbl_dailymilkregistration;');
      .query("select a.* from tbl_dailymilkregistration a inner join tbl_user b on a.userid = b.transid where a.status <> 3 and a.transid in (select dailymilkregistrationid from tbl_dailymilkbooking) order by mappedpartnerid");
    // e.g. "E-wz369"
    res.json({ Response: result.recordset });
  } catch (err) {
    next(err);
  }
});

router.get("/CheckUser/:id", async (req, res, next) => {
  try {
    await poolConnect;
    const result = await pool
      .request()
      .input("transid", sql.VarChar, req.params.id)
      .query(
        // "SELECT * FROM tbl_dailymilkregistration WHERE userid = @transid;"
        "SELECT * FROM tbl_dailymilkbooking WHERE dailymilkregistrationid = @transid;"
      );
    // if (!result.recordset.length) {
    //   return res.status(404).json({ message: 'Not found' });
    // }
    res.json({ Response: result.recordset });
  } catch (err) {
    next(err);
  }
});




// GET admin cancellation queue before the one-segment registration lookup.
router.get('/cancellation-requests', async (req, res, next) => {
  try {
    await poolConnect;
    const status = String(req.query.status || '').toUpperCase();
    const request = pool.request();
    let filter = '';
    if (['PENDING', 'APPROVED', 'REJECTED'].includes(status)) {
      request.input('status', sql.VarChar(24), status);
      filter = 'WHERE c.status = @status';
    }
    const result = await request.query(`
      SELECT c.*, r.name, r.mobile, r.address, r.status AS registration_status,
             r.cancelledat, r.cancellationreason,
             d.amount AS deposit_amount, d.status AS deposit_status
      FROM dbo.tbl_dailymilk_cancellation_requests c
      INNER JOIN dbo.tbl_dailymilkregistration r ON r.transid = c.registrationid
      LEFT JOIN dbo.tbl_dailymilk_security_deposits d ON d.depositid = r.securitydepositid
      ${filter}
      ORDER BY CASE WHEN c.status = 'PENDING' THEN 0 ELSE 1 END, c.requestedat DESC;
    `);
    res.json({ Response: result.recordset });
  } catch (err) { next(err); }
});

// GET registration by transid
router.get('/:id', async (req, res, next) => {
  try {
    await poolConnect;
    const result = await pool.request()
      .input('transid', sql.VarChar, req.params.id)
      .query('SELECT * FROM tbl_dailymilkregistration WHERE transid = @transid;');
    // if (!result.recordset.length) {
    //   return res.status(404).json({ message: 'Not found' });
    // }
    res.json({ Response: result.recordset });
  } catch (err) {
    next(err);
  }
});



// CREATE registration
router.post('/', (req, res) => res.status(400).json({
  message: 'Daily Milk registration requires the ₹199 security deposit payment. Use Payment/dailymilk-deposit/create-order.'
}));

router.get('/cancellation-status/:userid', async (req, res, next) => {
  try {
    await poolConnect;
    const request = pool.request()
      .input('userid', sql.NVarChar(sql.MAX), req.params.userid);
    let registrationFilter = '';
    if (String(req.query.registrationid || '').trim()) {
      request.input('registrationid', sql.NVarChar(sql.MAX), String(req.query.registrationid).trim());
      registrationFilter = 'AND c.registrationid=@registrationid';
    }
    const result = await request.query(`SELECT TOP 1 c.*, d.status AS deposit_status,
              d.amount AS deposit_amount, d.razorpay_payment_id, d.paidat
              FROM dbo.tbl_dailymilk_cancellation_requests c
              LEFT JOIN dbo.tbl_dailymilkregistration r ON r.transid = c.registrationid
              LEFT JOIN dbo.tbl_dailymilk_security_deposits d ON d.depositid = r.securitydepositid
              WHERE c.userid=@userid ${registrationFilter}
              ORDER BY c.requestedat DESC;`);
    res.json({ Response: result.recordset[0] || null });
  } catch (err) { next(err); }
});

router.post('/cancellation-request', async (req, res, next) => {
  try {
    const { userid, registrationid, reason, bank_account_name, bank_account_number, bank_ifsc, upi_id } = req.body || {};
    if (![userid, registrationid, reason, bank_account_name, bank_account_number, bank_ifsc].every((value) => String(value || '').trim())) {
      return res.status(400).json({ message: 'Reason, bank account name, account number, and IFSC are required.' });
    }
    const accountNumber = String(bank_account_number).trim();
    const ifsc = String(bank_ifsc).trim().toUpperCase();
    if (!/^\d{6,20}$/.test(accountNumber)) {
      return res.status(400).json({ message: 'Enter a valid bank account number (6 to 20 digits).' });
    }
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) {
      return res.status(400).json({ message: 'Enter a valid 11-character IFSC code.' });
    }
    await poolConnect;
    const existing = await pool.request().input('registrationid', sql.NVarChar(sql.MAX), registrationid)
      .query("SELECT TOP 1 transid, userid, status FROM dbo.tbl_dailymilkregistration WHERE transid=@registrationid;");
    const registration = existing.recordset?.[0];
    if (!registration || String(registration.userid) !== String(userid)) return res.status(404).json({ message: 'Active registration not found.' });
    if (Number(registration.status) !== 1) return res.status(409).json({ message: 'Only an active registration can be cancelled.' });
    const pending = await pool.request().input('registrationid', sql.NVarChar(sql.MAX), registrationid)
      .query("SELECT TOP 1 requestid FROM dbo.tbl_dailymilk_cancellation_requests WHERE registrationid=@registrationid AND status='PENDING';");
    if (pending.recordset?.length) return res.status(409).json({ message: 'A cancellation request is already pending.' });
    const requestid = require('crypto').randomUUID();
    const inserted = await pool.request()
      .input('requestid', sql.VarChar(64), requestid)
      .input('registrationid', sql.NVarChar(sql.MAX), registrationid)
      .input('userid', sql.NVarChar(sql.MAX), userid)
      .input('reason', sql.NVarChar(1000), String(reason).trim())
      .input('holder', sql.NVarChar(150), String(bank_account_name).trim())
      .input('account', sql.NVarChar(160), accountNumber)
      .input('ifsc', sql.VarChar(20), ifsc)
      .input('upi', sql.NVarChar(300), String(upi_id || '').trim() || null)
      .query(`INSERT INTO dbo.tbl_dailymilk_cancellation_requests
                (requestid, registrationid, userid, reason, bank_account_name, bank_account_number, bank_ifsc, upi_id)
              OUTPUT INSERTED.*
              VALUES (@requestid, @registrationid, @userid, @reason, @holder, @account, @ifsc, @upi);`);
    res.status(201).json({ Response: inserted.recordset[0] });
  } catch (err) { next(err); }
});

router.put('/cancellation-requests/:id/approve', async (req, res, next) => {
  let transaction;
  try {
    await poolConnect;
    transaction = new sql.Transaction(pool);
    await transaction.begin();
    const result = await new sql.Request(transaction).input('requestid', sql.VarChar(64), req.params.id)
      .query(`SELECT TOP 1 c.*, r.status AS registration_status, r.userid AS registration_userid
              FROM dbo.tbl_dailymilk_cancellation_requests c WITH (UPDLOCK, ROWLOCK)
              INNER JOIN dbo.tbl_dailymilkregistration r WITH (UPDLOCK, ROWLOCK) ON r.transid = c.registrationid
              WHERE c.requestid=@requestid;`);
    const cancel = result.recordset?.[0];
    if (!cancel) { await transaction.rollback(); return res.status(404).json({ message: 'Cancellation request not found.' }); }
    if (cancel.status !== 'PENDING') { await transaction.rollback(); return res.status(409).json({ message: 'Request has already been reviewed.' }); }
    if (Number(cancel.registration_status) !== 1) { await transaction.rollback(); return res.status(409).json({ message: 'Registration is not active.' }); }
    if (String(cancel.userid) !== String(cancel.registration_userid)) {
      await transaction.rollback();
      return res.status(409).json({ message: 'Registration owner does not match the cancellation request.' });
    }
    const adminid = req.body?.adminid || 'ADMIN';
    const adminremarks = req.body?.adminremarks ? String(req.body.adminremarks).trim() : null;
    const cancellationReason = String(adminremarks || cancel.reason || 'Cancelled by admin').slice(0, 1000);
    await new sql.Request(transaction)
      .input('requestid', sql.VarChar(64), req.params.id)
      .input('registrationid', sql.NVarChar(sql.MAX), cancel.registrationid)
      .input('adminid', sql.NVarChar(sql.MAX), adminid)
      .input('adminremarks', sql.NVarChar(1000), adminremarks)
      .input('cancellationreason', sql.NVarChar(1000), cancellationReason)
      .query(`UPDATE dbo.tbl_dailymilk_cancellation_requests
              SET status='APPROVED',
                  refund_status=CASE WHEN EXISTS (
                    SELECT 1 FROM dbo.tbl_dailymilkregistration r
                    INNER JOIN dbo.tbl_dailymilk_security_deposits d ON d.depositid=r.securitydepositid
                    WHERE r.transid=@registrationid AND d.status='PAID'
                  ) THEN 'PENDING' ELSE 'NOT_APPLICABLE' END,
                  adminid=@adminid, adminremarks=@adminremarks,
                  reviewedat=DATEADD(MINUTE,330,GETUTCDATE())
              WHERE requestid=@requestid AND status='PENDING';
              UPDATE dbo.tbl_dailymilkregistration
              SET status=3,
                  cancelledat=DATEADD(MINUTE,330,GETUTCDATE()),
                  cancelledby=@adminid,
                  cancellationreason=@cancellationreason,
                  cancellationrequestid=@requestid,
                  luu=@adminid,
                  lum=DATEADD(MINUTE,330,GETUTCDATE())
              WHERE transid=@registrationid AND status=1;
              UPDATE dms
              SET cancelled='Registration cancelled', luu=@adminid, lum=DATEADD(MINUTE,330,GETUTCDATE())
              FROM dbo.tbl_dailymilkstatus dms
              INNER JOIN dbo.tbl_dailymilkbooking dmb ON dmb.transid = dms.dailymilkbookingid
              WHERE dmb.dailymilkregistrationid=@registrationid
                AND TRY_CONVERT(date, dms.[date]) > CONVERT(date, SYSDATETIMEOFFSET() AT TIME ZONE 'India Standard Time')
                AND (dms.cancelled IS NULL OR LTRIM(RTRIM(dms.cancelled)) IN ('', '0', 'false'));`);
    const refreshed = await new sql.Request(transaction)
      .input('requestid', sql.VarChar(64), req.params.id)
      .query("SELECT refund_status FROM dbo.tbl_dailymilk_cancellation_requests WHERE requestid=@requestid;");
    await transaction.commit();
    res.json({ Response: { success: true, status: 'APPROVED', refund_status: refreshed.recordset?.[0]?.refund_status || 'NOT_APPLICABLE' } });
  } catch (err) {
    if (transaction) { try { await transaction.rollback(); } catch (_) {} }
    next(err);
  }
});

router.put('/cancellation-requests/:id/reject', async (req, res, next) => {
  try {
    await poolConnect;
    const result = await pool.request()
      .input('requestid', sql.VarChar(64), req.params.id)
      .input('adminid', sql.NVarChar(sql.MAX), req.body?.adminid || 'ADMIN')
      .input('remarks', sql.NVarChar(1000), req.body?.adminremarks || null)
      .query(`UPDATE dbo.tbl_dailymilk_cancellation_requests SET status='REJECTED', refund_status='NOT_APPLICABLE', adminid=@adminid,
                adminremarks=@remarks, reviewedat=DATEADD(MINUTE,330,GETUTCDATE())
              WHERE requestid=@requestid AND status='PENDING'; SELECT @@ROWCOUNT AS affected;`);
    if (!result.recordset?.[0]?.affected) return res.status(404).json({ message: 'Pending cancellation request not found.' });
    res.json({ Response: { success: true, status: 'REJECTED' } });
  } catch (err) { next(err); }
});

router.put('/cancellation-requests/:id/refunded', async (req, res, next) => {
  let transaction;
  try {
    await poolConnect;
    transaction = new sql.Transaction(pool);
    await transaction.begin();
    const result = await new sql.Request(transaction).input('requestid', sql.VarChar(64), req.params.id)
      .query(`UPDATE dbo.tbl_dailymilk_cancellation_requests
              SET refund_status='REFUNDED', refundedat=DATEADD(MINUTE,330,GETUTCDATE())
              WHERE requestid=@requestid AND status='APPROVED' AND refund_status='PENDING';
              SELECT @@ROWCOUNT AS affected;`);
    if (!result.recordset?.[0]?.affected) {
      await transaction.rollback();
      return res.status(409).json({ message: 'Only an approved, pending refund can be marked refunded.' });
    }
    await new sql.Request(transaction).input('requestid', sql.VarChar(64), req.params.id)
      .query(`UPDATE d SET d.status='REFUNDED', d.refundedat=DATEADD(MINUTE,330,GETUTCDATE())
              FROM dbo.tbl_dailymilk_security_deposits d
              INNER JOIN dbo.tbl_dailymilkregistration r ON r.securitydepositid=d.depositid
              INNER JOIN dbo.tbl_dailymilk_cancellation_requests c ON c.registrationid=r.transid
              WHERE c.requestid=@requestid;`);
    await transaction.commit();
    res.json({ Response: { success: true, status: 'REFUNDED' } });
  } catch (err) {
    if (transaction) { try { await transaction.rollback(); } catch (_) {} }
    next(err);
  }
});

// UPDATE registration by transid in body
router.put('/', async (req, res, next) => {
  try {
    const id = req.body.transid;
    const fields = [
      'userid',
      'name',
      'dob',
      'address',
      'mobile',
      'latitude',
      'longitude',
      'familymembers',
      'status',
      'luu'
    ];
    const updates = [];
    const request = pool.request();

    request.input('transid', sql.VarChar, id);

    fields.forEach(f => {
      if (req.body[f] != null) {
        updates.push(`${f} = @${f}`);
        let type;
        switch (f) {
          case 'dob': type = sql.Date; break;
          case 'familymembers': type = sql.Int; break;
          case 'status': type = sql.Int; break;
          default: type = sql.NVarChar; break;
        }
        request.input(f, type, req.body[f]);
      }
    });

    if (updates.length === 0) {
      return res.status(400).json({ message: 'No fields provided to update' });
    }

    // always update last-updated-timestamp
    updates.push('lum = DATEADD(MINUTE, 330, GETUTCDATE())');

    await poolConnect;
    const result = await request.query(`
      UPDATE tbl_dailymilkregistration
      SET ${updates.join(', ')}
      WHERE transid = @transid;
      SELECT @@ROWCOUNT AS affected;
    `);

    if (!result.recordset[0].affected) {
      return res.status(404).json({ message: 'Not found' });
    }

    res.json({ message: 'Updated successfully' });
  } catch (err) {
    next(err);
  }
});

// DELETE registration by transid in body
router.delete('/', async (req, res, next) => {
  try {
    const id = req.body.transid;
    if (!id) {
      return res.status(400).json({ message: 'transid required' });
    }

    await poolConnect;
    const result = await pool.request()
      .input('transid', sql.VarChar, id)
      .query(`
        DELETE FROM tbl_dailymilkregistration
        WHERE transid = @transid;
        SELECT @@ROWCOUNT AS affected;
      `);

    if (!result.recordset[0].affected) {
      return res.status(404).json({ message: 'Not found' });
    }

    res.json({ message: 'Deleted successfully' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
