// routes/ClientProductsPrice.js
const express = require("express");
const router = express.Router();
const { pool, poolConnect, sql } = require("../../config/db_uutru");

// Error messages
const ERROR_MESSAGES = {
  DB_CONNECTION: "Database connection error",
  PRODUCT_PRICE_NOT_FOUND: "Product price not found",
  INVALID_DATA: "Invalid data provided",
  MISSING_ID: "Product price ID (transid) is required",
  SERVER_ERROR: "Internal server error",
  NO_DATA: "No data provided",
  NO_FIELDS: "No fields provided to update",
  DELETE_FAILED: "Failed to delete product price",
  INVALID_PRODUCT_PRICES: "Request must contain a valid 'productPrices' object"
};

// Field type definitions
const FIELD_TYPES = {
  transid: { type: sql.NVarChar, maxLength: 50 },
  clientid: { type: sql.NVarChar, maxLength: 50 },
  productid: { type: sql.NVarChar, maxLength: 50 },
  productname: { type: sql.NVarChar, maxLength: 100 },
  image: { type: sql.NVarChar, maxLength: 255 },
  description: { type: sql.NVarChar, maxLength: 500 },
  rate: { type: sql.Decimal(10, 2) },
  rcu: { type: sql.NVarChar, maxLength: 100 },
  luu: { type: sql.NVarChar, maxLength: 100 },
  rcm: { type: sql.DateTime },
  lum: { type: sql.DateTime }
};

// Fields allowed for insert operation
const INSERT_FIELDS = [
  "clientid",
  "productid",
  "productname",
  "image",
  "description",
  "rate",
  "rcu"
];

// Fields allowed for update operation
const UPDATE_FIELDS = [
  "clientid",
  "productid",
  "productname",
  "image",
  "description",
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

// GET all product prices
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
        
        query = `SELECT * FROM tbl_clientproductsprice WHERE clientid = @clientId;`;
        request.input("clientId", FIELD_TYPES.transid.type, clientId);
      } else {
        query = "SELECT * FROM tbl_clientproductsprice;";
      }
  
      const result = await request.query(query);
  console.log("Query executed:", result);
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
      console.error("Error fetching clientProductsPrice data:", err);
      res.status(500).json({
        success: false,
        message: ERROR_MESSAGES.SERVER_ERROR,
        error: err.message
      });
    }
});


router.get("/report-clientproductprice", async (req, res) => {
  try {
   

    await poolConnect;
    const result = await pool.request()
     
      .query("select b.name,productname,rate,a.rcu,a.rcm from tbl_clientproductsprice a inner join tbl_clients b on a.clientid =  b.transid order by name;");

    if (result.recordset.length === 0) {
      return res.status(404).json({ 
        success: false,
        message: ERROR_MESSAGES.PRODUCT_PRICE_NOT_FOUND,
        requestedId: clientId
      });
    }

    res.json({ 
      success: true,
      data: result.recordset,
      count: result.recordset.length
    });

  } catch (err) {
    console.error("Error fetching product prices for report:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.SERVER_ERROR,
      error: err.message
    });
  }
});



// GET product prices by clientId
router.get("/:clientId", async (req, res) => {
  try {
    const clientId = req.params.clientId;
    
    if (!clientId || !clientId.trim()) {
      return res.status(400).json({ 
        success: false,
        message: ERROR_MESSAGES.INVALID_DATA,
        details: "Client ID cannot be empty"
      });
    }

    await poolConnect;
    const result = await pool.request()
      .input("clientId", FIELD_TYPES.clientid.type, clientId)
      .query("SELECT * FROM tbl_clientproductsprice WHERE clientid = @clientId;");

    if (result.recordset.length === 0) {
      return res.status(404).json({ 
        success: false,
        message: ERROR_MESSAGES.PRODUCT_PRICE_NOT_FOUND,
        requestedId: clientId
      });
    }

    res.json({ 
      success: true,
      data: result.recordset,
      count: result.recordset.length
    });

  } catch (err) {
    console.error("Error fetching product prices by client ID:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.SERVER_ERROR,
      error: err.message
    });
  }
});

// POST – bulk insert
router.post("/", async (req, res) => {
  try {
    const { productPrices } = req.body;
    
    if (!productPrices || typeof productPrices !== 'object' || Object.keys(productPrices).length === 0) {
      return res.status(400).json({ 
        success: false,
        message: ERROR_MESSAGES.INVALID_PRODUCT_PRICES
      });
    }

    let inserted = 0;
    const errors = [];
    const insertedItems = [];

    for (const [transid, p] of Object.entries(productPrices)) {
      try {
        const fields = ["transid"];
        const params = ["@transid"];
        const request = pool.request();
        request.input("transid", FIELD_TYPES.transid.type, transid);

        INSERT_FIELDS.forEach((f) => {
          if (p[f] != null) {
            const preparedValue = prepareInputValue(f, p[f]);
            if (preparedValue !== null) {
              fields.push(f);
              params.push(`@${f}`);
              request.input(f, FIELD_TYPES[f].type, preparedValue);
            }
          }
        });

        if (fields.length === 1) { // Only transid was added
          continue;
        }

        const columnStr = fields.join(", ");
        const valueStr = params.join(", ");

        await poolConnect;
        const result = await request.query(`
          INSERT INTO tbl_clientproductsprice (${columnStr})
          OUTPUT INSERTED.*
          VALUES (${valueStr});
        `);

        if (result.recordset && result.recordset.length > 0) {
          inserted++;
          insertedItems.push(result.recordset[0]);
        }
      } catch (err) {
        errors.push({
          transid,
          error: err.message
        });
        console.error(`Error inserting product price for transid ${transid}:`, err);
      }
    }

    if (inserted === 0 && errors.length > 0) {
      throw new Error("All insert operations failed");
    }

    res.status(201).json({
      success: true,
      message: `Successfully inserted ${inserted} product prices`,
      data: insertedItems,
      errors: errors.length > 0 ? errors : undefined
    });

  } catch (err) {
    console.error("Error bulk inserting product prices:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.SERVER_ERROR,
      error: err.message
    });
  }
});

// PUT – bulk upsert
router.put("/", async (req, res) => {
  try {
    const { productPrices } = req.body;
    
    if (!productPrices || typeof productPrices !== 'object' || Object.keys(productPrices).length === 0) {
      return res.status(400).json({ 
        success: false,
        message: ERROR_MESSAGES.INVALID_PRODUCT_PRICES
      });
    }

    let updated = 0;
    let inserted = 0;
    const errors = [];
    const processedItems = [];

    for (const [transid, p] of Object.entries(productPrices)) {
      try {
        await poolConnect;
        const checkResult = await pool.request()
          .input("transid", FIELD_TYPES.transid.type, transid)
          .query("SELECT COUNT(*) AS cnt FROM tbl_clientproductsprice WHERE transid = @transid;");
        
        const exists = checkResult.recordset[0].cnt > 0;

        if (exists) {
          // UPDATE path
          const updates = [];
          const request = pool.request();
          request.input("transid", FIELD_TYPES.transid.type, transid);

          UPDATE_FIELDS.forEach((f) => {
            if (p[f] != null) {
              const preparedValue = prepareInputValue(f, p[f]);
              if (preparedValue !== null) {
                updates.push(`${f} = @${f}`);
                request.input(f, FIELD_TYPES[f].type, preparedValue);
              }
            }
          });

          // Bump last-modified timestamp
          updates.push("lum = DATEADD(MINUTE, 330, GETUTCDATE())");

          if (updates.length > 1) {
            const setClause = updates.join(", ");
            const updateResult = await request.query(`
              UPDATE tbl_clientproductsprice
              SET ${setClause}
              WHERE transid = @transid;
              SELECT * FROM tbl_clientproductsprice WHERE transid = @transid;
            `);

            updated++;
            processedItems.push(updateResult.recordset[0]);
          }
        } else {
          // INSERT path
          const fields = ["transid"];
          const params = ["@transid"];
          const request = pool.request();
          request.input("transid", FIELD_TYPES.transid.type, transid);

          INSERT_FIELDS.forEach((f) => {
            if (p[f] != null) {
              const preparedValue = prepareInputValue(f, p[f]);
              if (preparedValue !== null) {
                fields.push(f);
                params.push(`@${f}`);
                request.input(f, FIELD_TYPES[f].type, preparedValue);
              }
            }
          });

          if (fields.length > 1) {
            const columnStr = fields.join(", ");
            const valueStr = params.join(", ");

            const insertResult = await request.query(`
              INSERT INTO tbl_clientproductsprice (${columnStr})
              OUTPUT INSERTED.*
              VALUES (${valueStr});
            `);

            inserted++;
            processedItems.push(insertResult.recordset[0]);
          }
        }
      } catch (err) {
        errors.push({
          transid,
          error: err.message
        });
        console.error(`Error processing product price for transid ${transid}:`, err);
      }
    }

    if (updated === 0 && inserted === 0 && errors.length > 0) {
      throw new Error("All upsert operations failed");
    }

    res.json({
      success: true,
      message: `Updated ${updated} product prices, inserted ${inserted} new ones`,
      data: processedItems,
      errors: errors.length > 0 ? errors : undefined
    });

  } catch (err) {
    console.error("Error bulk upserting product prices:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.SERVER_ERROR,
      error: err.message
    });
  }
});

// DELETE product price by transid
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
        DELETE FROM tbl_clientproductsprice
        WHERE transid = @transid;
        SELECT @@ROWCOUNT AS affected;
      `);

    if (result.recordset[0].affected === 0) {
      return res.status(404).json({ 
        success: false,
        message: ERROR_MESSAGES.PRODUCT_PRICE_NOT_FOUND,
        requestedId: transid
      });
    }

    res.json({ 
      success: true,
      message: "Product price deleted successfully",
      deletedId: transid
    });

  } catch (err) {
    console.error("Error deleting product price:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.DELETE_FAILED,
      error: err.message
    });
  }
});

module.exports = router;