require("dotenv").config();
const crypto = require("crypto");
const path = require("path");
const { spawn } = require("child_process");
const { pool, poolConnect, sql } = require("../config/db_dearbasket");

const PORT = 15011 + Math.floor(Math.random() * 50);
const BASE = `http://127.0.0.1:${PORT}/API/DEARBASKET`;
const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
const ids = {
  user1: `ZZTEST-${suffix}-U1`,
  reg1: `ZZTEST-${suffix}-R1`,
  dep1: `ZZTEST-${suffix}-D1`,
  user2: `ZZTEST-${suffix}-U2`,
  reg2: `ZZTEST-${suffix}-R2`,
  dep2: `ZZTEST-${suffix}-D2`,
  user3: `ZZTEST-${suffix}-U3`,
  reg3: `ZZTEST-${suffix}-R3`,
  dep3: `ZZTEST-${suffix}-D3`,
  book3: `ZZTEST-${suffix}-B3`,
  user4: `ZZTEST-${suffix}-U4`,
  dep4: `ZZTEST-${suffix}-D4`,
  rzpOrder4: `order_ZZTEST_${suffix}_4`,
  rzpPay4: `pay_ZZTEST_${suffix}_4`,
  evt4: `evt_ZZTEST_${suffix}_4`,
  user5: `ZZTEST-${suffix}-U5`,
};

const created = {
  registrations: [],
  deposits: [],
  bookings: [],
  requests: [],
  webhookEvents: [],
};
const testUsers = [ids.user1, ids.user2, ids.user3, ids.user4, ids.user5];
let server = null;
let serverLogs = "";

const check = (condition, message, detail) => {
  if (!condition) {
    throw new Error(`${message}${detail === undefined ? "" : `: ${JSON.stringify(detail)}`}`);
  }
};

const call = async (method, endpoint, body, extraHeaders = {}) => {
  const headers = { Accept: "application/json", ...extraHeaders };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(`${BASE}${endpoint}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch (_) {
    data = text;
  }
  return { status: response.status, data };
};

const waitForHealth = async () => {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/health`);
      if (response.ok) return;
    } catch (_) {}
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("Local test server did not become healthy.");
};

const insertDeposit = async ({
  depositId,
  userId,
  name,
  mobile,
  status = "PAID",
  registrationId = null,
  razorpayOrderId = null,
  razorpayPaymentId = null,
}) => {
  const registrationdata = JSON.stringify({
    userid: userId,
    name,
    dob: "1990-01-01",
    address: "ZZ Test Address, Chennai",
    mobile,
    latitude: "13.0827",
    longitude: "80.2707",
    familymembers: 1,
    rcu: "ZZTEST",
  });
  await pool.request()
    .input("depositid", sql.VarChar(64), depositId)
    .input("userid", sql.VarChar(64), userId)
    .input("registrationdata", sql.NVarChar(sql.MAX), registrationdata)
    .input("status", sql.VarChar(24), status)
    .input("rzporderid", sql.VarChar(100), razorpayOrderId || `order_ZZTEST_${depositId}`)
    .input("rzppayid", sql.VarChar(100), razorpayPaymentId)
    .input("registrationid", sql.VarChar(64), registrationId)
    .query(`
      INSERT INTO dbo.tbl_dailymilk_security_deposits
        (depositid, userid, registrationdata, amount, status, razorpay_order_id,
         razorpay_payment_id, registrationid, paidat, rcm)
      VALUES
        (@depositid, @userid, @registrationdata, 199.00, @status, @rzporderid,
         @rzppayid, @registrationid,
         CASE WHEN @status = 'PAID' THEN DATEADD(MINUTE, 330, GETUTCDATE()) ELSE NULL END,
         DATEADD(MINUTE, 330, GETUTCDATE()));
    `);
  created.deposits.push(depositId);
};

const insertRegistration = async ({ registrationId, userId, name, mobile, depositId }) => {
  await pool.request()
    .input("transid", sql.VarChar(64), registrationId)
    .input("userid", sql.VarChar(64), userId)
    .input("name", sql.VarChar(200), name)
    .input("mobile", sql.VarChar(30), mobile)
    .input("depositid", sql.VarChar(64), depositId)
    .query(`
      INSERT INTO dbo.tbl_dailymilkregistration
        (transid, userid, name, dob, address, mobile, latitude, longitude,
         familymembers, status, rcu, rcm, securitydepositid)
      VALUES
        (@transid, @userid, @name, '1990-01-01', 'ZZ Test Address, Chennai',
         @mobile, '13.0827', '80.2707', 1, 1, 'ZZTEST',
         DATEADD(MINUTE, 330, GETUTCDATE()), @depositid);
    `);
  created.registrations.push(registrationId);
};

const insertBookingAndStatusRows = async () => {
  const dates = await pool.request().query(`
    SELECT CONVERT(varchar(10), CONVERT(date, SYSDATETIMEOFFSET() AT TIME ZONE 'India Standard Time'), 23) AS today,
           CONVERT(varchar(10), DATEADD(day, 1, CONVERT(date, SYSDATETIMEOFFSET() AT TIME ZONE 'India Standard Time')), 23) AS tomorrow;
  `);
  const today = dates.recordset[0].today;
  const tomorrow = dates.recordset[0].tomorrow;

  await pool.request()
    .input("transid", sql.VarChar(64), ids.book3)
    .input("bookingid", sql.VarChar(64), ids.book3)
    .input("regid", sql.VarChar(64), ids.reg3)
    .input("userid", sql.VarChar(64), ids.user3)
    .input("start", sql.Date, today)
    .input("end", sql.Date, tomorrow)
    .query(`
      INSERT INTO dbo.tbl_dailymilkbooking
        (transid, bookingid, dailymilkregistrationid, userid, productname, price,
         quantity, deliverytype, bookingstartdate, bookingenddate, rcu, rcm,
         status, payment_status, payment_mode, totalamount, paidamount, paid)
      VALUES
        (@transid, @bookingid, @regid, @userid, 'ZZ Test Milk', 50, 1, 'Morning',
         @start, @end, 'ZZTEST', DATEADD(MINUTE, 330, GETUTCDATE()), 1, 'PAID',
         'Cash', 100, 100, '1');
    `);
  created.bookings.push(ids.book3);

  for (const [key, date] of [["today", today], ["tomorrow", tomorrow]]) {
    const statusId = `ZZTEST-${suffix}-ST-${key.toUpperCase()}`;
    await pool.request()
      .input("transid", sql.VarChar(64), statusId)
      .input("bookingid", sql.VarChar(64), ids.book3)
      .input("date", sql.VarChar(10), date)
      .query(`
        INSERT INTO dbo.tbl_dailymilkstatus
          (transid, dailymilkbookingid, date, quantity, cancelled, extra, amount,
           received, rcu, rcm)
        VALUES
          (@transid, @bookingid, @date, 1, NULL, 0, 50, '0', 'ZZTEST',
           DATEADD(MINUTE, 330, GETUTCDATE()));
      `);
  }

  return { today, tomorrow };
};

const cleanup = async () => {
  try {
    for (const requestId of created.requests) {
      await pool.request().input("id", sql.VarChar(64), requestId)
        .query("DELETE FROM dbo.tbl_dailymilk_cancellation_requests WHERE requestid=@id;");
    }
    for (const userId of testUsers) {
      await pool.request().input("userid", sql.VarChar(64), userId)
        .query("DELETE FROM dbo.tbl_dailymilk_cancellation_requests WHERE userid=@userid;");
    }
    for (const bookingId of created.bookings) {
      await pool.request().input("id", sql.VarChar(64), bookingId)
        .query("DELETE FROM dbo.tbl_dailymilkstatus WHERE dailymilkbookingid=@id;");
      await pool.request().input("id", sql.VarChar(64), bookingId)
        .query("DELETE FROM dbo.tbl_dailymilkbooking WHERE transid=@id;");
    }
    for (const depositId of created.deposits) {
      await pool.request().input("id", sql.VarChar(64), depositId)
        .query("DELETE FROM dbo.tbl_dailymilk_security_deposits WHERE depositid=@id;");
    }
    for (const registrationId of created.registrations) {
      await pool.request().input("id", sql.VarChar(64), registrationId)
        .query("DELETE FROM dbo.tbl_dailymilkregistration WHERE transid=@id;");
    }
    for (const eventId of created.webhookEvents) {
      await pool.request().input("id", sql.NVarChar(100), eventId)
        .query("DELETE FROM dbo.tbl_razorpay_webhook_events WHERE event_id=@id;");
    }
    console.log("\nCleanup complete.");
  } catch (error) {
    console.error("CLEANUP ERROR", error);
  }
};

(async () => {
  try {
    await poolConnect;
    const dates = await pool.request().query(`
      SELECT CONVERT(varchar(10), CONVERT(date, SYSDATETIMEOFFSET() AT TIME ZONE 'India Standard Time'), 23) AS today,
             CONVERT(varchar(10), DATEADD(day, 1, CONVERT(date, SYSDATETIMEOFFSET() AT TIME ZONE 'India Standard Time')), 23) AS tomorrow;
    `);
    console.log("IST dates:", dates.recordset[0]);

    await insertDeposit({
      depositId: ids.dep1, userId: ids.user1, name: "ZZ Test One", mobile: "9000000001",
      registrationId: ids.reg1, razorpayOrderId: `order_ZZTEST_${suffix}_1`, razorpayPaymentId: `pay_ZZTEST_${suffix}_1`,
    });
    await insertRegistration({ registrationId: ids.reg1, userId: ids.user1, name: "ZZ Test One", mobile: "9000000001", depositId: ids.dep1 });

    await insertDeposit({
      depositId: ids.dep2, userId: ids.user2, name: "ZZ Test Two", mobile: "9000000002",
      registrationId: ids.reg2, razorpayOrderId: `order_ZZTEST_${suffix}_2`, razorpayPaymentId: `pay_ZZTEST_${suffix}_2`,
    });
    await insertRegistration({ registrationId: ids.reg2, userId: ids.user2, name: "ZZ Test Two", mobile: "9000000002", depositId: ids.dep2 });

    await insertDeposit({
      depositId: ids.dep3, userId: ids.user3, name: "ZZ Test Three", mobile: "9000000003",
      registrationId: ids.reg3, razorpayOrderId: `order_ZZTEST_${suffix}_3`, razorpayPaymentId: `pay_ZZTEST_${suffix}_3`,
    });
    await insertRegistration({ registrationId: ids.reg3, userId: ids.user3, name: "ZZ Test Three", mobile: "9000000003", depositId: ids.dep3 });
    const bookingDates = await insertBookingAndStatusRows();

    server = spawn(process.execPath, ["app.js"], {
      cwd: path.resolve(__dirname, ".."),
      env: { ...process.env, PORT: String(PORT) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    server.stdout.on("data", (chunk) => { serverLogs += chunk.toString(); });
    server.stderr.on("data", (chunk) => { serverLogs += chunk.toString(); });
    await waitForHealth();
    console.log(`Local test server ready on ${PORT}`);

    console.log("\n1) Cancellation status before request");
    let response = await call("GET", `/DailyMilkRegistration/cancellation-status/${encodeURIComponent(ids.user1)}?registrationid=${encodeURIComponent(ids.reg1)}`);
    check(response.status === 200 && response.data?.Response == null, "Expected no cancellation status", response);

    console.log("\n2) Validation: bad IFSC and bad account");
    response = await call("POST", "/DailyMilkRegistration/cancellation-request", {
      userid: ids.user1, registrationid: ids.reg1, reason: "Test bad IFSC",
      bank_account_name: "ZZ Test One", bank_account_number: "12345678", bank_ifsc: "BAD",
    });
    check(response.status === 400, "Expected invalid IFSC rejection", response);
    response = await call("POST", "/DailyMilkRegistration/cancellation-request", {
      userid: ids.user1, registrationid: ids.reg1, reason: "Test bad account",
      bank_account_name: "ZZ Test One", bank_account_number: "ABC", bank_ifsc: "HDFC0001234",
    });
    check(response.status === 400, "Expected invalid account rejection", response);

    console.log("\n3) Cancellation request without UPI");
    response = await call("POST", "/DailyMilkRegistration/cancellation-request", {
      userid: ids.user1, registrationid: ids.reg1, reason: "Moving out of the area",
      bank_account_name: "ZZ Test One", bank_account_number: "123456789012",
      bank_ifsc: "HDFC0001234",
    });
    check(response.status === 201, "Expected cancellation request", response);
    const request1 = response.data?.Response?.requestid;
    check(Boolean(request1), "Missing request id", response);
    created.requests.push(request1);

    console.log("\n4) Admin pending list contains request");
    response = await call("GET", "/DailyMilkRegistration/cancellation-requests?status=PENDING");
    check(response.status === 200 && response.data.Response.some((item) => item.requestid === request1), "Pending list missing request", response);

    console.log("\n5) Approve request");
    response = await call("PUT", `/DailyMilkRegistration/cancellation-requests/${request1}/approve`, {
      adminid: "ZZTEST-ADMIN", adminremarks: "Approved by test",
    });
    check(response.status === 200 && response.data?.Response?.status === "APPROVED", "Approve failed", response);
    check(response.data.Response.refund_status === "PENDING", "Expected pending refund", response);

    console.log("\n6) Cancelled registration and active list");
    response = await call("GET", `/DailyMilkRegistration/CheckUserForRegistration/${encodeURIComponent(ids.user1)}`);
    const reg1 = response.data?.Response?.[0];
    check(response.status === 200 && Number(reg1?.status) === 3, "Registration was not cancelled", response);
    check(Boolean(reg1?.cancelledat), "cancelledat was not stored", reg1);

    response = await call("GET", "/DailyMilkRegistration/getalldailymilkusers");
    check(response.status === 200 && !response.data.Response.some((item) => String(item.userid) === String(ids.user1)), "Cancelled user still in active list", response);

    console.log("\n7) Cancellation status shows refund pending");
    response = await call("GET", `/DailyMilkRegistration/cancellation-status/${encodeURIComponent(ids.user1)}?registrationid=${encodeURIComponent(ids.reg1)}`);
    check(response.status === 200 && response.data?.Response?.status === "APPROVED", "Status endpoint wrong", response);
    check(response.data.Response.refund_status === "PENDING", "Expected pending refund", response);

    console.log("\n8) Mark refunded");
    response = await call("PUT", `/DailyMilkRegistration/cancellation-requests/${request1}/refunded`, { adminid: "ZZTEST-ADMIN" });
    check(response.status === 200, "Mark refunded failed", response);
    response = await call("GET", `/DailyMilkRegistration/cancellation-status/${encodeURIComponent(ids.user1)}?registrationid=${encodeURIComponent(ids.reg1)}`);
    check(response.status === 200 && response.data?.Response?.refund_status === "REFUNDED", "Refund status not updated", response);
    const dep1 = await pool.request().input("id", sql.VarChar(64), ids.dep1)
      .query("SELECT status, refundedat FROM dbo.tbl_dailymilk_security_deposits WHERE depositid=@id;");
    check(dep1.recordset[0]?.status === "REFUNDED", "Deposit not refunded", dep1.recordset[0]);

    console.log("\n9) Duplicate actions rejected");
    response = await call("PUT", `/DailyMilkRegistration/cancellation-requests/${request1}/approve`, { adminid: "ZZTEST-ADMIN" });
    check(response.status === 409, "Expected duplicate approve rejection", response);
    response = await call("PUT", `/DailyMilkRegistration/cancellation-requests/${request1}/refunded`, { adminid: "ZZTEST-ADMIN" });
    check(response.status === 409, "Expected duplicate refund rejection", response);
    response = await call("POST", "/DailyMilkRegistration/cancellation-request", {
      userid: ids.user1, registrationid: ids.reg1, reason: "Try again",
      bank_account_name: "ZZ Test One", bank_account_number: "123456789012", bank_ifsc: "HDFC0001234",
    });
    check(response.status === 409, "Expected cancelled registration rejection", response);

    console.log("\n10) Reject and re-request");
    response = await call("POST", "/DailyMilkRegistration/cancellation-request", {
      userid: ids.user2, registrationid: ids.reg2, reason: "Temporary travel",
      bank_account_name: "ZZ Test Two", bank_account_number: "223456789012", bank_ifsc: "ICIC0001234",
      upi_id: "zztest2@upi",
    });
    check(response.status === 201, "Expected second cancellation request", response);
    const request2 = response.data.Response.requestid;
    created.requests.push(request2);
    response = await call("PUT", `/DailyMilkRegistration/cancellation-requests/${request2}/reject`, {
      adminid: "ZZTEST-ADMIN", adminremarks: "Please continue this month",
    });
    check(response.status === 200, "Reject failed", response);
    response = await call("GET", `/DailyMilkRegistration/cancellation-status/${encodeURIComponent(ids.user2)}?registrationid=${encodeURIComponent(ids.reg2)}`);
    check(response.data?.Response?.status === "REJECTED", "Expected rejected status", response);
    check(response.data.Response.adminremarks === "Please continue this month", "Admin remarks missing", response);
    const reg2After = await pool.request().input("id", sql.VarChar(64), ids.reg2)
      .query("SELECT status FROM dbo.tbl_dailymilkregistration WHERE transid=@id;");
    check(Number(reg2After.recordset[0]?.status) === 1, "Registration should remain active", reg2After.recordset[0]);
    response = await call("POST", "/DailyMilkRegistration/cancellation-request", {
      userid: ids.user2, registrationid: ids.reg2, reason: "Travel dates changed",
      bank_account_name: "ZZ Test Two", bank_account_number: "223456789012", bank_ifsc: "ICIC0001234",
    });
    check(response.status === 201, "Re-request after rejection failed", response);
    created.requests.push(response.data.Response.requestid);

    console.log("\n11) Today's delivery survives approval; tomorrow stops");
    response = await call("POST", "/DailyMilkRegistration/cancellation-request", {
      userid: ids.user3, registrationid: ids.reg3, reason: "Test delivery cutoff",
      bank_account_name: "ZZ Test Three", bank_account_number: "323456789012", bank_ifsc: "SBIN0001234",
    });
    check(response.status === 201, "Expected third cancellation request", response);
    const request3 = response.data.Response.requestid;
    created.requests.push(request3);
    response = await call("PUT", `/DailyMilkRegistration/cancellation-requests/${request3}/approve`, { adminid: "ZZTEST-ADMIN" });
    check(response.status === 200, "Third approval failed", response);

    const statusRows = await pool.request().input("bookingid", sql.VarChar(64), ids.book3)
      .query("SELECT transid, date, cancelled FROM dbo.tbl_dailymilkstatus WHERE dailymilkbookingid=@bookingid ORDER BY date;");
    const todayRow = statusRows.recordset.find((row) => String(row.date).slice(0, 10) === String(bookingDates.today).slice(0, 10));
    const tomorrowRow = statusRows.recordset.find((row) => String(row.date).slice(0, 10) === String(bookingDates.tomorrow).slice(0, 10));
    check(todayRow && !todayRow.cancelled, "Today's delivery row should not be cancelled", statusRows.recordset);
    check(tomorrowRow && /Registration cancelled/i.test(String(tomorrowRow.cancelled)), "Tomorrow's delivery row should be cancelled", statusRows.recordset);

    const deliveries = await pool.request().input("userid", sql.VarChar(64), ids.user3)
      .query("SELECT COUNT(1) AS cnt FROM dbo.fn_get_today_dailymilk_deliveries() WHERE userid=@userid;");
    check(Number(deliveries.recordset[0]?.cnt) >= 1, "Today's delivery missing from partner queue", deliveries.recordset[0]);
    const activeUsers = await pool.request().input("userid", sql.VarChar(64), ids.user3)
      .query("SELECT COUNT(1) AS cnt FROM dbo.fn_get_all_dailymilk_active_users() WHERE userid=@userid;");
    check(Number(activeUsers.recordset[0]?.cnt) === 0, "Cancelled user still in active users function", activeUsers.recordset[0]);

    console.log("\n12) Legacy registration POST is blocked");
    response = await call("POST", "/DailyMilkRegistration", {
      userid: ids.user5, name: "ZZ Legacy", dob: "1990-01-01", address: "ZZ", mobile: "9000000005",
    });
    check(response.status === 400, "Legacy registration should be blocked", response);

    console.log("\n13) Deposit create-order and verify guards");
    response = await call("POST", "/Payment/dailymilk-deposit/create-order", {
      registration: {
        userid: ids.user5, name: "ZZ Test Five", dob: "1990-01-01",
        address: "ZZ Test Address", mobile: "9000000005", latitude: "13.1", longitude: "80.2",
        familymembers: 0,
      },
    });
    check(response.status === 200, "Deposit create-order failed", response);
    const deposit5 = response.data?.Response?.depositId;
    const order5 = response.data?.Response?.razorpayOrderId;
    check(Boolean(deposit5 && order5), "Missing deposit/order id", response);
    created.deposits.push(deposit5);
    check(Number(response.data.Response.amount) === 19900, "Wrong deposit amount", response);
    response = await call("POST", "/Payment/dailymilk-deposit/verify", {
      depositId: deposit5, razorpay_order_id: order5,
      razorpay_payment_id: "pay_ZZTEST_FAKE", razorpay_signature: "deadbeef",
    });
    check(response.status === 400, "Fake deposit signature should fail", response);
    response = await call("POST", "/Payment/dailymilk-deposit/create-order", {
      registration: {
        userid: ids.user2, name: "ZZ Test Two", dob: "1990-01-01",
        address: "ZZ Test Address", mobile: "9000000002", latitude: "13.1", longitude: "80.2",
        familymembers: 0,
      },
    });
    check(response.status === 409, "Active user deposit should be blocked", response);

    console.log("\n14) Webhook completes deposit when app verification is skipped");
    await insertDeposit({
      depositId: ids.dep4, userId: ids.user4, name: "ZZ Test Four", mobile: "9000000004",
      status: "PENDING", razorpayOrderId: ids.rzpOrder4, razorpayPaymentId: null,
    });
    const webhookBody = JSON.stringify({
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: ids.rzpPay4,
            order_id: ids.rzpOrder4,
            amount: 19900,
            currency: "INR",
            status: "captured",
            notes: {
              orderType: "DAILYMILK_DEPOSIT",
              depositId: ids.dep4,
              userId: ids.user4,
            },
          },
        },
      },
    });
    const signature = crypto.createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET)
      .update(webhookBody).digest("hex");
    // Send the exact raw body so the HMAC signature matches.
    const webhookResponse = await fetch(`${BASE}/Payment/webhook`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-razorpay-signature": signature,
        "x-razorpay-event-id": ids.evt4,
      },
      body: webhookBody,
    });
    const webhookText = await webhookResponse.text();
    check(webhookResponse.status === 200, "Webhook failed", { status: webhookResponse.status, body: webhookText });
    created.webhookEvents.push(ids.evt4);

    const dep4 = await pool.request().input("id", sql.VarChar(64), ids.dep4)
      .query("SELECT status, registrationid FROM dbo.tbl_dailymilk_security_deposits WHERE depositid=@id;");
    check(dep4.recordset[0]?.status === "PAID", "Webhook did not mark deposit paid", dep4.recordset[0]);
    const reg4 = dep4.recordset[0]?.registrationid;
    check(Boolean(reg4), "Webhook did not create registration", dep4.recordset[0]);
    created.registrations.push(reg4);
    const reg4Row = await pool.request().input("id", sql.VarChar(64), reg4)
      .query("SELECT userid, status, securitydepositid FROM dbo.tbl_dailymilkregistration WHERE transid=@id;");
    check(String(reg4Row.recordset[0]?.userid) === String(ids.user4), "Webhook registration user mismatch", reg4Row.recordset[0]);
    check(Number(reg4Row.recordset[0]?.status) === 1, "Webhook registration should be active", reg4Row.recordset[0]);
    check(String(reg4Row.recordset[0]?.securitydepositid) === String(ids.dep4), "Webhook registration deposit mismatch", reg4Row.recordset[0]);

    const duplicateResponse = await fetch(`${BASE}/Payment/webhook`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-razorpay-signature": signature,
        "x-razorpay-event-id": ids.evt4,
      },
      body: webhookBody,
    });
    const duplicateText = await duplicateResponse.text();
    check(duplicateResponse.status === 200 && /duplicate/.test(duplicateText), "Duplicate webhook should be ignored", { status: duplicateResponse.status, body: duplicateText });

    const badSignatureResponse = await fetch(`${BASE}/Payment/webhook`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-razorpay-signature": "deadbeef",
        "x-razorpay-event-id": `${ids.evt4}_BAD`,
      },
      body: webhookBody,
    });
    check(badSignatureResponse.status === 400, "Bad webhook signature should fail", badSignatureResponse.status);

    console.log("\nAll Daily Milk cancellation/deposit tests passed.");
  } catch (error) {
    console.error("\nTEST FAILED:", error?.message || error);
    if (serverLogs) console.error("\n--- server logs ---\n" + serverLogs.slice(-4000));
    process.exitCode = 1;
  } finally {
    await cleanup();
    if (server) {
      try { server.kill(); } catch (_) {}
    }
    try { await pool.close(); } catch (_) {}
  }
})();
