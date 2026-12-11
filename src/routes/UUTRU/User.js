// routes/User.js
const express = require("express");
const router = express.Router();
const { pool, poolConnect, sql } = require("../../config/db_uutru");

// Error messages
const ERROR_MESSAGES = {
  DB_CONNECTION: "Database connection error",
  USER_NOT_FOUND: "User not found",
  INVALID_DATA: "Invalid data provided",
  MISSING_ID: "User ID (transid) is required",
  SERVER_ERROR: "Internal server error",
  NO_DATA: "No data provided",
  NO_FIELDS: "No fields provided to update",
  DELETE_FAILED: "Failed to delete user",
  LOGIN_INFO_NOT_FOUND: "Login information not found"
};

// Field type definitions
const FIELD_TYPES = {
  transid: { type: sql.NVarChar, maxLength: 50 },
  Name: { type: sql.NVarChar, maxLength: 100 },
  DOB: { type: sql.DateTime },
  Profile: { type: sql.NVarChar, maxLength: 255 },
  Address: { type: sql.NVarChar, maxLength: 255 },
  Mobile: { type: sql.NVarChar, maxLength: 20 },
  UserType: { type: sql.NVarChar, maxLength: 50 },
  Status: { type: sql.Int },
  rcu: { type: sql.NVarChar, maxLength: 100 },
  luu: { type: sql.NVarChar, maxLength: 100 },
  rcm: { type: sql.DateTime },
  lum: { type: sql.DateTime },
  username: { type: sql.NVarChar, maxLength: 50 },
  password: { type: sql.NVarChar, maxLength: 255 }
};

// Fields allowed for insert operation
const INSERT_FIELDS = [
  "Name",
  "DOB",
  "Profile",
  "Address",
  "Mobile",
  "UserType",
  "Status",
  "rcu"
];

// Fields allowed for update operation
const UPDATE_FIELDS = [
  "Name",
  "DOB",
  "Profile",
  "Address",
  "Mobile",
  "UserType",
  "Status",
  "luu"
];

// Helper function to validate and convert input values
const prepareInputValue = (fieldName, value) => {
  const fieldType = FIELD_TYPES[fieldName];
  
  if (value === null || value === undefined || value === '') {
    return null;
  }

  // Convert numeric fields
  if (fieldType.type.name === 'Int') {
    if (typeof value === 'string') {
      const numValue = parseInt(value);
      return isNaN(numValue) ? null : numValue;
    }
    return value;
  }

  // Convert date fields
  if (fieldType.type.name === 'DateTime') {
    return new Date(value);
  }

  // Trim string fields
  if (typeof value === 'string') {
    return value.trim();
  }

  return value;
};

// GET all users with login info
router.get("/Login-Report", async (req, res) => {
  try {
    await poolConnect;
    const result = await pool.request()
      .query(`
        select b.name,username,password,a.usertype,a.mobile,lastloginat,failedattempts,islocked,isdeleted,a.rcu,a.rcm from tbl_login a inner join tbl_users b on a.userid	=b.transid order by name
      `);

    res.json({ 
      success: true,
      data: result.recordset,
      count: result.recordset.length
    });

  } catch (err) {
    console.error("Error fetching users:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.SERVER_ERROR,
      error: err.message
    });
  }
});


router.get("/", async (req, res) => {
  try {
    await poolConnect;
    const result = await pool.request()
      .query(`
        SELECT 
          u.*, 
          (SELECT TOP 1 username FROM tbl_login WHERE userid = u.transid) AS username,
          (SELECT TOP 1 password FROM tbl_login WHERE userid = u.transid) AS password
        FROM tbl_users u;
      `);

    res.json({ 
      success: true,
      data: result.recordset,
      count: result.recordset.length
    });

  } catch (err) {
    console.error("Error fetching users:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.SERVER_ERROR,
      error: err.message
    });
  }
});



// GET one user by transid with login info
router.get("/:id", async (req, res) => {
  try {
    const transid = req.params.id;
    
    if (!transid || !transid.trim()) {
      return res.status(400).json({ 
        success: false,
        message: ERROR_MESSAGES.MISSING_ID
      });
    }

    await poolConnect;
    const result = await pool.request()
      .input("transid", FIELD_TYPES.transid.type, transid)
      .query(`
        SELECT 
          u.*, 
          (SELECT TOP 1 username FROM tbl_login WHERE userid = u.transid) AS username,
          (SELECT TOP 1 password FROM tbl_login WHERE userid = u.transid) AS password
        FROM tbl_users u
        WHERE u.transid = @transid;
      `);

    if (result.recordset.length === 0) {
      return res.status(404).json({ 
        success: false,
        message: ERROR_MESSAGES.USER_NOT_FOUND,
        requestedId: transid
      });
    }

    res.json({ 
      success: true,
      data: result.recordset
    });

  } catch (err) {
    console.error("Error fetching user by ID:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.SERVER_ERROR,
      error: err.message
    });
  }
});

// CREATE a new user
router.post("/", async (req, res) => {
  try {
    const data = req.body;
    
    if (!data || Object.keys(data).length === 0) {
      return res.status(400).json({ 
        success: false,
        message: ERROR_MESSAGES.NO_DATA
      });
    }

    const cols = [];
    const params = [];
    const request = pool.request();

    INSERT_FIELDS.forEach((f) => {
      if (data[f] != null) {
        const preparedValue = prepareInputValue(f, data[f]);
        if (preparedValue !== null) {
          cols.push(f);
          params.push(`@${f}`);
          request.input(f, FIELD_TYPES[f].type, preparedValue);
        }
      }
    });

    if (cols.length === 0) {
      return res.status(400).json({ 
        success: false,
        message: ERROR_MESSAGES.NO_DATA
      });
    }

    const columnStr = cols.join(", ");
    const valueStr = params.join(", ");

    await poolConnect;
    const result = await request.query(`
      INSERT INTO tbl_users (${columnStr})
      OUTPUT INSERTED.*
      VALUES (${valueStr});
    `);

    if (!result.recordset || result.recordset.length === 0) {
      throw new Error("Failed to create user");
    }

    const newUser = result.recordset[0];

    res.status(201).json({
      success: true,
      message: "User created successfully",
      data: newUser
    });

  } catch (err) {
    console.error("Error creating user:", err);
    
    if (err.number === 2627) { // SQL Server duplicate key error
      return res.status(409).json({
        success: false,
        message: "User with this ID already exists",
        error: err.message
      });
    }

    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.SERVER_ERROR,
      error: err.message
    });
  }
});

// UPDATE a user by transid
router.put("/", async (req, res) => {
  try {
    const data = req.body;
    
    if (!data || Object.keys(data).length === 0) {
      return res.status(400).json({ 
        success: false,
        message: ERROR_MESSAGES.NO_DATA
      });
    }

    const transid = data.transid;
    if (!transid || !transid.trim()) {
      return res.status(400).json({ 
        success: false,
        message: ERROR_MESSAGES.MISSING_ID
      });
    }

    const updates = [];
    const request = pool.request();
    request.input("transid", FIELD_TYPES.transid.type, transid);

    UPDATE_FIELDS.forEach((f) => {
      if (data[f] != null) {
        const preparedValue = prepareInputValue(f, data[f]);
        if (preparedValue !== null) {
          updates.push(`${f} = @${f}`);
          request.input(f, FIELD_TYPES[f].type, preparedValue);
        }
      }
    });

    // Always bump last-modified timestamp
    updates.push("lum = DATEADD(MINUTE, 330, GETUTCDATE())");

    if (updates.length <= 1) {
      return res.status(400).json({ 
        success: false,
        message: ERROR_MESSAGES.NO_FIELDS
      });
    }

    const setClause = updates.join(", ");

    await poolConnect;
    const result = await request.query(`
      UPDATE tbl_users
      SET ${setClause}
      WHERE transid = @transid;
      SELECT @@ROWCOUNT AS affected;
    `);

    if (result.recordset[0].affected === 0) {
      return res.status(404).json({ 
        success: false,
        message: ERROR_MESSAGES.USER_NOT_FOUND,
        requestedId: transid
      });
    }

    res.json({ 
      success: true,
      message: "User updated successfully",
      updatedId: transid
    });

  } catch (err) {
    console.error("Error updating user:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.SERVER_ERROR,
      error: err.message
    });
  }
});

// DELETE a user by transid
router.delete("/", async (req, res) => {
  try {
    const { transid } = req.body;
    
    if (!transid || !transid.trim()) {
      return res.status(400).json({ 
        success: false,
        message: ERROR_MESSAGES.MISSING_ID
      });
    }

    await poolConnect;
    const result = await pool.request()
      .input("transid", FIELD_TYPES.transid.type, transid)
      .query(`
        DELETE FROM tbl_users
        WHERE transid = @transid;
        SELECT @@ROWCOUNT AS affected;
      `);

    if (result.recordset[0].affected === 0) {
      return res.status(404).json({ 
        success: false,
        message: ERROR_MESSAGES.USER_NOT_FOUND,
        requestedId: transid
      });
    }

    res.json({ 
      success: true,
      message: "User deleted successfully",
      deletedId: transid
    });

  } catch (err) {
    console.error("Error deleting user:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.DELETE_FAILED,
      error: err.message
    });
  }
});

module.exports = router;