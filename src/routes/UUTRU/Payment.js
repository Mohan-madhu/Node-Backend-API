// routes/Payment.js
const express = require("express");
const router = express.Router();
const { pool, poolConnect, sql } = require("../../config/db_uutru");

// Error messages
const ERROR_MESSAGES = {
  DB_CONNECTION: "Database connection error",
  PAYMENT_NOT_FOUND: "Payment not found",
  INVALID_DATA: "Invalid data provided",
  MISSING_ID: "Payment ID (transid) is required",
  SERVER_ERROR: "Internal server error",
  NO_DATA: "No data provided",
  NO_FIELDS: "No fields provided to update",
  DELETE_FAILED: "Failed to delete payment",
  REQUIRED_FIELDS_MISSING: "Required fields are missing",
  CLIENT_UPDATE_FAILED: "Failed to update client record",
  ORDER_UPDATE_FAILED: "Failed to update order record"
};

// Field type definitions
const FIELD_TYPES = {
  transid: { type: sql.NVarChar, maxLength: 50 },
  orderid: { type: sql.NVarChar, maxLength: 50 },
  clientid: { type: sql.NVarChar, maxLength: 50 },
  totalamount: { type: sql.Decimal(10, 2) },
  oldamount: { type: sql.Decimal(10, 2) },
  amountpaid: { type: sql.Decimal(10, 2) },
  newamount: { type: sql.Decimal(10, 2) },
  rcu: { type: sql.NVarChar, maxLength: 100 },
  luu: { type: sql.NVarChar, maxLength: 100 },
  rcm: { type: sql.DateTime },
  lum: { type: sql.DateTime }
};

// Fields allowed for insert operation
const INSERT_FIELDS = [
  "orderid",
  "clientid",
  "totalamount",
  "oldamount",
  "amountpaid",
  "newamount",
  "rcu"
];

// Fields allowed for update operation
const UPDATE_FIELDS = [
  "orderid",
  "clientid",
  "totalamount",
  "oldamount",
  "amountpaid",
  "newamount",
  "luu"
];

// Helper function to validate and convert input values
const prepareInputValue = (fieldName, value) => {
  const fieldType = FIELD_TYPES[fieldName];
  
  if (value === null || value === undefined || value === '') {
    return null;
  }

  // Convert numeric fields
  if (fieldType.type.name === 'Decimal') {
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

// GET all payments
// router.get("/", async (req, res) => {
//   try {
//     await poolConnect;
//     const result = await pool.request()
//       .query("SELECT * FROM tbl_payments;");

//     res.json({ 
//       success: true,
//       data: result.recordset,
//       count: result.recordset.length
//     });

//   } catch (err) {
//     console.error("Error fetching payments:", err);
//     res.status(500).json({
//       success: false,
//       message: ERROR_MESSAGES.SERVER_ERROR,
//       error: err.message
//     });
//   }
// });









router.get("/Report-Transactions", async (req, res) => {
  try {
    await poolConnect;
    
    
    let query;
    const request = pool.request();

  
      query = "select substring(a.orderid,0,6) as orderid,name,b.mobile,b.address,b.amount,b.ordertype,a.totalamount,a.oldamount,a.amountpaid,a.newamount,a.newpending,a.rcu,a.rcm from tbl_payments a inner join tbl_orders b on a.orderid = b.transid order by a.rcm desc";
    

    const result = await request.query(query);

    // if (  orderid && result.recordset.length === 0) {
    //   return res.status(404).json({ 
    //     success: false,
    //     message: ERROR_MESSAGES.PAYMENT_NOT_FOUND,
    //     requestedId: orderid
    //   });
    // }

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
// GET payment by transid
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
      .query("SELECT * FROM tbl_payments WHERE transid = @transid;");

    if (result.recordset.length === 0) {
      return res.status(404).json({ 
        success: false,
        message: ERROR_MESSAGES.PAYMENT_NOT_FOUND,
        requestedId: transid
      });
    }

    res.json({ 
      success: true,
      data: result.recordset
    });

  } catch (err) {
    console.error("Error fetching payment by ID:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.SERVER_ERROR,
      error: err.message
    });
  }
});

// POST – create payment with cascading updates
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
    const requiredFields = ["orderid", "clientid", "oldamount", "amountpaid", "newamount", "rcu"];
    const missingFields = requiredFields.filter(field => data[field] == null || data[field] === '');

    if (missingFields.length > 0) {
      return res.status(400).json({ 
        success: false,
        message: ERROR_MESSAGES.REQUIRED_FIELDS_MISSING,
        missingFields: missingFields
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

    await poolConnect;
    
    // Begin transaction for atomic operations
    const transaction = new sql.Transaction(pool);
    await transaction.begin();

    try {
      // 1) Insert payment
      const paymentResult = await new sql.Request(transaction)
        .input("orderid", FIELD_TYPES.orderid.type, data.orderid)
        .input("clientid", FIELD_TYPES.clientid.type, data.clientid)
        .input("totalamount", FIELD_TYPES.totalamount.type, data.totalamount || 0)
        .input("oldamount", FIELD_TYPES.oldamount.type, data.oldamount)
        .input("amountpaid", FIELD_TYPES.amountpaid.type, data.amountpaid)
        .input("newamount", FIELD_TYPES.newamount.type, data.newamount)
        .input("rcu", FIELD_TYPES.rcu.type, data.rcu)
        .query(`
          INSERT INTO tbl_payments
            (orderid, clientid, totalamount, oldamount, amountpaid, newamount, rcu)
          OUTPUT INSERTED.*
          VALUES (@orderid, @clientid, @totalamount, @oldamount, @amountpaid, @newamount, @rcu);
        `);

      const newPayment = paymentResult.recordset[0];

      // 2) Update client's amountpaid
      const clientUpdateResult = await new sql.Request(transaction)
        .input("clientid", FIELD_TYPES.clientid.type, data.clientid)
        .input("amountpaid", FIELD_TYPES.amountpaid.type, data.amountpaid)
        .query(`
          UPDATE tbl_clients
          SET amountpaid = ISNULL(amountpaid, 0) + @amountpaid
          WHERE transid = @clientid;
          SELECT @@ROWCOUNT AS affected;
        `);

      // 3) Update order's amountreceived
      const orderUpdateResult = await new sql.Request(transaction)
        .input("orderid", FIELD_TYPES.orderid.type, data.orderid)
        .input("amountreceived", FIELD_TYPES.amountpaid.type, data.amountpaid)
        .query(`
          UPDATE tbl_orders
          SET amountreceived = ISNULL(amountreceived, 0) + @amountreceived
          WHERE transid = @orderid;
          SELECT @@ROWCOUNT AS affected;
        `);

      await transaction.commit();

      res.status(201).json({
        success: true,
        message: "Payment recorded and related totals updated",
        data: newPayment,
        updates: {
          clientUpdated: clientUpdateResult.recordset[0].affected > 0,
          orderUpdated: orderUpdateResult.recordset[0].affected > 0
        }
      });

    } catch (err) {
      await transaction.rollback();
      throw err;
    }

  } catch (err) {
    console.error("Error creating payment:", err);
    
    if (err.number === 2627) { // SQL Server duplicate key error
      return res.status(409).json({
        success: false,
        message: "Payment with this ID already exists",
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

// PUT – update payment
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
      UPDATE tbl_payments
      SET ${setClause}
      WHERE transid = @transid;
      SELECT @@ROWCOUNT AS affected;
    `);

    if (result.recordset[0].affected === 0) {
      return res.status(404).json({ 
        success: false,
        message: ERROR_MESSAGES.PAYMENT_NOT_FOUND,
        requestedId: transid
      });
    }

    res.json({ 
      success: true,
      message: "Payment updated successfully",
      updatedId: transid
    });

  } catch (err) {
    console.error("Error updating payment:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.SERVER_ERROR,
      error: err.message
    });
  }
});

// DELETE – remove payment by transid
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
        DELETE FROM tbl_payments
        WHERE transid = @transid;
        SELECT @@ROWCOUNT AS affected;
      `);

    if (result.recordset[0].affected === 0) {
      return res.status(404).json({ 
        success: false,
        message: ERROR_MESSAGES.PAYMENT_NOT_FOUND,
        requestedId: transid
      });
    }

    res.json({ 
      success: true,
      message: "Payment deleted successfully",
      deletedId: transid
    });

  } catch (err) {
    console.error("Error deleting payment:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.DELETE_FAILED,
      error: err.message
    });
  }
});

module.exports = router;