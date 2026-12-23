const express = require('express');
const router = express.Router();
const { normalizeRole } = require('./auth/jwt');
const { pool, poolConnect, sql } = require('../../config/db_dearbasket');
const { normalizeMilkDashboardRow } = require('./milkDashboardRows');

const today = "CAST(SYSDATETIMEOFFSET() AT TIME ZONE 'India Standard Time' AS date)";
const isAdmin = req => normalizeRole(req.auth?.role) === 'ADMIN';
const isDriver = req => ['PARTNER','DELIVERYPARTNER'].includes(normalizeRole(req.auth?.role));
const denied = res => res.status(403).json({message:'Milk access denied.'});

// Scope the actual SELECT so reassignment takes effect immediately.
function readScope(req, request, booking) {
  if (isAdmin(req)) return '';
  const field = isDriver(req) ? 'mappedpartnerid' : 'userid';
  request.input('viewer', sql.VarChar, req.auth.userId);
  return ' AND EXISTS (SELECT 1 FROM tbl_dailymilkbooking b WHERE b.transid = ' +
    booking + ' AND b.' + field + ' = @viewer)';
}

router.use((req,res,next) => {
  if (!req.auth?.userId) return denied(res);
  res.set("Cache-Control", "no-store");
  if (isAdmin(req)) return next();
  const customer = normalizeRole(req.auth.role) === 'USER';
  if (req.method === 'GET' && req.path !== '/' && !/^\/DailyMilkAccountsDashboard\/?$/i.test(req.path) && (customer || isDriver(req))) return next();
  if (req.method === 'PUT' && customer && req.path === '/cancel-dates-and-extra-milk') return next();
  if (req.method === 'PUT' && isDriver(req) && req.path === '/') return next();
  return denied(res);
});

// GET all DailyMilkStatus
router.get('/', async (req, res, next) => {
  try {
    await poolConnect;
    const result = await pool.request()
      .query('SELECT * FROM tbl_dailymilkstatus;');
    res.json({ Response: result.recordset });
  } catch (err) {
    next(err);
  }
});

// GET dates for a booking
router.get('/Dates/:id', async (req, res, next) => {
  try {
    await poolConnect;
    const request = pool.request();
    const scope = readScope(req, request, "statusRows.dailymilkbookingid");
    const result = await request
      .input('transid', sql.VarChar, req.params.id)
      .query(`
        SELECT statusRows.*, statusTable.adjustedquantity
        FROM fn_daily_milk_status_with_grocery() AS statusRows
        LEFT JOIN tbl_dailymilkstatus AS statusTable
          ON statusTable.dailymilkbookingid = statusRows.dailymilkbookingid
         AND CONVERT(date, statusTable.[date]) = CONVERT(date, statusRows.[date])
        WHERE statusRows.dailymilkbookingid = @transid${scope}
        ORDER BY statusRows.[date];
      `);
    res.json({ Response: result.recordset });
  } catch (err) {
    next(err);
  }
});

router.get('/Dates_old/:id', async (req, res, next) => {
  try {
    await poolConnect;
    const request = pool.request();
    const scope = readScope(req, request, "tbl_dailymilkstatus.dailymilkbookingid");
    const result = await request
      .input('transid', sql.VarChar, req.params.id)
      .query(`
        SELECT 
          [date],
          quantity,
          cancelled,
          extra,
          amount,
          received,
          receivedtime,
          cans_returned
        FROM tbl_dailymilkstatus 
        WHERE dailymilkbookingid = @transid${scope};
      `);
    res.json({ Response: result.recordset });
  } catch (err) {
    next(err);
  }
});

router.get('/DailyMilkAccountsDashboard', async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    await poolConnect;
    const result = await pool.request().query(`
      SELECT a.*, b.paidamount AS booking_paidamount
      FROM fn_dailymilkaccountsdashboard() AS a
      LEFT JOIN tbl_dailymilkbooking AS b
        ON b.transid = a.dailymilkstatusid AND b.userid = a.userid
    `);
    const accounts = result.recordset.map(({ booking_paidamount, ...row }) => {
      // A historical paid flag can predate subsequent deliveries.
      const delivered = Math.round(Number(row.received_fullamount ??
        (row.received_quantity * row.price)) * 100);
      const paid = Math.round(Number(booking_paidamount) * 100);
      const known = booking_paidamount != null && paid >= 0 && delivered >= 0;
      return {
        ...row,
        paidamount: booking_paidamount,
        balanceamount: known ? Math.max(0, delivered - paid) / 100 : null,
        payment_status: known && delivered > 0 ? Number(paid >= delivered) : null,
      };
    });
    res.json({ Response: accounts });
  } catch (err) {
    next(err);
  }
});

router.get('/Dashboard', async (req, res, next) => {
  try {
    const role = normalizeRole(req.auth?.role);
    const partnerId = String(req.auth?.userId || '').trim();
    const admin = role === 'ADMIN';
    if (!admin && (!partnerId || !['PARTNER', 'DELIVERYPARTNER'].includes(role))) {
      return res.status(403).json({ message: 'Dashboard access denied.' });
    }
    res.set('Cache-Control', 'no-store');
    await poolConnect;

    let { from, to } = req.query;

    // Default → today if not provided
    const now = new Date();
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

    if (!from) from = today;
    if (!to) to = today;

    const request = pool.request();

    request.input("FromDate", sql.Date, from);
    request.input("ToDate", sql.Date, to);
    if (!admin) request.input("PartnerId", sql.VarChar, partnerId);

    const result = await request.query(`
      SELECT dashboard.*, booking.deliverytype AS booking_deliverytype,
             booking.mappedpartnerid AS booking_partnerid, booking.price AS booking_price,
             dailyStatus.adjustedquantity AS status_adjustedquantity
      FROM dbo.fn_DailyMilkDashboard(@FromDate, @ToDate) AS dashboard
      INNER JOIN tbl_dailymilkbooking AS booking
        ON booking.transid = dashboard.dailymilkbookingid AND booking.userid = dashboard.userid
      OUTER APPLY (
        SELECT TOP (1) statusRow.adjustedquantity
        FROM tbl_dailymilkstatus AS statusRow
        WHERE statusRow.dailymilkbookingid = booking.transid
          AND CONVERT(date, statusRow.[date]) = CONVERT(date, dashboard.[date])
        ORDER BY COALESCE(statusRow.lum, statusRow.rcm) DESC, statusRow.transid DESC
      ) AS dailyStatus
      ${admin ? '' : 'WHERE booking.mappedpartnerid = @PartnerId'}
    `);

    res.json({ Response: result.recordset.map(normalizeMilkDashboardRow) });

  } catch (err) {
    next(err);
  }
});

// GET by transid
router.get('/:id', async (req, res, next) => {
  try {
    await poolConnect;
    const request = pool.request();
    const scope = readScope(req, request, "tbl_dailymilkstatus.dailymilkbookingid");
    const result = await request
      .input('transid', sql.VarChar, req.params.id)
      .query(`SELECT * FROM tbl_dailymilkstatus WHERE transid = @transid${scope};`);
    res.json({ Response: result.recordset });
  } catch (err) {
    next(err);
  }
});

// CREATE one status row
router.post('/', async (req, res, next) => {
  try {
    const {
      dailymilkbookingid,
      date,            // 'YYYY-MM-DD'
      quantity,
      cancelled,
      extra,
      adjustedquantity,
      amount,
      received,
      receivedtime,    // datetime string
      cans_returned,   // NEW (optional)
      rcu
    } = req.body;

    if (!dailymilkbookingid || !date || quantity === undefined || amount === undefined || !rcu) {
      return res.status(400).json({
        message: "Missing required fields. Please provide dailymilkbookingid, date, quantity, amount and rcu."
      });
    }

    if (isNaN(parseFloat(quantity)) || isNaN(parseFloat(amount))) {
      return res.status(400).json({
        message: "Quantity and Amount must be valid numbers."
      });
    }

    await poolConnect;

    const result = await pool.request()
      .input('dailymilkbookingid', sql.NVarChar, dailymilkbookingid)
      .input('date', sql.Date, date)
      .input('quantity', sql.Decimal(18, 2), quantity)
      .input('cancelled', cancelled === undefined ? null : cancelled)
      .input('extra', extra === undefined ? null : sql.Decimal(18, 2), extra)
      .input('adjustedquantity', adjustedquantity === undefined ? null : sql.Decimal(18, 2), adjustedquantity)
      .input('amount', sql.Decimal(18, 2), amount)
      .input('received', received === undefined ? null : received)
      .input('receivedtime', receivedtime ? new Date(receivedtime) : null)
      .input('cans_returned', cans_returned === undefined ? null : sql.Int, cans_returned)
      .input('rcu', sql.NVarChar, rcu)
      .query(`
        INSERT INTO tbl_dailymilkstatus
          (dailymilkbookingid, [date], quantity, cancelled, extra, adjustedquantity, amount, received, receivedtime, cans_returned, rcu)
        OUTPUT INSERTED.*
        VALUES
          (@dailymilkbookingid, @date, @quantity, @cancelled, @extra, @adjustedquantity, @amount, @received, @receivedtime, @cans_returned, @rcu);
      `);

    res.status(201).json(result.recordset);

  } catch (err) {
    console.error("Error inserting daily milk status:", err);
    next(err);
  }
});

// Bulk cancel dates + apply extra/reduced milk
router.put('/cancel-dates-and-extra-milk', async (req, res, next) => {
  try {
    const { transid, dates, extramilk, reducedmilk } = req.body;

    if (!transid || typeof transid !== 'string') {
      return res.status(400).json({ message: 'Missing or invalid transid.' });
    }

    const datesProvided = Array.isArray(dates) && dates.length > 0;
    const extraProvided = Array.isArray(extramilk) && extramilk.length > 0;
    const reducedProvided = Array.isArray(reducedmilk) && reducedmilk.length > 0;

    if (!datesProvided && !extraProvided && !reducedProvided) {
      return res.status(400).json({ message: 'Provide at least one: dates[], extramilk[] or reducedmilk[].' });
    }

    const isDate = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
    const validDates = datesProvided ? [...new Set(dates.filter(isDate))] : [];

    let validExtraMilk = [];
    if (extraProvided) {
      validExtraMilk = extramilk.filter(
        (item) =>
          item &&
          typeof item.date === 'string' &&
          /^\d{4}-\d{2}-\d{2}$/.test(item.date) &&
          item.qty !== undefined &&
          Number.isFinite(Number(item.qty)) && item.qty !== null && item.qty !== "" && Number(item.qty) >= 0
      );
    }

    const validReducedMilk = reducedProvided
      ? reducedmilk.filter((item) => item && isDate(item.date) && item.qty !== undefined && Number.isFinite(Number(item.qty)))
      : [];

    if ((datesProvided && validDates.length !== new Set(dates).size) || (extraProvided && validExtraMilk.length !== extramilk.length) || (reducedProvided && validReducedMilk.length !== reducedmilk.length)) {
      return res.status(400).json({ message: 'One or more supplied date/quantity entries are invalid.' });
    }

    await poolConnect;
    const transaction = new sql.Transaction(pool);
    await transaction.begin();

    try {
      let cancelledCount = 0;
      let extraUpdatedCount = 0;
      let reducedUpdatedCount = 0;

      const bookingReq = new sql.Request(transaction);
      bookingReq.input('transid', sql.NVarChar, transid);
      bookingReq.input('owner', sql.VarChar, req.auth.userId);
      const bookingRes = await bookingReq.query(`
        SELECT TOP 1 transid FROM tbl_dailymilkbooking WITH (UPDLOCK,HOLDLOCK) WHERE transid = @transid ${isAdmin(req) ? '' : 'AND userid = @owner'};
      `);
      if (!bookingRes.recordset?.length) {
        throw Object.assign(new Error('Daily milk booking not found.'), { statusCode: 404 });
      }

      if (validDates.length > 0) {
        const dateParams = validDates.map((_, i) => `@d${i}`);
        const dateReq = new sql.Request(transaction);
        dateReq.input('transid', sql.NVarChar, transid);
        validDates.forEach((d, i) => dateReq.input(`d${i}`, sql.Date, d));

        const cancelSql = `
          UPDATE tbl_dailymilkstatus
          SET cancelled = 1, lum = DATEADD(MINUTE, 330, GETUTCDATE())
          WHERE dailymilkbookingid = @transid
            AND [date] IN (${dateParams.join(',')})
            AND [date] > CAST(SYSDATETIMEOFFSET() AT TIME ZONE 'India Standard Time' AS date)
            AND received IS NULL;
          SELECT @@ROWCOUNT AS affectedRows;
        `;
        const cancelRes = await dateReq.query(cancelSql);
        cancelledCount = cancelRes.recordset?.[0]?.affectedRows || 0;
        if (cancelledCount !== validDates.length) {
          throw Object.assign(new Error('Daily Milk cancellation is allowed only for future delivery dates.'), { statusCode: 409 });
        }

      }

      if (extraProvided) {
        for (const item of validExtraMilk) {
          const extraReq = new sql.Request(transaction);
          extraReq.input('transid', sql.NVarChar, transid);
          extraReq.input('date', sql.Date, item.date);
          extraReq.input('qty', sql.Decimal(10, 2), Number(item.qty));
          const resUpd = await extraReq.query(`
            UPDATE tbl_dailymilkstatus
            SET extra = @qty, lum = DATEADD(MINUTE, 330, GETUTCDATE())
            WHERE dailymilkbookingid = @transid AND [date] = @date AND [date] > ${today}
              AND cancelled IS NULL AND received IS NULL;
            SELECT @@ROWCOUNT AS affectedRows;
          `);
          extraUpdatedCount += resUpd.recordset?.[0]?.affectedRows || 0;
          if (!resUpd.recordset?.[0]?.affectedRows) {
            throw Object.assign(new Error(`Extra milk date cannot be updated: ${item.date}`), { statusCode: 400 });
          }
        }
      }

      if (reducedProvided) {
        for (const item of validReducedMilk) {
          const reduceReq = new sql.Request(transaction);
          reduceReq.input('transid', sql.NVarChar, transid);
          reduceReq.input('date', sql.Date, item.date);
          reduceReq.input('qty', sql.Decimal(10, 2), Number(item.qty));
          const reduceRes = await reduceReq.query(`
            UPDATE s
            SET adjustedquantity = @qty, lum = DATEADD(MINUTE, 330, GETUTCDATE())
            FROM tbl_dailymilkstatus s
            WHERE s.dailymilkbookingid = @transid
              AND s.[date] = @date AND s.[date] > ${today}
              AND s.cancelled IS NULL
              AND s.received IS NULL
              AND @qty > 0
              AND @qty < s.quantity;
            SELECT @@ROWCOUNT AS affectedRows;
          `);
          reducedUpdatedCount += reduceRes.recordset?.[0]?.affectedRows || 0;
          if (!reduceRes.recordset?.[0]?.affectedRows) {
            throw Object.assign(new Error(`Reduced milk quantity is invalid for date: ${item.date}`), { statusCode: 400 });
          }
        }
      }

      await transaction.commit();

      const parts = [];
      if (validDates.length > 0) parts.push(`${cancelledCount} date(s) cancelled`);
      if (extraProvided) parts.push(`${extraUpdatedCount} extra milk update(s)`);
      if (reducedProvided) parts.push(`${reducedUpdatedCount} reduced milk update(s)`);
      res.json({ message: `Success: ${parts.join(' and ')}.`, cancelledCount, extraUpdatedCount, reducedUpdatedCount });
    } catch (err) {
      await transaction.rollback();
      throw err;
    }
  } catch (err) {
    console.error('Error in cancel-dates-and-extra-milk:', err);
    if (err?.statusCode) {
      return res.status(err.statusCode).json({ message: err.message });
    }
    next(err);
  }
});

// UPDATE one status row
router.put('/', async (req, res, next) => {
  try {
    await poolConnect;

    const id = req.body.transid;
    if (!id) return res.status(400).json({ message: 'transid is required.' });

    if (!isAdmin(req)) {
      const cans = req.body.cans_returned ?? 0;
      if (req.body.received !== 1 || !Number.isSafeInteger(cans) || cans < 0 || cans > 2 ||
          Object.keys(req.body).some(k => !['transid','received','cans_returned','luu'].includes(k))) return denied(res);
      const result = await pool.request()
        .input('driver',sql.VarChar,req.auth.userId)
        .input('id',sql.NVarChar,id)
        .input('cans',sql.Int,cans)
        .query(`
          UPDATE s SET received=1, cans_returned=@cans, luu=@driver,
            receivedtime=DATEADD(MINUTE,330,GETUTCDATE()), lum=DATEADD(MINUTE,330,GETUTCDATE())
          FROM tbl_dailymilkstatus s JOIN tbl_dailymilkbooking b ON b.transid=s.dailymilkbookingid
          WHERE s.transid=@id AND b.mappedpartnerid=@driver AND b.status=1
            AND s.cancelled IS NULL AND ISNULL(s.received,0)=0 AND CONVERT(date,s.[date])=${today};
          SELECT @@ROWCOUNT AS affected;
        `);
      if (!result.recordset[0]?.affected) return res.status(409).json({message:'Delivery unavailable or already recorded. Refresh orders.'});
      return res.json({message:'Milk delivered successfully.'});
    }

    const allowedFields = [
      'dailymilkbookingid',
      'date',
      'quantity',
      'cancelled',
      'extra',
      'adjustedquantity',
      'amount',
      'received',
      'receivedtime',   // will be overridden if 'received' present
      'cans_returned',  // NEW
      'luu'
    ];

    const updates = [];
    const request = pool.request();
    request.input('transid', sql.NVarChar, id);

    allowedFields.forEach((f) => {
      if (req.body[f] !== undefined) {
        if (f === 'quantity' || f === 'extra' || f === 'adjustedquantity' || f === 'amount') {
          request.input(f, sql.Decimal(18, 2), req.body[f]);
          updates.push(`${f} = @${f}`);
        } else if (f === 'received') {
          request.input(f, sql.Int, req.body[f]);
          updates.push(`${f} = @${f}`);
        } else if (f === 'cans_returned') {
          request.input(f, sql.Int, req.body[f]);
          updates.push(`${f} = @${f}`);
        } else if (f === 'date') {
          request.input(f, sql.Date, req.body[f]);
          updates.push(`${f} = @${f}`);
        } else if (f === 'receivedtime') {
          request.input(f, sql.DateTime2, req.body[f]);
          updates.push(`${f} = @${f}`);
        } else if (f === 'luu' || f === 'dailymilkbookingid' || f === 'cancelled') {
          request.input(f, sql.NVarChar, req.body[f]);
          updates.push(`${f} = @${f}`);
        }
      }
    });

    // If 'received' is present, set 'receivedtime' to IST "now"
    if (req.body.received !== undefined) {
      const idx = updates.findIndex(s => s.startsWith('receivedtime ='));
      if (idx !== -1) updates.splice(idx, 1);
      updates.push(`receivedtime = CAST(SYSDATETIMEOFFSET() AT TIME ZONE 'India Standard Time' AS datetime2)`);
    }

    // Always bump LUM to IST "now"
    updates.push(`lum = CAST(SYSDATETIMEOFFSET() AT TIME ZONE 'India Standard Time' AS datetime2)`);

    if (updates.length === 0) {
      return res.status(400).json({ message: 'No valid fields provided to update.' });
    }

    const setClause = updates.join(', ');

    const result = await request.query(`
      UPDATE tbl_dailymilkstatus
      SET ${setClause}
      WHERE transid = @transid;

      SELECT @@ROWCOUNT AS affected;
    `);

   

    if (!result.recordset?.[0]?.affected) {
      return res.status(404).json({
        message: 'Daily milk status record not found with the provided transid.'
      });
    }

    res.json({ message: 'Daily milk status updated successfully.' });
  } catch (err) {
    console.error('Error updating daily milk status:', err);
    next(err);
  }
});

// DELETE by transid (fixed from bookingid)
router.delete('/', async (req, res, next) => {
  try {
    const id = req.body.bookingid;
    await poolConnect;
    const result = await pool.request()
      .input('bookingid', sql.VarChar, id)
      .query(`
        DELETE FROM tbl_dailymilkstatus
        WHERE bookingid = @bookingid;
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
