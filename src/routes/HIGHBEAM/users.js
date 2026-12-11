const express = require("express");
const router = express.Router();
const dbPool = require("../../config/db_mysql_highbeam");

/* Create table */
router.get("/createtable", async (req, res) => {
  try {
    await dbPool.query(`
   CREATE TABLE IF NOT EXISTS Users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(100) NOT NULL,
  email VARCHAR(150) UNIQUE NOT NULL,
  password VARCHAR(255) NOT NULL,
  mode VARCHAR(20) DEFAULT 'AUTO',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  override_until DATETIME NULL,
  manual_started_at  DATETIME NULL,
  manual_ended_at DATETIME NULL
);
    `);
    res.send(" Users table created");
  } catch (err) {
    res.status(500).send(err.message);
  }
});

router.post("/", async (req, res) => {
  try {

    const { username, email, password } = req.body;

    //  Check required fields
    if (!username || !email || !password) {
      return res.status(400).json({
        error: "All fields are required"
      });
    }

    //  Check if email and password are same
    if (email === password) {
      return res.status(400).json({
        error: "Email and password cannot be the same"
      });
    }

    //  Optional: check if email already exists
    const [existingUser] = await dbPool.query(
      "SELECT id FROM Users WHERE email = ?",
      [email]
    );

    if (existingUser.length > 0) {
      return res.status(400).json({
        error: "Email already registered"
      });
    }

    //  Insert user
    const [result] = await dbPool.query(
      "INSERT INTO Users (username, email, password) VALUES (?, ?, ?)",
      [username, email, password]
    );

    res.json({
      message: "User registered successfully",
      user_id: result.insertId
    });

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});


 

module.exports = router;