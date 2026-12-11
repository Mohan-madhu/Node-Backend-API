// routes/Client.js
const express = require("express");
const router = express.Router();
const { pool, poolConnect, sql } = require("../../config/db_uutru");

// Error messages
const ERROR_MESSAGES = {
  DB_CONNECTION: "Database connection error",
  CLIENT_NOT_FOUND: "Client not found",
  INVALID_DATA: "Invalid data provided",
  MISSING_ID: "Client ID (transid) is required",
  SERVER_ERROR: "Internal server error",
  NO_DATA: "No data provided",
  NO_FIELDS: "No fields provided to update",
  DELETE_FAILED: "Failed to delete client"
};

// Field type definitions
const FIELD_TYPES = {
  // String fields
  transid: { type: sql.NVarChar, maxLength: 50 },
  name: { type: sql.NVarChar, maxLength: 100 },
  profile: { type: sql.NVarChar, maxLength: 255 },
  address: { type: sql.NVarChar, maxLength: 255 },
  mobile: { type: sql.NVarChar, maxLength: 20 },
  email: { type: sql.NVarChar, maxLength: 100 },
  referredby: { type: sql.NVarChar, maxLength: 100 },
  rcu: { type: sql.NVarChar, maxLength: 100 },
  luu: { type: sql.NVarChar, maxLength: 100 },
  
  // Numeric fields
  depositcans: { type: sql.Int },
  depositamount: { type: sql.Decimal(10, 2) },
  amountpaid: { type: sql.Decimal(10, 2) },
  totalamount: { type: sql.Decimal(10, 2) },
  amountpending: { type: sql.Decimal(10, 2) },
  damagedcans: { type: sql.Int },
  damagedamount: { type: sql.Decimal(10, 2) },
  missingcans: { type: sql.Int },
  missingamount: { type: sql.Decimal(10, 2) },
  cans: { type: sql.Int },
  
  // Date fields
  dob: { type: sql.DateTime },
  rcm: { type: sql.DateTime },
  lum: { type: sql.DateTime },
  
  // Status field
  status: { type: sql.Int }
};

// Fields allowed for insert operation
const INSERT_FIELDS = [
"transid",
  "name",
  "dob",
  "profile",
  "address",
  "mobile",
  "email",
  "depositcans",
  "depositamount",
  "referredby",
 
  "status",
  "rcu"
];

// Fields allowed for update operation
const UPDATE_FIELDS = [
  "name",
  "dob",
  "profile",
  "address",
  "mobile",
  "email",
  "depositcans",
  "depositamount",
  "referredby",
  "amountpaid",
  "totalamount",
  "damagedcans",
  "damagedamount",
  "missingcans",
  "missingamount",
  "cans",
  "status",
  "luu"
];

// Helper function to validate and convert input values
const prepareInputValue = (fieldName, value) => {
  const fieldType = FIELD_TYPES[fieldName];
  
  if (value === null || value === undefined || value === '') {
    return null;
  }

  // Convert numeric fields
  if (fieldType.type.name === 'Int' || fieldType.type.name === 'Decimal') {
    if (typeof value === 'string') {
      const numValue = parseFloat(value);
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

// GET all clients or single client by query param
router.get("/", async (req, res) => {
  try {
    await poolConnect;
    
    const clientId = req.query.id;
    let query;
    const request = pool.request();

    if (clientId) {
      if (!clientId.trim()) {
        return res.status(400).json({ 
          success: false,
          message: ERROR_MESSAGES.INVALID_DATA,
          details: "Client ID cannot be empty"
        });
      }
      
      query = `SELECT * FROM tbl_clients WHERE transid = @clientId;`;
      request.input("clientId", FIELD_TYPES.transid.type, clientId);
    } else {
      query = "SELECT * FROM tbl_clients;";
    }

    const result = await request.query(query);

    if (clientId && result.recordset.length === 0) {
      return res.status(404).json({ 
        success: false,
        message: ERROR_MESSAGES.CLIENT_NOT_FOUND,
        requestedId: clientId
      });
    }

    res.json({ 
      success: true,
      data: result.recordset,
      count: result.recordset.length
    });

  } catch (err) {
    console.error("Error fetching client data:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.SERVER_ERROR,
      error: err.message
    });
  }
});

// GET client by transid in URL path
router.get("/:id", async (req, res) => {
  try {
    const clientId = req.params.id;
    
    if (!clientId || !clientId.trim()) {
      return res.status(400).json({ 
        success: false,
        message: ERROR_MESSAGES.INVALID_DATA,
        details: "Client ID cannot be empty"
      });
    }

    await poolConnect;
    const result = await pool
      .request()
      .input("transid", FIELD_TYPES.transid.type, clientId)
      .query("SELECT * FROM tbl_clients WHERE transid = @transid;");

    if (result.recordset.length === 0) {
      return res.status(404).json({ 
        success: false,
        message: ERROR_MESSAGES.CLIENT_NOT_FOUND,
        requestedId: clientId
      });
    }

    res.json({ 
      success: true,
      data: result.recordset
    });

  } catch (err) {
    console.error("Error fetching client by ID:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.SERVER_ERROR,
      error: err.message
    });
  }
});

// CREATE client
router.post("/", async (req, res) => {
  try {
    const data = req.body;
    
    if (!data || Object.keys(data).length === 0) {
      return res.status(400).json({ 
        success: false,
        message: ERROR_MESSAGES.NO_DATA
      });
    }

    // Required fields validation
    if (!data.transid || !data.transid.trim()) {
      return res.status(400).json({ 
        success: false,
        message: ERROR_MESSAGES.INVALID_DATA,
        details: "Client ID (transid) is required"
      });
    }

    const cols = [];
    const vals = [];
    const request = pool.request();

    INSERT_FIELDS.forEach((f) => {
      if (data[f] != null) {
        const preparedValue = prepareInputValue(f, data[f]);
        if (preparedValue !== null) {
          cols.push(f);
          vals.push(`@${f}`);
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
    const valueStr = vals.join(", ");

    await poolConnect;
    const result = await request.query(`
      INSERT INTO tbl_clients (${columnStr})
      OUTPUT INSERTED.*
      VALUES (${valueStr});
    `);

    if (!result.recordset || result.recordset.length === 0) {
      throw new Error("Failed to create client");
    }

    res.status(201).json({
      success: true,
      message: "Client created successfully",
      data: result.recordset
    });

  } catch (err) {
    console.error("Error creating client:", err);
    
    if (err.number === 2627) { // SQL Server duplicate key error
      return res.status(409).json({
        success: false,
        message: "Client with this ID already exists",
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

// UPDATE client by transid
router.put("/", async (req, res) => {
  try {
    const data = req.body;
    
    if (!data || Object.keys(data).length === 0) {
      return res.status(400).json({ 
        success: false,
        message: ERROR_MESSAGES.NO_DATA
      });
    }

    const id = data.transid;
    if (!id || !id.trim()) {
      return res.status(400).json({ 
        success: false,
        message: ERROR_MESSAGES.MISSING_ID
      });
    }

    const updates = [];
    const request = pool.request();

    request.input("transid", FIELD_TYPES.transid.type, id);

    UPDATE_FIELDS.forEach((f) => {
      if (data[f] != null) {
        const preparedValue = prepareInputValue(f, data[f]);
        if (preparedValue !== null) {
          updates.push(`${f} = @${f}`);
          request.input(f, FIELD_TYPES[f].type, preparedValue);
        }
      }
    });

    // always bump the "last-modified" timestamp
    updates.push("lum = DATEADD(MINUTE, 330, GETUTCDATE())");

    // if only lum was added, no real fields to update
    if (updates.length === 1) {
      return res.status(400).json({ 
        success: false,
        message: ERROR_MESSAGES.NO_FIELDS
      });
    }

    const setClause = updates.join(", ");

    await poolConnect;
    const result = await request.query(`
      UPDATE tbl_clients
      SET ${setClause}
      WHERE transid = @transid;
      SELECT @@ROWCOUNT AS affected;
    `);

    if (result.recordset[0].affected === 0) {
      return res.status(404).json({ 
        success: false,
        message: ERROR_MESSAGES.CLIENT_NOT_FOUND,
        requestedId: id
      });
    }

    res.json({ 
      success: true,
      message: "Client updated successfully",
      updatedId: id
    });

  } catch (err) {
    console.error("Error updating client:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.SERVER_ERROR,
      error: err.message
    });
  }
});

// DELETE client by transid
router.delete("/", async (req, res) => {
  try {
    const id = req.body.transid;
    
    if (!id || !id.trim()) {
      return res.status(400).json({ 
        success: false,
        message: ERROR_MESSAGES.MISSING_ID
      });
    }

    await poolConnect;
    const result = await pool.request()
      .input("transid", FIELD_TYPES.transid.type, id)
      .query(`
        DELETE FROM tbl_clients
        WHERE transid = @transid;
        SELECT @@ROWCOUNT AS affected;
      `);

    if (result.recordset[0].affected === 0) {
      return res.status(404).json({ 
        success: false,
        message: ERROR_MESSAGES.CLIENT_NOT_FOUND,
        requestedId: id
      });
    }

    res.json({ 
      success: true,
      message: "Client deleted successfully",
      deletedId: id
    });

  } catch (err) {
    console.error("Error deleting client:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.DELETE_FAILED,
      error: err.message
    });
  }
});

module.exports = router;