const express = require("express");
const router = express.Router();
const dbPool = require("../../config/db_mysql_highbeam");


/* CREATE LoginSessions TABLE */
router.get("/createtable", async (req, res) => {
  try {

    await dbPool.query(`
      CREATE TABLE IF NOT EXISTS LoginSessions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        login_time DATETIME NOT NULL,
        logout_time DATETIME NULL,
        FOREIGN KEY (user_id) REFERENCES Users(id) ON DELETE CASCADE
      );
    `);

    res.send("LoginSessions table created successfully");

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});


/*  LOGIN ROUTE */
router.post("/", async (req, res) => {
  try {

    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        error: "Email and password required"
      });
    }

    //  Check if email exists
    const [users] = await dbPool.query(
      "SELECT * FROM Users WHERE email = ?",
      [email]
    );

    if (users.length === 0) {
      return res.status(400).json({
        error: "Email does not exist"
      });
    }

    const user = users[0];

    //  Check password
    if (user.password !== password) {
      return res.status(400).json({
        error: "Incorrect password"
      });
    }

    //  Insert login session
    await dbPool.query(
      `INSERT INTO LoginSessions (user_id, login_time)
       VALUES (?, NOW())`,
      [user.id]
    );

    res.json({
      message: "Login successful",
      user_id: user.id,
      username: user.username
    });

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});


/*  LOGOUT ROUTE */
router.post("/logout", async (req, res) => {
  try {

    const { user_id } = req.body;

    if (!user_id) {
      return res.status(400).json({
        error: "user_id required"
      });
    }

    //  Update latest active session
    await dbPool.query(
      `UPDATE LoginSessions
       SET logout_time = NOW()
       WHERE user_id = ?
       AND logout_time IS NULL`,
      [user_id]
    );

    res.json({
      message: "Logout successful"
    });

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});


module.exports = router;