// routes/API/DEARBASKET/DailyMilkOrders.js
const express = require('express');
const router  = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_dearbasket');

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Strictly parse a YYYY-MM-DD string into a local-noon Date.
// Returns null for anything that is not a real calendar date.
const parseIsoDate = (value) => {
  const text = String(value ?? '').trim();
  if (!ISO_DATE_RE.test(text)) return null;

  const [year, month, day] = text.split('-').map(Number);
  const date = new Date(year, month - 1, day, 12, 0, 0, 0);

  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }

  return date;
};

router.post('/', async (req, res, next) => {
  try {
    await poolConnect; // Ensure the pool is connected

    const startDate = parseIsoDate(req.body.startDate);
    const endDate = parseIsoDate(req.body.endDate);

    if (!startDate || !endDate) {
      return res.status(400).json({
        error: "startDate and endDate are required in YYYY-MM-DD format.",
      });
    }

    if (startDate > endDate) {
      return res.status(400).json({ error: "startDate cannot be after endDate." });
    }

    // Values are bound parameters; no request data is interpolated into SQL.
    const result = await pool.request()
      .input("startDate", sql.Date, startDate)
      .input("endDate", sql.Date, endDate)
      .query("SELECT * FROM dbo.GetCompleteMilkOrdersByDateRange(@startDate, @endDate)");

    res.json({ Response: result.recordset });
  } catch (err) {
    console.error("Database query error:", err);
    next(err); // Pass the error to the next middleware (e.g., an error handler)
  }
});


module.exports = router;