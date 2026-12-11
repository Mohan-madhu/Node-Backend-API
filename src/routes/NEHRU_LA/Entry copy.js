// routes/API/NASC/LateAttendanceLogs.js
const express = require('express');
const router = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_nasc_late_attendance');

/**
 * Helper: safely convert incoming date string (YYYY-MM-DD expected)
 */
function isValidISODate(d) {
  return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
}

/**
 * =========================
 * CRUD
 * =========================
 */

// GET all logs (optional pagination)
router.get('/', async (req, res, next) => {
  try {
    await poolConnect;

    const page = parseInt(req.query.page ?? '1', 10);
    const limit = parseInt(req.query.limit ?? '200', 10);
    const offset = (page - 1) * limit;

    // MSSQL pagination using OFFSET/FETCH
    const result = await pool.request()
      .input('offset', sql.Int, offset)
      .input('limit', sql.Int, limit)
      .query(`
        SELECT *
        FROM tbl_student_late_attn_logs
        ORDER BY TRY_CONVERT(date, [date]) DESC, rcm DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;
      `);

    res.json({ Response: result.recordset, page, limit });
  } catch (err) {
    next(err);
  }
});

// GET by transid
router.get('/:id', async (req, res, next) => {
  try {
    await poolConnect;

    const result = await pool.request()
      .input('transid', sql.VarChar(sql.MAX), req.params.id)
      .query(`
        SELECT *
        FROM tbl_student_late_attn_logs
        WHERE transid = @transid;
      `);

    res.json({ Response: result.recordset });
  } catch (err) {
    next(err);
  }
});

// GET by student admission number
router.get('/student/:admissionNo', async (req, res, next) => {
  try {
    await poolConnect;

    const result = await pool.request()
      .input('studentadmissionnumber', sql.VarChar(sql.MAX), req.params.admissionNo)
      .query(`
        SELECT *
        FROM tbl_student_late_attn_logs
        WHERE studentadmissionnumber = @studentadmissionnumber
        ORDER BY TRY_CONVERT(date, [date]) DESC, rcm DESC;
      `);

    res.json({ Response: result.recordset });
  } catch (err) {
    next(err);
  }
});

// CREATE log
router.post('/', async (req, res, next) => {
  try {
    const {
      studentadmissionnumber,
      date, // optional, expects YYYY-MM-DD
      rcu,
      luu,
      lum // optional datetime
    } = req.body;

    if (!studentadmissionnumber) {
      return res.status(400).json({ message: 'studentadmissionnumber is required' });
    }

    if (date != null && !isValidISODate(date)) {
      return res.status(400).json({ message: 'date must be YYYY-MM-DD' });
    }

    await poolConnect;

    const request = pool.request()
      .input('studentadmissionnumber', sql.VarChar(sql.MAX), studentadmissionnumber)
      .input('date', sql.VarChar(sql.MAX), date ?? null)  // table column is varchar
      .input('rcu', sql.VarChar(sql.MAX), rcu ?? null)
      .input('luu', sql.VarChar(sql.MAX), luu ?? null)
      .input('lum', sql.DateTime, lum ?? null);

    // Note: your table has defaults for transid (newid()), date, rcm
    // If date is null, DB default will apply.
    const result = await request.query(`
      INSERT INTO tbl_student_late_attn_logs
        (studentadmissionnumber, [date], rcu, luu, lum)
      OUTPUT INSERTED.*
      VALUES
        (@studentadmissionnumber, COALESCE(@date, CONVERT(varchar(10), CONVERT(date, GETDATE()), 120)), @rcu, @luu, @lum);
    `);

    res.status(201).json({ Response: result.recordset[0] });
  } catch (err) {
    next(err);
  }
});

// UPDATE log (by transid in body)
router.put('/', async (req, res, next) => {
  try {
    const { transid } = req.body;
    if (!transid) return res.status(400).json({ message: 'transid required' });

    const allowed = ['studentadmissionnumber', 'date', 'rcu', 'luu', 'lum'];
    const updates = [];
    const request = pool.request().input('transid', sql.VarChar(sql.MAX), transid);

    for (const f of allowed) {
      if (req.body[f] != null) {
        updates.push(`${f === 'date' ? '[date]' : f} = @${f}`);

        let type = sql.VarChar(sql.MAX);
        if (f === 'lum') type = sql.DateTime;

        if (f === 'date' && !isValidISODate(req.body.date)) {
          return res.status(400).json({ message: 'date must be YYYY-MM-DD' });
        }

        request.input(f, type, req.body[f]);
      }
    }

    if (updates.length === 0) {
      return res.status(400).json({ message: 'No fields provided to update' });
    }

    await poolConnect;

    const result = await request.query(`
      UPDATE tbl_student_late_attn_logs
      SET ${updates.join(', ')}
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

// DELETE log (hard delete by transid in body)
router.delete('/', async (req, res, next) => {
  try {
    const { transid } = req.body;
    if (!transid) return res.status(400).json({ message: 'transid required' });

    await poolConnect;

    const result = await pool.request()
      .input('transid', sql.VarChar(sql.MAX), transid)
      .query(`
        DELETE FROM tbl_student_late_attn_logs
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


router.delete('/all', async (req, res, next) => {
  try {
  
    await poolConnect;

    const result = await pool.request()
    
      .query(`
       DELETE FROM tbl_student_late_attn_logs
        

        SELECT @@ROWCOUNT AS affected;
      `);

    if (result.recordset[0].affected === 0) {
      return res.status(404).json({ message: 'Not found' });
    }

    res.json({ message: 'All Datas Deleted successfully' });
  } catch (err) {
    next(err);
  }
});

/**
 * =========================
 * FILTERS
 * =========================
 */

// GET logs for a specific date
// /filter/date/2026-01-02
router.get('/filter/date/:date', async (req, res, next) => {
  try {
    const { date } = req.params;
    if (!isValidISODate(date)) return res.status(400).json({ message: 'date must be YYYY-MM-DD' });

    await poolConnect;

    const result = await pool.request()
      .input('date', sql.Date, date)
      .query(`
        SELECT *
        FROM tbl_student_late_attn_logs
        WHERE TRY_CONVERT(date, [date]) = @date
        ORDER BY rcm DESC;
      `);

    res.json({ Response: result.recordset });
  } catch (err) {
    next(err);
  }
});

// GET logs in a date range
// /filter/range?start=2026-01-01&end=2026-01-31
router.get('/filter/range', async (req, res, next) => {
  try {
    const { start, end } = req.query;

    if (!isValidISODate(start) || !isValidISODate(end)) {
      return res.status(400).json({ message: 'start and end must be YYYY-MM-DD' });
    }

    await poolConnect;

    const result = await pool.request()
      .input('start', sql.Date, start)
      .input('end', sql.Date, end)
      .query(`
        SELECT *
        FROM tbl_student_late_attn_logs
        WHERE TRY_CONVERT(date, [date]) BETWEEN @start AND @end
        ORDER BY TRY_CONVERT(date, [date]) DESC, rcm DESC;
      `);

    res.json({ Response: result.recordset });
  } catch (err) {
    next(err);
  }
});

/**
 * =========================
 * REPORTS / GROUPING
 * =========================
 */

// Student grouping (count late logs per student)
// /stats/by-student?start=2026-01-01&end=2026-01-31
router.get('/stats/by-student', async (req, res, next) => {
  try {
    const { start, end } = req.query;

    await poolConnect;

    const request = pool.request();
    let where = `WHERE 1=1`;

    if (start && end) {
      if (!isValidISODate(start) || !isValidISODate(end)) {
        return res.status(400).json({ message: 'start and end must be YYYY-MM-DD' });
      }
      request.input('start', sql.Date, start);
      request.input('end', sql.Date, end);
      where += ` AND TRY_CONVERT(date, [date]) BETWEEN @start AND @end`;
    }

    const result = await request.query(`
      SELECT
        studentadmissionnumber,
        COUNT(*) AS lateCount
      FROM tbl_student_late_attn_logs
      ${where}
      GROUP BY studentadmissionnumber
      ORDER BY lateCount DESC;
    `);

    res.json({ Response: result.recordset });
  } catch (err) {
    next(err);
  }
});

// Month-wise grouping (count per month for a year)
// /stats/by-month?year=2026
router.get('/stats/by-month', async (req, res, next) => {
  try {
    const year = parseInt(req.query.year ?? '', 10);
    if (!year || year < 2000 || year > 2100) {
      return res.status(400).json({ message: 'year is required (e.g., 2026)' });
    }

    await poolConnect;

    const result = await pool.request()
      .input('year', sql.Int, year)
      .query(`
        SELECT
          DATENAME(month, DATEFROMPARTS(@year, MONTH(TRY_CONVERT(date, [date])), 1)) AS monthName,
          MONTH(TRY_CONVERT(date, [date])) AS monthNumber,
          COUNT(*) AS lateCount
        FROM tbl_student_late_attn_logs
        WHERE YEAR(TRY_CONVERT(date, [date])) = @year
        GROUP BY MONTH(TRY_CONVERT(date, [date]))
        ORDER BY monthNumber;
      `);

    res.json({ Response: result.recordset });
  } catch (err) {
    next(err);
  }
});

// Student + month grouping (optional)
// /stats/by-student-month?year=2026&month=1
router.get('/stats/by-student-month', async (req, res, next) => {
  try {
    const year = parseInt(req.query.year ?? '', 10);
    const month = parseInt(req.query.month ?? '', 10);

    if (!year || year < 2000 || year > 2100) {
      return res.status(400).json({ message: 'year is required (e.g., 2026)' });
    }
    if (!month || month < 1 || month > 12) {
      return res.status(400).json({ message: 'month is required (1-12)' });
    }

    await poolConnect;

    const result = await pool.request()
      .input('year', sql.Int, year)
      .input('month', sql.Int, month)
      .query(`
        SELECT
          studentadmissionnumber,
          COUNT(*) AS lateCount
        FROM tbl_student_late_attn_logs
        WHERE YEAR(TRY_CONVERT(date, [date])) = @year
          AND MONTH(TRY_CONVERT(date, [date])) = @month
        GROUP BY studentadmissionnumber
        ORDER BY lateCount DESC;
      `);

    res.json({ Response: result.recordset });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
