/**
 * Razorpay payment routes for Dear-Basket.
 *
 * Mounted at /API/DearBasket/Payment (see dearbasket/index.js).
 *
 * Endpoints:
 *   POST /create-order  -> creates a Razorpay order for a grocery (GROCERY) or
 *                          Dear Kitchen (DK) order and stores razorpay_order_id.
 *   POST /verify        -> verifies razorpay_signature and marks the order paid.
 *   POST /webhook       -> Razorpay server-to-server events (raw body required).
 */
require("dotenv").config();

const express = require("express");
const crypto = require("crypto");
const Razorpay = require("razorpay");
const checkAssignment = require("./dailyMilkAssignment");
const { pool, poolConnect, sql } = require("../../config/db_dearbasket");
const {
  verifyPaymentSignature,
  verifyWebhookSignature,
  buildReceipt,
} = require("./razorpay-utils");

const router = express.Router();

const KEY_ID = process.env.RAZORPAY_KEY_ID;
const KEY_SECRET = process.env.RAZORPAY_KEY_SECRET;
const WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET;
const CURRENCY = process.env.RAZORPAY_CURRENCY || "INR";
const IST_NOW_SQL = "DATEADD(MINUTE, 330, GETUTCDATE())";
const DAILY_MILK_DEPOSIT_PAISE = 19900;

function assertGatewayConfig() {
  if (!KEY_ID || !KEY_SECRET) {
    const err = new Error("Razorpay keys are not configured (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET).");
    err.status = 500;
    throw err;
  }
}

function getClient() {
  assertGatewayConfig();
  return new Razorpay({ key_id: KEY_ID, key_secret: KEY_SECRET });
}

function orderTable(orderType) {
  return orderType === "DK"
    ? { table: "dbo.tbl_dk_orders", idColumn: "orderid" }
    : { table: "dbo.tbl_product_orders", idColumn: "productorderid" };
}

function normalizeOrderType(value) {
  const type = String(value || "").trim().toUpperCase();
  return type === "DK" || type === "DEARKITCHEN" || type === "DEAR_KITCHEN" ? "DK" : type === "GROCERY" ? "GROCERY" : null;
}

const { slotOpen } = require('./Dear-Kitchen/kitchenSlot');
const { checkGrocery } = require('./groceryCheckout');

async function getOrder(orderType, orderId) {
  const { table, idColumn } = orderTable(orderType);
  const detailTable = orderType === "DK" ? "dbo.tbl_dk_orderitems" : "dbo.tbl_product_order_details";
  const detailOrderColumn = orderType === "DK" ? "orderid" : "productorderid";
  const detailPriceColumn = orderType === "DK" ? "price" : "price";
  const detailQtyColumn = orderType === "DK" ? "quantity" : "orderquantity";

  const result = await pool
    .request()
    .input("orderid", sql.VarChar(sql.MAX), String(orderId))
    .query(`
      SELECT TOP 1 o.*,
        ISNULL((
          SELECT SUM(CAST(d.${detailPriceColumn} AS FLOAT) * CAST(d.${detailQtyColumn} AS FLOAT))
          FROM ${detailTable} d
          WHERE d.${detailOrderColumn} = o.${idColumn}
        ), 0) AS computeditemtotal
      FROM ${table} o
      WHERE o.${idColumn} = @orderid;
    `);

  return result.recordset?.[0] || null;
}

/**
 * Amount is recomputed from the order lines in the database, never trusted from the app.
 * Delivery/tax come from the order row and are sanity-checked.
 */
function computeAmountPaise(orderType, order) {
  const computedItems = Number(order.computeditemtotal || 0);
  const storedItemTotal = Number(order.itemtotal || 0);
  const storedTotal = Number(order.totalamount || 0);
  const delivery = Number(order.deliverycharge || 0);
  const tax = Number(order.tax || 0);

  let items = computedItems > 0 ? computedItems : storedItemTotal;
  let total;

  if (computedItems > 0) {
    total = computedItems + delivery + tax;
  } else if (storedTotal > 0) {
    total = storedTotal;
    items = Math.max(0, storedTotal - delivery - tax);
  } else {
    total = storedItemTotal + delivery + tax;
  }

  if (!Number.isFinite(total) || total <= 0) {
    const err = new Error("Order amount is invalid.");
    err.status = 400;
    throw err;
  }
  if (!Number.isFinite(delivery) || delivery < 0 || delivery > 500) {
    const err = new Error("Order delivery charge is invalid.");
    err.status = 400;
    throw err;
  }
  if (!Number.isFinite(tax) || tax < 0 || tax > Math.max(100, items * 0.5)) {
    const err = new Error("Order tax is invalid.");
    err.status = 400;
    throw err;
  }

  const paise = Math.round(total * 100);
  if (paise < 100) {
    const err = new Error("Order amount must be at least INR 1.00.");
    err.status = 400;
    throw err;
  }

  return { items, delivery, tax, total: Number(total.toFixed(2)), paise };
}

async function saveRazorpayOrder(orderType, orderId, razorpayOrderId) {
  const { table, idColumn } = orderTable(orderType);
  await pool
    .request()
    .input("orderid", sql.VarChar(sql.MAX), String(orderId))
    .input("rzporderid", sql.VarChar(100), razorpayOrderId)
    .query(`
      UPDATE ${table}
      SET razorpay_order_id = @rzporderid,
          paymentmode = 'Razorpay',
          paymentstatus = CASE
            WHEN ISNULL(paymentstatus, '') = 'Paid' THEN paymentstatus
            ELSE 'Pending'
          END
      WHERE ${idColumn} = @orderid;
    `);
}

/**
 * Deducts variant stock for a grocery order exactly once.
 *
 * Must run inside an open transaction. The order row is locked (UPDLOCK) and
 * stockdeducted is checked so /verify and /webhook cannot double-deduct.
 *
 * Returns:
 *   { deducted: true }                       -> stock deducted (or already was)
 *   { deducted: false, insufficient: [...] } -> payment kept, order flagged for refund
 */
async function deductOrderStock(transaction, orderId) {
  const orderResult = await new sql.Request(transaction)
    .input("orderid", sql.VarChar(sql.MAX), String(orderId))
    .query(`
      SELECT stockdeducted, ordercancelled, orderstatus
      FROM dbo.tbl_product_orders WITH (UPDLOCK, ROWLOCK)
      WHERE productorderid = @orderid;
    `);

  const order = orderResult.recordset?.[0];
  if (!order) {
    return { deducted: false, insufficient: [], notFound: true };
  }

  if (Number(order.stockdeducted) === 1) {
    return { deducted: true, alreadyDeducted: true, insufficient: [] };
  }

  // Never touch stock for a cancelled order or one already awaiting a refund.
  // This covers late/duplicate webhook events arriving after cancellation or
  // after the insufficient-stock path flagged the order.
  if (Number(order.ordercancelled) === 1) {
    return { deducted: false, insufficient: [], cancelled: true };
  }

  if (String(order.orderstatus || "").trim() === "Stock Issue - Refund Pending") {
    return { deducted: false, insufficient: [], flaggedForRefund: true };
  }

  const linesResult = await new sql.Request(transaction)
    .input("orderid", sql.VarChar(sql.MAX), String(orderId))
    .query(`
      SELECT variantid, SUM(CAST(orderquantity AS INT)) AS quantity
      FROM dbo.tbl_product_order_details
      WHERE productorderid = @orderid
        AND variantid IS NOT NULL
      GROUP BY variantid
      HAVING SUM(CAST(orderquantity AS INT)) > 0
      ORDER BY variantid;
    `);

  const lines = linesResult.recordset || [];

  // Check every variant first while holding UPDLOCK on each row. Lines are
  // ordered by variantid so concurrent orders lock rows in the same order.
  const insufficient = lines.length ? [] : [{ reason: "Missing order items" }];
  for (const line of lines) {
    const stockResult = await new sql.Request(transaction)
      .input("variantid", sql.VarChar(sql.MAX), String(line.variantid))
      .query(`
        SELECT stockquantity, isactive
        FROM dbo.tbl_productvariants WITH (UPDLOCK, ROWLOCK)
        WHERE variantid = @variantid;
      `);

    const variant = stockResult.recordset?.[0];
    const available = Number(variant?.stockquantity ?? 0);
    const requested = Number(line.quantity || 0);

    if (!variant || Number(variant.isactive) !== 1 || !Number.isFinite(available) || available < requested) {
      insufficient.push({
        variantid: String(line.variantid),
        requested,
        available: variant ? available : 0,
      });
    }
  }

  if (insufficient.length > 0) {
    // Payment is already captured. Keep it, skip the deduction and flag the
    // order so the admin team can refund it manually.
    await new sql.Request(transaction)
      .input("orderid", sql.VarChar(sql.MAX), String(orderId))
      .query(`
        UPDATE dbo.tbl_product_orders
        SET orderstatus = 'Stock Issue - Refund Pending',
            luu = 'SYSTEM',
            lum = ${IST_NOW_SQL}
        WHERE productorderid = @orderid;
      `);
    return { deducted: false, insufficient };
  }

  for (const line of lines) {
    await new sql.Request(transaction)
      .input("variantid", sql.VarChar(sql.MAX), String(line.variantid))
      .input("quantity", sql.Int, Number(line.quantity || 0))
      .query(`
        UPDATE dbo.tbl_productvariants
        SET stockquantity = ISNULL(stockquantity, 0) - @quantity,
            luu = 'SYSTEM',
            lcm = ${IST_NOW_SQL}
        WHERE variantid = @variantid;
      `);
  }

  await new sql.Request(transaction)
    .input("orderid", sql.VarChar(sql.MAX), String(orderId))
    .query(`
      UPDATE dbo.tbl_product_orders
      SET stockdeducted = 1, lum = ${IST_NOW_SQL}
      WHERE productorderid = @orderid;
    `);

  return { deducted: true, insufficient: [] };
}

async function markOrderPaid({ orderType, orderId, paymentId, signature }) {
  const { table, idColumn } = orderTable(orderType);
  const transaction = new sql.Transaction(pool);
  await transaction.begin();

  try {
    const result = await new sql.Request(transaction)
      .input("orderid", sql.VarChar(sql.MAX), String(orderId))
      .input("paymentid", sql.VarChar(100), paymentId || null)
      .input("signature", sql.VarChar(255), signature || null)
      .query(`
        UPDATE ${table}
        SET paymentstatus = 'Paid',
            paymentmode = 'Razorpay',
            razorpay_payment_id = @paymentid,
            razorpay_signature = COALESCE(@signature, razorpay_signature),
            paidtime = ${IST_NOW_SQL}
        WHERE ${idColumn} = @orderid
          AND ISNULL(paymentstatus, '') <> 'Paid';

        SELECT @@ROWCOUNT AS updated;
      `);

    const updated = Number(result.recordset?.[0]?.updated || 0);

    let stock = null;
    if (orderType === "GROCERY") {
      // Run even when updated = 0: a previous verify/webhook may have marked
      // the order paid without deducting stock. The flag keeps it idempotent.
      stock = await deductOrderStock(transaction, orderId);
    }

    await transaction.commit();
    return { updated, stock };
  } catch (error) {
    try {
      await transaction.rollback();
    } catch (_) {
      // transaction may already be aborted
    }
    throw error;
  }
}

async function markPaidByRazorpayOrderId({ razorpayOrderId, paymentId }) {
  const groceryResult = await pool
    .request()
    .input("rzporderid", sql.VarChar(100), razorpayOrderId)
    .query(`
      SELECT productorderid
      FROM dbo.tbl_product_orders
      WHERE razorpay_order_id = @rzporderid;
    `);

  let updated = 0;
  for (const row of groceryResult.recordset || []) {
    const result = await markOrderPaid({
      orderType: "GROCERY",
      orderId: row.productorderid,
      paymentId,
      signature: null,
    });
    updated += result.updated;
  }

  const dkResult = await pool
    .request()
    .input("rzporderid", sql.VarChar(100), razorpayOrderId)
    .input("paymentid", sql.VarChar(100), paymentId || null)
    .query(`
      UPDATE dbo.tbl_dk_orders
      SET paymentstatus = 'Paid', paymentmode = 'Razorpay',
          razorpay_payment_id = COALESCE(@paymentid, razorpay_payment_id),
          paidtime = ${IST_NOW_SQL}
      WHERE razorpay_order_id = @rzporderid AND ISNULL(paymentstatus, '') <> 'Paid';
      SELECT @@ROWCOUNT AS updated;
    `);

  updated += Number(dkResult.recordset?.[0]?.updated || 0);

  return updated;
}

async function markFailedByRazorpayOrderId({ razorpayOrderId }) {
  await pool
    .request()
    .input("rzporderid", sql.VarChar(100), razorpayOrderId)
    .query(`
      UPDATE dbo.tbl_product_orders
      SET paymentstatus = 'Failed', paymentmode = 'Razorpay'
      WHERE razorpay_order_id = @rzporderid AND ISNULL(paymentstatus, '') <> 'Paid';

      UPDATE dbo.tbl_dk_orders
      SET paymentstatus = 'Failed', paymentmode = 'Razorpay'
      WHERE razorpay_order_id = @rzporderid AND ISNULL(paymentstatus, '') <> 'Paid';
    `);
}

async function hasWebhookEvent(eventId) {
  const result = await pool
    .request()
    .input("eventid", sql.NVarChar(100), eventId)
    .query("SELECT TOP 1 1 AS found FROM dbo.tbl_razorpay_webhook_events WHERE event_id = @eventid;");

  return Number(result.recordset?.[0]?.found || 0) === 1;
}

async function saveWebhookEvent({ eventId, eventType, orderType, razorpayOrderId, payload }) {
  await pool
    .request()
    .input("eventid", sql.NVarChar(100), eventId)
    .input("eventtype", sql.NVarChar(100), eventType || null)
    .input("ordertype", sql.NVarChar(20), orderType || null)
    .input("rzporderid", sql.VarChar(100), razorpayOrderId || null)
    .input("payload", sql.NVarChar(sql.MAX), JSON.stringify(payload || {}))
    .query(`
      INSERT INTO dbo.tbl_razorpay_webhook_events
        (event_id, event_type, order_type, razorpay_order_id, payload)
      VALUES
        (@eventid, @eventtype, @ordertype, @rzporderid, @payload);
    `);
}

function validateRegistrationData(data) {
  const required = ["userid", "name", "dob", "address", "mobile"];
  if (!data || required.some((key) => !String(data[key] || "").trim())) {
    const err = new Error("Daily Milk registration details are incomplete.");
    err.status = 400;
    throw err;
  }
}

async function completeDailyMilkDeposit({ depositId, paymentId }) {
  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  try {
    const request = new sql.Request(transaction);
    const result = await request
      .input("depositid", sql.VarChar(64), depositId)
      .input("paymentid", sql.VarChar(100), paymentId || null)
      .query(`
        SELECT TOP 1 * FROM dbo.tbl_dailymilk_security_deposits WITH (UPDLOCK, ROWLOCK)
        WHERE depositid = @depositid;
      `);
    const deposit = result.recordset?.[0];
    if (!deposit) throw Object.assign(new Error("Deposit record not found."), { status: 404 });
    if (deposit.status === "PAID" && deposit.registrationid) {
      await transaction.commit();
      return deposit.registrationid;
    }
    if (!["PENDING", "PAID"].includes(String(deposit.status || "").toUpperCase())) {
      throw Object.assign(new Error("This security deposit cannot be used for registration."), { status: 409 });
    }
    if (Number(deposit.amount) !== DAILY_MILK_DEPOSIT_PAISE / 100) {
      throw Object.assign(new Error("Security deposit amount does not match ₹199."), { status: 400 });
    }
    const profile = JSON.parse(deposit.registrationdata);
    validateRegistrationData(profile);
    if (String(profile.userid) !== String(deposit.userid)) {
      throw Object.assign(new Error("Security deposit does not belong to this user."), { status: 403 });
    }
    const activeRegistration = await new sql.Request(transaction)
      .input("userid", sql.NVarChar(sql.MAX), String(profile.userid))
      .query(`
        SELECT TOP 1 transid FROM dbo.tbl_dailymilkregistration WITH (UPDLOCK, HOLDLOCK)
        WHERE userid=@userid AND status=1;
      `);
    if (activeRegistration.recordset?.length) {
      throw Object.assign(
        new Error("An active Daily Milk registration already exists. The deposit payment needs a manual refund."),
        { status: 409 }
      );
    }
    const countResult = await new sql.Request(transaction).query(
      "SELECT COUNT(1) AS cnt FROM dbo.tbl_dailymilkregistration WITH (TABLOCKX, HOLDLOCK);"
    );
    const genTransId = require("./GenerateDailyMilkRegistrationID");
    const registrationId = genTransId(Number(countResult.recordset?.[0]?.cnt || 0) + 1);
    const insert = new sql.Request(transaction);
    await insert
      .input("transid", sql.NVarChar(sql.MAX), registrationId)
      .input("userid", sql.NVarChar(sql.MAX), profile.userid)
      .input("name", sql.NVarChar(sql.MAX), profile.name)
      .input("dob", sql.Date, profile.dob)
      .input("address", sql.NVarChar(sql.MAX), profile.address)
      .input("mobile", sql.NVarChar(sql.MAX), profile.mobile)
      .input("latitude", sql.NVarChar(sql.MAX), profile.latitude || "")
      .input("longitude", sql.NVarChar(sql.MAX), profile.longitude || "")
      .input("familymembers", sql.Int, Number(profile.familymembers || 0))
      .input("rcu", sql.NVarChar(sql.MAX), profile.rcu || "SELF")
      .input("depositid", sql.VarChar(64), depositId)
      .input("paymentid", sql.VarChar(100), paymentId || null)
      .query(`
        INSERT INTO dbo.tbl_dailymilkregistration
          (transid, userid, name, dob, address, mobile, latitude, longitude, familymembers, status, rcu, securitydepositid)
        VALUES
          (@transid, @userid, @name, @dob, @address, @mobile, @latitude, @longitude, @familymembers, 1, @rcu, @depositid);
        UPDATE dbo.tbl_dailymilk_security_deposits
        SET status = 'PAID', razorpay_payment_id = COALESCE(@paymentid, razorpay_payment_id),
            registrationid = @transid, paidat = ${IST_NOW_SQL}
        WHERE depositid = @depositid;
      `);
    await transaction.commit();
    return registrationId;
  } catch (error) {
    try { await transaction.rollback(); } catch (_) {}
    throw error;
  }
}

async function completeDailyMilkDepositByOrderId({ razorpayOrderId, paymentId }) {
  const result = await pool.request().input("rzporderid", sql.VarChar(100), razorpayOrderId)
    .query("SELECT TOP 1 depositid FROM dbo.tbl_dailymilk_security_deposits WHERE razorpay_order_id=@rzporderid;");
  const depositId = result.recordset?.[0]?.depositid;
  if (!depositId) return false;
  await completeDailyMilkDeposit({ depositId, paymentId });
  return true;
}

async function markDailyMilkDepositFailed(razorpayOrderId) {
  const result = await pool.request().input("rzporderid", sql.VarChar(100), razorpayOrderId)
    .query(`UPDATE dbo.tbl_dailymilk_security_deposits
            SET status='FAILED'
            WHERE razorpay_order_id=@rzporderid AND status='PENDING';
            SELECT @@ROWCOUNT AS affected;`);
  return Boolean(result.recordset?.[0]?.affected);
}

async function getDailyMilkBalance({ bookingId, userId, transaction = null, lockBooking = false }) {
  const request = transaction ? new sql.Request(transaction) : pool.request();
  request.input("bookingid", sql.VarChar(sql.MAX), String(bookingId));
  request.input("userid", sql.VarChar(sql.MAX), String(userId));
  const lockHint = lockBooking ? " WITH (UPDLOCK, ROWLOCK)" : "";
  const result = await request.query(`
    SELECT TOP 1
      b.transid AS bookingid,
      b.userid,
      CAST(ISNULL(b.paidamount, 0) AS decimal(18,2)) AS paidamount,
      CAST(ISNULL(SUM(CASE
        WHEN s.cancelled IS NULL AND ISNULL(TRY_CONVERT(int, s.received), 0) = 1 THEN
          (COALESCE(TRY_CONVERT(decimal(18,4), s.adjustedquantity), TRY_CONVERT(decimal(18,4), s.quantity), 0)
           + COALESCE(TRY_CONVERT(decimal(18,4), s.extra), 0))
          * COALESCE(TRY_CONVERT(decimal(18,4), b.price), 0)
        ELSE 0
      END), 0) AS decimal(18,2)) AS deliveredamount
    FROM dbo.tbl_dailymilkbooking b${lockHint}
    LEFT JOIN dbo.tbl_dailymilkstatus s ON s.dailymilkbookingid = b.transid
    WHERE b.transid = @bookingid AND b.userid = @userid
    GROUP BY b.transid, b.userid, b.paidamount;
  `);
  return result.recordset?.[0] || null;
}

async function completeDailyMilkBalancePayment({ balancePaymentId, razorpayOrderId, paymentId, signature, amountPaise }) {
  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  try {
    const paymentResult = await new sql.Request(transaction)
      .input("paymentid", sql.VarChar(64), balancePaymentId)
      .input("rzporderid", sql.VarChar(100), razorpayOrderId)
      .query(`
        SELECT TOP 1 * FROM dbo.tbl_dailymilk_balance_payments WITH (UPDLOCK, ROWLOCK)
        WHERE paymentid=@paymentid AND razorpay_order_id=@rzporderid;
      `);
    const payment = paymentResult.recordset?.[0];
    if (!payment) throw Object.assign(new Error("Daily Milk payment order not found."), { status: 404 });
    if (payment.status === "PAID") {
      if (String(payment.razorpay_payment_id || "") !== String(paymentId || "")) {
        throw Object.assign(new Error("Daily Milk payment order was completed with a different payment."), { status: 409 });
      }
      await transaction.commit();
      return { alreadyProcessed: true, bookingId: payment.bookingid };
    }
    if (amountPaise != null && Math.round(Number(payment.amount) * 100) !== Number(amountPaise)) {
      throw Object.assign(new Error("Paid amount does not match the Daily Milk balance."), { status: 400 });
    }

    const balance = await getDailyMilkBalance({
      bookingId: payment.bookingid,
      userId: payment.userid,
      transaction,
      lockBooking: true,
    });
    if (!balance) throw Object.assign(new Error("Daily Milk booking not found."), { status: 404 });

    const oldPaid = Number(balance.paidamount || 0);
    const payable = Number(balance.deliveredamount || 0);
    const due = Math.max(0, payable - oldPaid);
    const paymentAmount = Number(payment.amount || 0);
    if (due < paymentAmount - 0.009) {
      throw Object.assign(new Error("The delivered-milk balance changed. Contact support to reconcile this payment."), { status: 409 });
    }
    const newPaid = Number((oldPaid + paymentAmount).toFixed(2));
    const fullyPaid = newPaid >= payable - 0.009;

    await new sql.Request(transaction)
      .input("bookingid", sql.VarChar(sql.MAX), String(payment.bookingid))
      .input("paidamount", sql.Decimal(18, 2), newPaid)
      .input("paymentstatus", sql.VarChar(24), fullyPaid ? "PAID" : "PARTIAL")
      .input("paymentid", sql.VarChar(64), balancePaymentId)
      .input("paymentmethodid", sql.VarChar(100), paymentId || null)
      .input("signature", sql.VarChar(255), signature || null)
      .query(`
        UPDATE dbo.tbl_dailymilkbooking
        SET paidamount=@paidamount,
            payment_status=@paymentstatus,
            payment_mode='Razorpay',
            paid=CASE WHEN @paymentstatus='PAID' THEN 1 ELSE 0 END,
            payment_time=${IST_NOW_SQL},
            lum=${IST_NOW_SQL}
        WHERE transid=@bookingid;

        UPDATE dbo.tbl_dailymilk_balance_payments
        SET status='PAID', razorpay_payment_id=@paymentmethodid,
            razorpay_signature=@signature, paidat=${IST_NOW_SQL}
        WHERE paymentid=@paymentid AND status='PENDING';
      `);

    await transaction.commit();
    return { alreadyProcessed: false, bookingId: payment.bookingid, paidAmount: newPaid, balance: Math.max(0, payable - newPaid) };
  } catch (error) {
    try { await transaction.rollback(); } catch (_) {}
    throw error;
  }
}

async function completeDailyMilkBalanceByOrderId({ razorpayOrderId, paymentId, amountPaise }) {
  const result = await pool.request().input("rzporderid", sql.VarChar(100), razorpayOrderId)
    .query("SELECT TOP 1 paymentid FROM dbo.tbl_dailymilk_balance_payments WHERE razorpay_order_id=@rzporderid;");
  const balancePaymentId = result.recordset?.[0]?.paymentid;
  if (!balancePaymentId) return false;
  await completeDailyMilkBalancePayment({ balancePaymentId, razorpayOrderId, paymentId, amountPaise });
  return true;
}

async function markDailyMilkBalancePaymentFailed(razorpayOrderId) {
  await pool.request().input("rzporderid", sql.VarChar(100), razorpayOrderId)
    .query(`UPDATE dbo.tbl_dailymilk_balance_payments
            SET status='FAILED'
            WHERE razorpay_order_id=@rzporderid AND status='PENDING';`);
}

router.post("/dailymilk-balance/create-order", async (req, res, next) => {
  try {
    const bookingId = String(req.body?.bookingId || "").trim();
    const userId = String(req.body?.userId || "").trim();
    if (!bookingId || !userId) return res.status(400).json({ message: "bookingId and userId are required." });

    await poolConnect;
    const balance = await getDailyMilkBalance({ bookingId, userId });
    if (!balance) return res.status(404).json({ message: "Daily Milk booking was not found for this user." });
    const due = Number((Number(balance.deliveredamount || 0) - Number(balance.paidamount || 0)).toFixed(2));
    if (due < 1) return res.status(409).json({ message: "There is no payable delivered-milk balance." });

    const balancePaymentId = crypto.randomUUID();
    const razorpayOrder = await getClient().orders.create({
      amount: Math.round(due * 100),
      currency: CURRENCY,
      receipt: buildReceipt(balancePaymentId),
      notes: {
        orderType: "DAILYMILK_BALANCE",
        balancePaymentId,
        bookingId,
        userId,
      },
    });

    await pool.request()
      .input("paymentid", sql.VarChar(64), balancePaymentId)
      .input("bookingid", sql.VarChar(64), bookingId)
      .input("userid", sql.VarChar(64), userId)
      .input("amount", sql.Decimal(18, 2), due)
      .input("rzporderid", sql.VarChar(100), razorpayOrder.id)
      .query(`
        INSERT INTO dbo.tbl_dailymilk_balance_payments
          (paymentid, bookingid, userid, amount, status, razorpay_order_id)
        VALUES
          (@paymentid, @bookingid, @userid, @amount, 'PENDING', @rzporderid);
      `);

    return res.json({ Response: {
      keyId: KEY_ID,
      razorpayOrderId: razorpayOrder.id,
      amount: razorpayOrder.amount,
      currency: razorpayOrder.currency || CURRENCY,
      internalOrderId: bookingId,
      orderType: "DAILYMILK_BALANCE",
      total: due,
      balancePaymentId,
    } });
  } catch (error) {
    next(error);
  }
});

router.post("/dailymilk-balance/verify", async (req, res, next) => {
  try {
    const bookingId = String(req.body?.bookingId || "").trim();
    const userId = String(req.body?.userId || "").trim();
    const orderId = req.body?.razorpay_order_id;
    const paymentId = req.body?.razorpay_payment_id;
    const signature = req.body?.razorpay_signature;
    if (!bookingId || !userId || !orderId || !paymentId || !signature) {
      return res.status(400).json({ message: "Missing Daily Milk payment verification fields." });
    }

    await poolConnect;
    const found = await pool.request()
      .input("bookingid", sql.VarChar(sql.MAX), bookingId)
      .input("userid", sql.VarChar(sql.MAX), userId)
      .input("rzporderid", sql.VarChar(100), orderId)
      .query(`SELECT TOP 1 * FROM dbo.tbl_dailymilk_balance_payments
              WHERE bookingid=@bookingid AND userid=@userid AND razorpay_order_id=@rzporderid;`);
    const paymentOrder = found.recordset?.[0];
    if (!paymentOrder) return res.status(404).json({ message: "Daily Milk payment order not found." });
    if (!verifyPaymentSignature({ orderId, paymentId, signature, secret: KEY_SECRET })) {
      return res.status(400).json({ message: "Payment signature verification failed." });
    }

    const gatewayPayment = await getClient().payments.fetch(paymentId);
    if (
      String(gatewayPayment.order_id || "") !== String(orderId) ||
      Number(gatewayPayment.amount) !== Math.round(Number(paymentOrder.amount) * 100) ||
      String(gatewayPayment.status || "").toLowerCase() === "failed"
    ) {
      return res.status(400).json({ message: "Razorpay payment amount or status does not match this balance." });
    }

    const completion = await completeDailyMilkBalancePayment({
      balancePaymentId: paymentOrder.paymentid,
      razorpayOrderId: orderId,
      paymentId,
      signature,
      amountPaise: gatewayPayment.amount,
    });
    return res.json({ Response: { success: true, ...completion } });
  } catch (error) {
    next(error);
  }
});

router.post("/dailymilk-deposit/create-order", async (req, res, next) => {
  try {
    const profile = req.body?.registration;
    if (!profile || ["userid", "name", "dob", "address", "mobile"].some((key) => !String(profile[key] || "").trim())) {
      return res.status(400).json({ message: "Daily Milk registration details are incomplete." });
    }
    const assignment = await checkAssignment(req.auth, profile.userid);
    if (assignment.forbidden) {
      return res.status(403).json({ message: "Sign in with the account being registered." });
    }
    if (!assignment.assigned) {
      return res.status(409).json({ message: "A delivery partner must be assigned before paying the deposit." });
    }
    const existing = await pool.request()
      .input("userid", sql.NVarChar(sql.MAX), String(profile.userid))
      .query("SELECT TOP 1 transid FROM dbo.tbl_dailymilkregistration WHERE userid=@userid AND status=1;");
    if (existing.recordset?.length) return res.status(409).json({ message: "An active Daily Milk registration already exists." });

    const depositId = crypto.randomUUID();
    await pool.request()
      .input("depositid", sql.VarChar(64), depositId)
      .input("userid", sql.NVarChar(sql.MAX), String(profile.userid))
      .input("registrationdata", sql.NVarChar(sql.MAX), JSON.stringify(profile))
      .query(`INSERT INTO dbo.tbl_dailymilk_security_deposits
                (depositid, userid, registrationdata, amount, status, razorpay_order_id)
              VALUES (@depositid, @userid, @registrationdata, 199.00, 'PENDING', NULL);`);

    let razorpayOrder;
    try {
      razorpayOrder = await getClient().orders.create({
        amount: DAILY_MILK_DEPOSIT_PAISE,
        currency: CURRENCY,
        receipt: buildReceipt(depositId),
        notes: { orderType: "DAILYMILK_DEPOSIT", depositId, userId: String(profile.userid) },
      });
    } catch (err) {
      await pool.request().input("depositid", sql.VarChar(64), depositId)
        .query("UPDATE dbo.tbl_dailymilk_security_deposits SET status='FAILED' WHERE depositid=@depositid;");
      console.error("[payment] Daily Milk deposit Razorpay order creation failed:", err?.error || err);
      return res.status(502).json({
        message: err?.error?.description || err?.message || "Unable to create the security deposit payment. Please try again.",
      });
    }

    try {
      await pool.request()
        .input("depositid", sql.VarChar(64), depositId)
        .input("rzporderid", sql.VarChar(100), razorpayOrder.id)
        .query("UPDATE dbo.tbl_dailymilk_security_deposits SET razorpay_order_id=@rzporderid WHERE depositid=@depositid;");
    } catch (err) {
      await pool.request().input("depositid", sql.VarChar(64), depositId)
        .query("UPDATE dbo.tbl_dailymilk_security_deposits SET status='FAILED' WHERE depositid=@depositid;");
      throw err;
    }

    return res.json({ Response: {
      depositId,
      keyId: KEY_ID,
      razorpayOrderId: razorpayOrder.id,
      amount: razorpayOrder.amount,
      currency: razorpayOrder.currency || CURRENCY,
      total: 199,
    } });
  } catch (err) { next(err); }
});

router.post("/dailymilk-deposit/verify", async (req, res, next) => {
  try {
    const { depositId, razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body || {};
    if (!depositId || !orderId || !paymentId || !signature) return res.status(400).json({ message: "Missing payment verification fields." });
    await poolConnect;
    const found = await pool.request().input("depositid", sql.VarChar(64), depositId)
      .query("SELECT TOP 1 * FROM dbo.tbl_dailymilk_security_deposits WHERE depositid=@depositid;");
    const deposit = found.recordset?.[0];
    if (!deposit) return res.status(404).json({ message: "Deposit not found." });
    if (String(deposit.razorpay_order_id) !== String(orderId)) return res.status(400).json({ message: "Razorpay order mismatch." });
    if (!verifyPaymentSignature({ orderId, paymentId, signature, secret: KEY_SECRET })) return res.status(400).json({ message: "Payment signature verification failed." });
    const payment = await getClient().payments.fetch(paymentId);
    if (
      String(payment.order_id || "") !== String(orderId) ||
      Number(payment.amount) !== DAILY_MILK_DEPOSIT_PAISE ||
      String(payment.status || "").toLowerCase() === "failed"
    ) {
      return res.status(400).json({ message: "Payment amount or status does not match the deposit." });
    }
    const registrationId = await completeDailyMilkDeposit({ depositId, paymentId });
    return res.json({ Response: { success: true, depositId, registrationId } });
  } catch (err) { next(err); }
});

// ---------------------------------------------------------------------------
// POST /Payment/create-order
// body: { orderType: "GROCERY" | "DK", orderId, userId? }
// ---------------------------------------------------------------------------
router.post("/create-order", async (req, res, next) => {
  try {
    const orderType = normalizeOrderType(req.body?.orderType);
    const orderId = req.body?.orderId;

    if (!orderType) return res.status(400).json({ message: "orderType must be GROCERY or DK." });
    if (!orderId) return res.status(400).json({ message: "orderId is required." });

    await poolConnect;

    const order = await getOrder(orderType, orderId);
    if (!order) return res.status(404).json({ message: "Order not found." });

    const requestedUserId = req.body?.userId;
    if (
      requestedUserId &&
      order.userid &&
      String(requestedUserId) !== String(order.userid)
    ) {
      return res.status(403).json({ message: "This order does not belong to this user." });
    }

    if (String(order.paymentstatus || "").trim().toLowerCase() === "paid") {
      return res.status(409).json({ message: "This order is already paid." });
    }

    if (Number(order.ordercancelled) === 1 || /cancel|reject|refund/i.test(order.orderstatus || '')) {
      return res.status(409).json({ message: "This order is no longer payable." });
    }
    if (orderType === "GROCERY") {
      const checked = await checkGrocery(pool, sql, order.orderdata, order);
      if (checked.error) return res.status(409).json({ message: checked.error });
    } else {
      const result = await pool.request().input("orderid", sql.VarChar, orderId).query(`
        SELECT t.slottime, DATEDIFF(day, DATEADD(MINUTE, 330, GETUTCDATE()), o.deliverydate) AS dayOffset
        FROM dbo.tbl_dk_orders o JOIN dbo.tbl_dk_timeslots t
          ON t.slotid = o.slotid AND t.kitchenid = o.kitchenid AND t.mealtypeid = o.mealtypeid
        WHERE o.orderid = @orderid AND t.isactive = 1;`);
      const slot = result.recordset[0];
      if (!slot || !slotOpen(slot.slottime, slot.dayOffset)) {
        return res.status(409).json({ message: "This delivery slot is no longer available. Choose another time." });
      }
    }
    const amount = computeAmountPaise(orderType, order);
    if (order.razorpay_order_id) {
      return res.json({
        Response: {
          keyId: KEY_ID,
          razorpayOrderId: order.razorpay_order_id,
          amount: amount.paise,
          currency: CURRENCY,
          internalOrderId: orderId,
          orderType,
          total: amount.total,
        },
      });
    }
    const client = getClient();

    let razorpayOrder;
    try {
      razorpayOrder = await client.orders.create({
        amount: amount.paise,
        currency: CURRENCY,
        receipt: buildReceipt(orderId),
        notes: {
          orderType,
          orderId: String(orderId),
          userId: String(req.body?.userId || order.userid || ""),
        },
      });
    } catch (err) {
      console.error("[payment] Razorpay order creation failed:", err?.error || err);
      return res.status(502).json({
        message:
          err?.error?.description ||
          err?.message ||
          "Unable to create Razorpay order. Check the test keys.",
      });
    }

    await saveRazorpayOrder(orderType, orderId, razorpayOrder.id);

    return res.json({
      Response: {
        keyId: KEY_ID,
        razorpayOrderId: razorpayOrder.id,
        amount: razorpayOrder.amount,
        currency: razorpayOrder.currency || CURRENCY,
        internalOrderId: orderId,
        orderType,
        total: amount.total,
      },
    });
  } catch (err) {
    console.error("[payment] create-order error:", err);
    next(err);
  }
});

// ---------------------------------------------------------------------------
// POST /Payment/verify
// body: { orderType, orderId, razorpay_order_id, razorpay_payment_id, razorpay_signature }
// ---------------------------------------------------------------------------
router.post("/verify", async (req, res, next) => {
  try {
    const orderType = normalizeOrderType(req.body?.orderType);
    const orderId = req.body?.orderId;
    const razorpayOrderId = req.body?.razorpay_order_id;
    const razorpayPaymentId = req.body?.razorpay_payment_id;
    const razorpaySignature = req.body?.razorpay_signature;

    if (!orderType) return res.status(400).json({ message: "orderType must be GROCERY or DK." });
    if (!orderId || !razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
      return res.status(400).json({ message: "Missing payment verification fields." });
    }

    await poolConnect;

    const order = await getOrder(orderType, orderId);
    if (!order) return res.status(404).json({ message: "Order not found." });

    if (!order.razorpay_order_id) {
      return res.status(400).json({
        message: "No Razorpay order was created for this order. Start the payment again.",
      });
    }

    if (String(order.razorpay_order_id) !== String(razorpayOrderId)) {
      return res.status(400).json({ message: "Razorpay order does not belong to this order." });
    }

    if (
      !verifyPaymentSignature({
        orderId: razorpayOrderId,
        paymentId: razorpayPaymentId,
        signature: razorpaySignature,
        secret: KEY_SECRET,
      })
    ) {
      return res.status(400).json({ message: "Payment signature verification failed." });
    }

    // Best-effort cross-check with Razorpay (signature is already valid).
    try {
      const payment = await getClient().payments.fetch(razorpayPaymentId);
      if (payment) {
        if (payment.order_id && String(payment.order_id) !== String(razorpayOrderId)) {
          return res.status(400).json({ message: "Payment belongs to a different Razorpay order." });
        }
        if (payment.amount && Number(payment.amount) !== computeAmountPaise(orderType, order).paise) {
          return res.status(400).json({ message: "Paid amount does not match the order amount." });
        }
        if (String(payment.status || "").toLowerCase() === "failed") {
          return res.status(400).json({ message: "Razorpay reports this payment as failed." });
        }
      }
    } catch (err) {
      console.warn("[payment] payment fetch skipped:", err?.message || err);
    }

    const paymentResult = await markOrderPaid({
      orderType,
      orderId,
      paymentId: razorpayPaymentId,
      signature: razorpaySignature,
    });
    const updated = paymentResult.updated;

    const warning =
      paymentResult.stock &&
      !paymentResult.stock.deducted &&
      (paymentResult.stock.insufficient?.length || paymentResult.stock.flaggedForRefund || paymentResult.stock.cancelled)
        ? {
            code: "STOCK_ISSUE",
            message:
              "Payment received, but the order cannot be fulfilled. Please contact support about a refund.",
            items: paymentResult.stock.insufficient,
          }
        : null;

    if (!updated) {
      const fresh = await getOrder(orderType, orderId);
      if (
        fresh &&
        String(fresh.paymentstatus || "").toLowerCase() === "paid" &&
        String(fresh.razorpay_payment_id || "") === String(razorpayPaymentId)
      ) {
        return res.json({
          Response: {
            success: true,
            alreadyProcessed: true,
            orderType,
            orderId,
            paymentId: razorpayPaymentId,
            ...(warning ? { warning } : {}),
          },
        });
      }
      return res.status(409).json({ message: "Order could not be marked as paid. Please retry." });
    }

    return res.json({
      Response: {
        success: true,
        orderType,
        orderId,
        paymentId: razorpayPaymentId,
        ...(warning ? { warning } : {}),
      },
    });
  } catch (err) {
    console.error("[payment] verify error:", err);
    next(err);
  }
});

// ---------------------------------------------------------------------------
// POST /Payment/webhook
// Raw body is provided by app.js (express.raw) before express.json().
// ---------------------------------------------------------------------------
router.post("/webhook", async (req, res) => {
  try {
    if (!WEBHOOK_SECRET) {
      console.error("[payment] RAZORPAY_WEBHOOK_SECRET is not configured");
      return res.status(500).json({ status: "error", message: "Webhook secret not configured." });
    }

    if (!Buffer.isBuffer(req.body)) {
      console.error("[payment] webhook body is not raw; mount express.raw() before express.json()");
      return res.status(500).json({
        status: "error",
        message: "Raw webhook body required. Configure express.raw() before express.json().",
      });
    }

    const signature = req.headers["x-razorpay-signature"];
    if (!signature) return res.status(400).json({ status: "error", message: "Missing signature." });

    if (!verifyWebhookSignature({ rawBody: req.body, signature, secret: WEBHOOK_SECRET })) {
      return res.status(400).json({ status: "error", message: "Invalid webhook signature." });
    }

    const event = JSON.parse(req.body.toString("utf8"));
    const eventId =
      req.headers["x-razorpay-event-id"] ||
      event?.event_id ||
      crypto.createHash("sha256").update(req.body).digest("hex");

    const paymentEntity = event?.payload?.payment?.entity;
    const orderEntity = event?.payload?.order?.entity;
    const notes = paymentEntity?.notes || orderEntity?.notes || {};
    const razorpayOrderId = paymentEntity?.order_id || orderEntity?.id || null;
    const notesOrderType = String(notes.orderType || "").trim().toUpperCase();
    const isDailyMilkBalance = notesOrderType === "DAILYMILK_BALANCE";
    const isDailyMilkDeposit = notesOrderType === "DAILYMILK_DEPOSIT";
    const orderType = normalizeOrderType(notes.orderType);
    const recordedOrderType = isDailyMilkDeposit
      ? "DAILYMILK_DEPOSIT"
      : isDailyMilkBalance
        ? "DAILYMILK_BALANCE"
        : orderType;

    await poolConnect;

    if (await hasWebhookEvent(eventId)) {
      return res.status(200).json({ status: "duplicate" });
    }

    switch (event?.event) {
      case "payment.captured":
      case "order.paid": {
        if (razorpayOrderId) {
          const depositCompleted = await completeDailyMilkDepositByOrderId({
            razorpayOrderId,
            paymentId: paymentEntity?.id || null,
          });
          if (depositCompleted) break;
          if (isDailyMilkBalance) {
            if (paymentEntity?.id) {
              await completeDailyMilkBalanceByOrderId({
                razorpayOrderId,
                paymentId: paymentEntity.id,
                amountPaise: paymentEntity.amount,
              });
            }
          } else {
            await markPaidByRazorpayOrderId({
              razorpayOrderId,
              paymentId: paymentEntity?.id || null,
            });
          }
        }
        break;
      }
      case "payment.failed": {
        if (razorpayOrderId) {
          const depositFailed = await markDailyMilkDepositFailed(razorpayOrderId);
          if (!depositFailed) {
            if (isDailyMilkBalance) await markDailyMilkBalancePaymentFailed(razorpayOrderId);
            else await markFailedByRazorpayOrderId({ razorpayOrderId });
          }
        }
        break;
      }
      default:
        // Other events are stored for audit only.
        break;
    }

    await saveWebhookEvent({
      eventId,
      eventType: event?.event,
      orderType: recordedOrderType,
      razorpayOrderId,
      payload: event,
    });

    return res.status(200).json({ status: "ok" });
  } catch (err) {
    console.error("[payment] webhook error:", err);
    return res.status(500).json({ status: "error", message: "Webhook processing failed." });
  }
});

module.exports = router;
module.exports.computeAmountPaise = computeAmountPaise;
module.exports.getOrder = getOrder;
