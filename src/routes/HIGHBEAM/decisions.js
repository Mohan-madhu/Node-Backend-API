const express = require("express");
const router = express.Router();
const dbPool = require("../../config/db_mysql_highbeam");

/* Create table */
router.get("/createtable", async (req, res) => {
  try {
    await dbPool.query(`
     CREATE TABLE IF NOT EXISTS Decisions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  latitude DECIMAL(10,8) NOT NULL,
  longitude DECIMAL(11,8) NOT NULL,
  location_type VARCHAR(100),
  beam_suggested ENUM('HIGH', 'LOW') NOT NULL,
  api_response TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

  FOREIGN KEY (user_id) REFERENCES Users(id) ON DELETE CASCADE
);
    `);

    res.send(" Decision table created");
  } catch (err) {
    res.status(500).send(err.message);
  }
});

router.post("/", async (req, res) => {
  try {
    const { user_id, latitude, longitude, location_type, beam_suggested, api_response } = req.body;

    const [result] = await dbPool.query(
      `INSERT INTO Decisions 
      (user_id, latitude, longitude, location_type, beam_suggested, api_response)
      VALUES (?, ?, ?, ?, ?, ?)`,
      [user_id, latitude, longitude, location_type, beam_suggested, api_response]
    );

    res.json({
      message: "Decision stored successfully",
      decision_id: result.insertId
    });

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;