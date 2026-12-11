// routes/Order.js
const express = require("express");
const router = express.Router();
const { pool, poolConnect, sql } = require("../../config/db_uutru");

// Error messages
const ERROR_MESSAGES = {
  DB_CONNECTION: "Database connection error",
  ORDER_NOT_FOUND: "Order not found",
  INVALID_DATA: "Invalid data provided",
  MISSING_ID: "Order ID (transid) is required",
  SERVER_ERROR: "Internal server error",
  NO_DATA: "No data provided",
  NO_FIELDS: "No fields provided to update",
  DELETE_FAILED: "Failed to delete order",
  CLIENT_UPDATE_FAILED: "Failed to update client record"
};

// Field type definitions
const FIELD_TYPES = {
  transid: { type: sql.NVarChar, maxLength: 50 },
  clientid: { type: sql.NVarChar, maxLength: 50 },
  name: { type: sql.NVarChar, maxLength: 100 },
  mobile: { type: sql.NVarChar, maxLength: 20 },
  address: { type: sql.NVarChar, maxLength: 255 },
  latitude: { type: sql.Decimal(9, 6) },
  longitude: { type: sql.Decimal(9, 6) },
  ordertype: { type: sql.NVarChar, maxLength: 50 },
  deliveryremarks: { type: sql.NVarChar, maxLength: 500 },
  amount: { type: sql.Decimal(10, 2) },
  amountreceived: { type: sql.Decimal(10, 2) },
  cansreceived: { type: sql.Int },
  damagecount: { type: sql.Int },
  damageamount: { type: sql.Decimal(10, 2) },
  missingcount: { type: sql.Int },
  missingamount: { type: sql.Decimal(10, 2) },
  driverid: { type: sql.NVarChar, maxLength: 50 },
  drivername: { type: sql.NVarChar, maxLength: 100 },
  drivermobile: { type: sql.NVarChar, maxLength: 20 },
  orderedat: { type: sql.NVarChar, maxLength: 100 },
  orderconfirmed: { type: sql.Bit },
  orderconfirmedat: { type: sql.NVarChar, maxLength: 100 },
  orderconfirmedby: { type: sql.NVarChar, maxLength: 100 },
  readytodeliver: { type: sql.Bit },
  readytodeliverat: { type: sql.NVarChar, maxLength: 100 },
  readytodeliverby: { type: sql.NVarChar, maxLength: 100 },
  dispatched: { type: sql.Bit },
  dispatchedat: { type: sql.NVarChar, maxLength: 100 },
  dispatcheddby: { type: sql.NVarChar, maxLength: 100 },
  delivered: { type: sql.Bit },
  deliveredat: { type: sql.NVarChar, maxLength: 100 },
  deliveredby: { type: sql.NVarChar, maxLength: 100 },
  paymentcompleted: { type: sql.Bit },
  paymentcompletedat: { type: sql.NVarChar, maxLength: 100 },
  paymentcompletedby: { type: sql.NVarChar, maxLength: 100 },
  cancelled: { type: sql.Bit },
  cancelledat: { type: sql.NVarChar, maxLength: 100 },
  cancelledby: { type: sql.NVarChar, maxLength: 100 },
  orderstatus: { type: sql.NVarChar, maxLength: 50 },
  rcu: { type: sql.NVarChar, maxLength: 100 },
  luu: { type: sql.NVarChar, maxLength: 100 },
  rcm: { type: sql.NVarChar, maxLength: 100 },
  lum: { type: sql.NVarChar, maxLength: 100 }
};

// Fields allowed for insert operation
const INSERT_FIELDS = [
  'transid', 'clientid', 'name', 'mobile', 'address',
  'latitude', 'longitude', 'ordertype', 'deliveryremarks',
  'amount', 'amountreceived', 'cansreceived',
  'damagecount', 'damageamount', 'missingcount', 'missingamount',
  'driverid', 'drivername', 'drivermobile',
  'orderedat',
  'orderconfirmed', 'orderconfirmedat', 'orderconfirmedby',
  'readytodeliver', 'readytodeliverat', 'readytodeliverby',
  'dispatched', 'dispatchedat', 'dispatcheddby',
  'delivered', 'deliveredat', 'deliveredby',
  'paymentcompleted', 'paymentcompletedat', 'paymentcompletedby',
  'cancelled', 'cancelledat', 'cancelledby',
  'orderstatus', 'rcu'
];

// Fields allowed for update operation
const UPDATE_FIELDS = [
  'clientid', 'name', 'mobile', 'address',
  'latitude', 'longitude', 'ordertype', 'deliveryremarks',
  'amount', 'amountreceived', 'cansreceived',
  'damagecount', 'damageamount', 'missingcount', 'missingamount',
  'driverid', 'drivername', 'drivermobile',
  'orderedat',
  'orderconfirmed', 'orderconfirmedat', 'orderconfirmedby',
  'readytodeliver', 'readytodeliverat', 'readytodeliverby',
  'dispatched', 'dispatchedat', 'dispatcheddby',
  'delivered', 'deliveredat', 'deliveredby',
  'paymentcompleted', 'paymentcompletedat', 'paymentcompletedby',
  'cancelled', 'cancelledat', 'cancelledby',
  'orderstatus', 'luu'
];

// Helper function to validate and convert input values
const prepareInputValue = (fieldName, value) => {
  const fieldType = FIELD_TYPES[fieldName];
  
  if (value === null || value === undefined || value === '') {
    return null;
  }

   if (fieldName.endsWith('at') && value === 'getdate()') {
    return new Date().toISOString();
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

  // Convert boolean fields
  if (fieldType.type.name === 'Bit') {
    return Boolean(value);
  }

  // Trim string fields
  if (typeof value === 'string') {
    return value.trim();
  }

  return value;
};

// GET all orders
router.get("/", async (req, res) => {
  try {
    await poolConnect;
    const result = await pool.request()
      .query("SELECT * FROM tbl_orders ORDER BY rcm DESC;");

    res.json({ 
      success: true,
      data: result.recordset,
      count: result.recordset.length
    });

  } catch (err) {
    console.error("Error fetching orders:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.SERVER_ERROR,
      error: err.message
    });
  }
});

router.get("/Report-Orders", async (req, res) => {
  try {
    await poolConnect;
    const result = await pool.request()
      .query(`select  a.transid,a.name,b.productname,b.rate,b.quantity,b.totalprice,a.mobile,a.address,a.latitude,a.longitude,a.amount,a.ordertype,a.drivername,a.drivermobile,a.orderedat,a.orderconfirmed,a.orderconfirmedat,a.orderconfirmedby,a.readytodeliver,a.readytodeliverat,a.readytodeliverby,a.dispatched,a.dispatchedat,a.dispatcheddby,a.delivered,a.deliveredat,a.deliveredby,a.deliveryremarks,a.paymentcompleted,a.paymentcompletedat,a.paymentcompletedby,a.cancelled,a.cancelledat,a.cancelledby,a.orderstatus,a.amountreceived,a.cansreceived,a.damageremarks,a.damagecount,a.damageamount,a.missingremarks,a.missingcount,a.missingamount,a.rcu,a.rcm
 from tbl_orders a  inner join tbl_suborders b on a.transid = b.orderid
order by a.rcm desc`);

    res.json({ 
      success: true,
      data: result.recordset,
      count: result.recordset.length
    });

  } catch (err) {
    console.error("Error fetching orders for report:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.SERVER_ERROR,
      error: err.message
    });
  }
});

// GET single order by transid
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
        SELECT * 
        FROM tbl_orders 
        WHERE transid = @transid 
        ORDER BY rcm DESC;
      `);

    if (result.recordset.length === 0) {
      return res.status(404).json({ 
        success: false,
        message: ERROR_MESSAGES.ORDER_NOT_FOUND,
        requestedId: transid
      });
    }

    res.json({ 
      success: true,
      data: result.recordset
    });

  } catch (err) {
    console.error("Error fetching order by ID:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.SERVER_ERROR,
      error: err.message
    });
  }
});

// POST – create order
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
        message: ERROR_MESSAGES.MISSING_ID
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
    // Insert the new order
    const insertResult = await request.query(`
      INSERT INTO tbl_orders (${columnStr})
      OUTPUT INSERTED.*
      VALUES (${valueStr});
    `);
    const newOrder = insertResult.recordset[0];

    // Update client's totalamount
    const clientUpdateResult = await pool.request()
      .input("clientid", FIELD_TYPES.clientid.type, newOrder.clientid)
      .input("amount", FIELD_TYPES.amount.type, newOrder.amount)
      .query(`
        UPDATE tbl_clients
        SET totalamount = ISNULL(totalamount, 0) + @amount
        WHERE transid = @clientid;
        SELECT @@ROWCOUNT AS affected;
      `);

    if (clientUpdateResult.recordset[0].affected === 0) {
      console.warn(`Client update failed for client ID: ${newOrder.clientid}`);
    }

    res.status(201).json({
      success: true,
      message: "Order created successfully",
      data: newOrder,
      clientUpdated: clientUpdateResult.recordset[0].affected > 0
    });

  } catch (err) {
    console.error("Error creating order:", err);
    
    if (err.number === 2627) { // SQL Server duplicate key error
      return res.status(409).json({
        success: false,
        message: "Order with this ID already exists",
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

// PUT – update order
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
    // Perform the update
    const updateResult = await request.query(`
      UPDATE tbl_orders
      SET ${setClause}
      WHERE transid = @transid;
      SELECT @@ROWCOUNT AS affected;
    `);

    if (updateResult.recordset[0].affected === 0) {
      return res.status(404).json({ 
        success: false,
        message: ERROR_MESSAGES.ORDER_NOT_FOUND,
        requestedId: transid
      });
    }

    // Additional business logic for damagecount
    let businessLogicResults = {};
    if (data.damagecount != null) {
      try {
        // 1) Call SP to recalc cans
        const spResult = await pool.request()
          .input("clientid", FIELD_TYPES.clientid.type, data.clientid)
          .input("luu", FIELD_TYPES.luu.type, data.luu || data.rcu || 'system')
          .execute("sp_calculatemissingdamagedcans");

        // 2) Insert into payments
        const paymentInsertResult = await pool.request()
          .input("orderid", FIELD_TYPES.transid.type, transid)
          .input("clientid", FIELD_TYPES.clientid.type, data.clientid)
          .input("totalamount", FIELD_TYPES.amount.type, data.amount || 0)
          .input("oldamount", FIELD_TYPES.amount.type, 0)
          .input("amountpaid", FIELD_TYPES.amount.type, data.amountreceived || 0)
          .input("newamount", FIELD_TYPES.amount.type, data.amountreceived || 0)
          .input("rcu", FIELD_TYPES.rcu.type, data.luu || data.rcu || 'system')
          .query(`
            INSERT INTO tbl_payments
              (orderid, clientid, totalamount, oldamount, amountpaid, newamount, rcu)
            VALUES 
              (@orderid, @clientid, @totalamount, @oldamount, @amountpaid, @newamount, @rcu);
            SELECT @@ROWCOUNT AS affected;
          `);

        // 3) Bump client's amountpaid
        const clientUpdateResult = await pool.request()
          .input("clientid", FIELD_TYPES.clientid.type, data.clientid)
          .input("amountreceived", FIELD_TYPES.amount.type, data.amountreceived || 0)
          .query(`
            UPDATE tbl_clients
            SET amountpaid = ISNULL(amountpaid, 0) + @amountreceived
            WHERE transid = @clientid;
            SELECT @@ROWCOUNT AS affected;
          `);

        businessLogicResults = {
          spExecuted: true,
          paymentRecordCreated: paymentInsertResult.recordset[0].affected > 0,
          clientUpdated: clientUpdateResult.recordset[0].affected > 0
        };
      } catch (err) {
        console.error("Error executing order update business logic:", err);
        businessLogicResults = {
          error: err.message
        };
      }
    }

    res.json({ 
      success: true,
      message: "Order updated successfully",
      updatedId: transid,
      businessLogic: Object.keys(businessLogicResults).length > 0 ? businessLogicResults : undefined
    });

  } catch (err) {
    console.error("Error updating order:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.SERVER_ERROR,
      error: err.message
    });
  }
});

// DELETE – remove order by transid in body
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
        DELETE FROM tbl_orders
        WHERE transid = @transid;
        SELECT @@ROWCOUNT AS affected;
      `);

    if (result.recordset[0].affected === 0) {
      return res.status(404).json({ 
        success: false,
        message: ERROR_MESSAGES.ORDER_NOT_FOUND,
        requestedId: transid
      });
    }

    res.json({ 
      success: true,
      message: "Order deleted successfully",
      deletedId: transid
    });

  } catch (err) {
    console.error("Error deleting order:", err);
    res.status(500).json({
      success: false,
      message: ERROR_MESSAGES.DELETE_FAILED,
      error: err.message
    });
  }
});

module.exports = router;