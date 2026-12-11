// routes/SubOrders.js
const express = require("express");
const router = express.Router();
const { pool, poolConnect, sql } = require("../../config/db_uutru");

// Error messages
const ERROR_MESSAGES = {
  DB_CONNECTION: "Database connection error",
  SUBORDER_NOT_FOUND: "Sub-order not found",
  INVALID_DATA: "Invalid data provided",
  MISSING_ID: "Sub-order ID (transid) is required",
  SERVER_ERROR: "Internal server error",
  NO_DATA: "No data provided",
  NO_FIELDS: "No fields provided to update",
  DELETE_FAILED: "Failed to delete sub-order"
};

// Field type definitions
const FIELD_TYPES = {
  transid: { type: sql.NVarChar, maxLength: 50 },
  orderid: { type: sql.NVarChar, maxLength: 50 },
  productname: { type: sql.NVarChar, maxLength: 100 },
  productid: { type: sql.NVarChar, maxLength: 50 },
  rate: { type: sql.Decimal(10, 2) },
  quantity: { type: sql.Int },
  totalprice: { type: sql.Decimal(10, 2) },
  rcu: { type: sql.NVarChar, maxLength: 100 },
  luu: { type: sql.NVarChar, maxLength: 100 },
  rcm: { type: sql.DateTime },
  lum: { type: sql.DateTime }
};

// Fields allowed for insert operation
const INSERT_FIELDS = [
  "orderid",
  "productname",
  "productid",
  "rate",
  "quantity",
  "totalprice",
  "rcu"
];

// Fields allowed for update operation
const UPDATE_FIELDS = [
  "orderid",
  "productname",
  "productid",
  "rate",
  "quantity",
  "totalprice",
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

// // GET all sub-orders
// router.get("/", async (req, res) => {
//   try {
//     await poolConnect;
//     const result = await pool.request()
//       .query("SELECT * FROM tbl_suborders;");

//     res.json({ 
//       success: true,
//       data: result.recordset,
//       count: result.recordset.length
//     });

//   } catch (err) {
//     console.error("Error fetching sub-orders:", err);
//     res.status(500).json({
//       success: false,
//       message: ERROR_MESSAGES.SERVER_ERROR,
//       error: err.message
//     });
//   }
// });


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
            details: "Order ID cannot be empty"
          });
        }
        
        query = `SELECT * FROM tbl_suborders WHERE orderid = @clientId;`;
        request.input("clientId", FIELD_TYPES.transid.type, clientId);
      } else {
        query = "SELECT * FROM tbl_suborders;";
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
      console.error("Error fetching SubOrder data:", err);
      res.status(500).json({
        success: false,
        message: ERROR_MESSAGES.SERVER_ERROR,
        error: err.message
      });
    }
});

// GET sub-orders for one orderId
router.get("/:orderId", async (req, res) => {
  try {
    const orderId = req.params.orderId;
    
    if (!orderId || !orderId.trim()) {
      return res.status(400).json({ 
        success: false,
        message: ERROR_MESSAGES.INVALID_DATA,
        details: "Order ID cannot be empty"
      });
    }

    await poolConnect;
    const result = await pool.request()
      .input("orderid", FIELD_TYPES.orderid.type, orderId)
      .query("SELECT * FROM tbl_suborders WHERE orderid = @orderid;");

    res.json({ 
      success: true,
      data: result.recordset,
      count: result.recordset.length
    });

  } catch (err) {
    console.error("Error fetching sub-orders by order ID:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.SERVER_ERROR,
      error: err.message
    });
  }
});

// POST – insert one or many sub-orders
router.post("/", async (req, res) => {
  try {
    const body = req.body;
    
    if (!body || (Array.isArray(body) && body.length === 0)) {
      return res.status(400).json({ 
        success: false,
        message: ERROR_MESSAGES.NO_DATA
      });
    }

    // Normalize to array
    const items = Array.isArray(body) ? body : [body];
    let inserted = 0;
    const insertedItems = [];
    const errors = [];

    await poolConnect;
    const transaction = new sql.Transaction(pool);
    await transaction.begin();

    try {
      for (const [index, data] of items.entries()) {
        try {
          const cols = [];
          const params = [];
          const request = new sql.Request(transaction);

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
            errors.push({
              index,
              error: "No valid fields provided"
            });
            continue;
          }

          const colStr = cols.join(", ");
          const valStr = params.join(", ");

          const result = await request.query(`
            INSERT INTO tbl_suborders (${colStr})
            OUTPUT INSERTED.*
            VALUES (${valStr});
          `);

          if (result.recordset && result.recordset.length > 0) {
            inserted++;
            insertedItems.push(result.recordset[0]);
          }
        } catch (err) {
          errors.push({
            index,
            error: err.message
          });
          console.error(`Error inserting sub-order at index ${index}:`, err);
        }
      }

      if (inserted === 0 && errors.length > 0) {
        throw new Error("All insert operations failed");
      }

      await transaction.commit();

      res.status(201).json({
        success: true,
        message: `Successfully inserted ${inserted} sub-order(s)`,
        data: insertedItems,
        errors: errors.length > 0 ? errors : undefined
      });
    } catch (err) {
      await transaction.rollback();
      throw err;
    }
  } catch (err) {
    console.error("Error creating sub-orders:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.SERVER_ERROR,
      error: err.message
    });
  }
});

// PUT – update one or many sub-orders
router.put("/", async (req, res) => {
  try {
    const body = req.body;
    
    if (!body || (Array.isArray(body) && body.length === 0)) {
      return res.status(400).json({ 
        success: false,
        message: ERROR_MESSAGES.NO_DATA
      });
    }

    // Normalize to array
    const items = Array.isArray(body) ? body : [body];
    let updated = 0;
    const updatedItems = [];
    const errors = [];

    await poolConnect;
    const transaction = new sql.Transaction(pool);
    await transaction.begin();

    try {
      for (const [index, data] of items.entries()) {
        try {
          if (!data.transid || !data.transid.trim()) {
            errors.push({
              index,
              error: ERROR_MESSAGES.MISSING_ID
            });
            continue;
          }

          const updates = [];
          const request = new sql.Request(transaction);
          request.input("transid", FIELD_TYPES.transid.type, data.transid);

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
            errors.push({
              index,
              transid: data.transid,
              error: ERROR_MESSAGES.NO_FIELDS
            });
            continue;
          }

          const setClause = updates.join(", ");

          const result = await request.query(`
            UPDATE tbl_suborders
            SET ${setClause}
            WHERE transid = @transid;
            SELECT * FROM tbl_suborders WHERE transid = @transid;
          `);

          if (result.recordset && result.recordset.length > 0) {
            updated++;
            updatedItems.push(result.recordset[0]);
          } else {
            errors.push({
              index,
              transid: data.transid,
              error: ERROR_MESSAGES.SUBORDER_NOT_FOUND
            });
          }
        } catch (err) {
          errors.push({
            index,
            transid: data.transid,
            error: err.message
          });
          console.error(`Error updating sub-order ${data.transid}:`, err);
        }
      }

      if (updated === 0 && errors.length > 0) {
        throw new Error("All update operations failed");
      }

      await transaction.commit();

      res.json({
        success: true,
        message: `Successfully updated ${updated} sub-order(s)`,
        data: updatedItems,
        errors: errors.length > 0 ? errors : undefined
      });
    } catch (err) {
      await transaction.rollback();
      throw err;
    }
  } catch (err) {
    console.error("Error updating sub-orders:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.SERVER_ERROR,
      error: err.message
    });
  }
});

// DELETE – remove one sub-order by transid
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
        DELETE FROM tbl_suborders
        WHERE transid = @transid;
        SELECT @@ROWCOUNT AS affected;
      `);

    if (result.recordset[0].affected === 0) {
      return res.status(404).json({ 
        success: false,
        message: ERROR_MESSAGES.SUBORDER_NOT_FOUND,
        requestedId: transid
      });
    }

    res.json({ 
      success: true,
      message: "Sub-order deleted successfully",
      deletedId: transid
    });

  } catch (err) {
    console.error("Error deleting sub-order:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.DELETE_FAILED,
      error: err.message
    });
  }
});

module.exports = router;