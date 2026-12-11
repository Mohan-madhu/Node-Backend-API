const express = require("express");
const router = express.Router();
const dbPool = require("../../config/db_mysql_highbeam");

router.post("/", async (req, res) => {
  try {
    const { user_id } = req.body;

    if (!user_id) {
      return res.status(400).json({ error: "user_id required" });
    }

    const now = new Date();
    const cooldownTime = new Date(Date.now() + 2 * 60 * 1000);

    await dbPool.query(
      `UPDATE Users 
       SET mode = 'MANUAL',
           manual_started_at = ?,
           override_until = ?,
           manual_ended_at = NULL
       WHERE id = ?`,
      [now, cooldownTime, user_id]
    );

    res.json({
      message: "Manual override activated",
      manual_started_at: now,
      override_until: cooldownTime
    });

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;