// routes/Product.js
const express = require("express");
const router = express.Router();
const { pool, poolConnect, sql } = require("../../config/db_uutru");

// Error messages
const ERROR_MESSAGES = {
  DB_CONNECTION: "Database connection error",
  PRODUCT_NOT_FOUND: "Product not found",
  INVALID_DATA: "Invalid data provided",
  MISSING_ID: "Product ID (transid) is required",
  SERVER_ERROR: "Internal server error",
  NO_DATA: "No data provided",
  NO_FIELDS: "No fields provided to update",
  DELETE_FAILED: "Failed to delete product"
};

// Field type definitions
const FIELD_TYPES = {
  transid: { type: sql.NVarChar, maxLength: 50 },
  productname: { type: sql.NVarChar, maxLength: 100 },
  image: { type: sql.NVarChar, maxLength: 255 },
  description: { type: sql.NVarChar, maxLength: 500 },
  quantity: { type: sql.Int },
  rate: { type: sql.Decimal(10, 2) },
  rcu: { type: sql.NVarChar, maxLength: 100 },
  luu: { type: sql.NVarChar, maxLength: 100 },
  rcm: { type: sql.DateTime },
  lum: { type: sql.DateTime }
};

// Fields allowed for insert operation
const INSERT_FIELDS = [
  "productname",
  "image",
  "description",
  "quantity",
  "rate",
  "rcu"
];

// Fields allowed for update operation
const UPDATE_FIELDS = [
  "productname",
  "image",
  "description",
  "quantity",
  "rate",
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

  // Trim string fields
  if (typeof value === 'string') {
    return value.trim();
  }

  return value;
};

// GET all products
router.get("/", async (req, res) => {
  try {
    await poolConnect;
    const result = await pool.request()
      .query("SELECT * FROM tbl_products;");

    res.json({ 
      success: true,
      data: result.recordset,
      count: result.recordset.length
    });

  } catch (err) {
    console.error("Error fetching products:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.SERVER_ERROR,
      error: err.message
    });
  }
});

router.get("/report-products", async (req, res) => {
  try {
    await poolConnect;
    const result = await pool.request()
      .query("SELECT     ROW_NUMBER() OVER (ORDER BY productname) AS sno,    productname,    description FROM     tbl_products;");

    res.json({ 
      success: true,
      data: result.recordset,
      count: result.recordset.length
    });

  } catch (err) {
    console.error("Error fetching products:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.SERVER_ERROR,
      error: err.message
    });
  }
});

// GET single product by transid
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
      .query("SELECT * FROM tbl_products WHERE transid = @transid;");

    if (result.recordset.length === 0) {
      return res.status(404).json({ 
        success: false,
        message: ERROR_MESSAGES.PRODUCT_NOT_FOUND,
        requestedId: transid
      });
    }

    res.json({ 
      success: true,
      data: result.recordset
    });

  } catch (err) {
    console.error("Error fetching product by ID:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.SERVER_ERROR,
      error: err.message
    });
  }
});

// CREATE product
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
      INSERT INTO tbl_products (${columnStr})
      OUTPUT INSERTED.*
      VALUES (${valueStr});
    `);

    if (!result.recordset || result.recordset.length === 0) {
      throw new Error("Failed to create product");
    }

    res.status(201).json({
      success: true,
      message: "Product created successfully",
      data: result.recordset
    });

  } catch (err) {
    console.error("Error creating product:", err);
    
    if (err.number === 2627) { // SQL Server duplicate key error
      return res.status(409).json({
        success: false,
        message: "Product with this ID already exists",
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

// UPDATE product by transid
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
      UPDATE tbl_products
      SET ${setClause}
      WHERE transid = @transid;
      SELECT @@ROWCOUNT AS affected;
    `);

    if (result.recordset[0].affected === 0) {
      return res.status(404).json({ 
        success: false,
        message: ERROR_MESSAGES.PRODUCT_NOT_FOUND,
        requestedId: transid
      });
    }

    res.json({ 
      success: true,
      message: "Product updated successfully",
      updatedId: transid
    });

  } catch (err) {
    console.error("Error updating product:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.SERVER_ERROR,
      error: err.message
    });
  }
});

// DELETE product by transid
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
        DELETE FROM tbl_products
        WHERE transid = @transid;
        SELECT @@ROWCOUNT AS affected;
      `);

    if (result.recordset[0].affected === 0) {
      return res.status(404).json({ 
        success: false,
        message: ERROR_MESSAGES.PRODUCT_NOT_FOUND,
        requestedId: transid
      });
    }

    res.json({ 
      success: true,
      message: "Product deleted successfully",
      deletedId: transid
    });

  } catch (err) {
    console.error("Error deleting product:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.DELETE_FAILED,
      error: err.message
    });
  }
});

module.exports = router;