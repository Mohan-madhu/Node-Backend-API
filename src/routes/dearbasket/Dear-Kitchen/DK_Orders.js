const express = require('express');
const router = express.Router();
const { pool, poolConnect, sql } = require('../../../config/db_dearbasket');

const { role, delivery, ownsKitchen, canRead } = require('./orderAccess');
router.use(async (req, res, next) => {
  try {
    if (role(req) === 'ADMIN') return next();
    const user = req.auth?.userId;
    if (req.method === 'GET') {
      if (req.path !== '/') return next();
      const q = req.query;
      const scopes = ['userid','kitchenid','mappedpartnerid'].filter(key => q[key]);
      if (scopes.length !== 1) return res.status(403).json({ message: 'Choose your authorized order list.' });
      if (role(req) === 'USER' && q.userid === user && !q.payout) return next();
      if (role(req) === 'KITCHENPARTNER' && q.kitchenid && !q.payout &&
          await ownsKitchen(pool, sql, q.kitchenid, user)) return next();
      if (delivery(req) && q.mappedpartnerid === user) return next();
      return res.status(403).json({ message: 'Order list access denied.' });
    }
    if (req.method === 'POST' && req.path === '/checkout' && role(req) === 'USER') return next();
    if (req.method !== 'PUT' || req.path !== '/') return res.status(403).json({ message: 'Admin authorization required.' });
    const status = req.body.orderstatus;
    const allowed = { USER: ['Cancelled'], KITCHENPARTNER: ['Accepted','Preparing','Ready'],
      PARTNER: ['Assigned','Picked','Delivered'], DELIVERYPARTNER: ['Assigned','Picked','Delivered'] };
    if (!allowed[role(req)]?.includes(status)) return res.status(403).json({ message: 'Order status access denied.' });
    const result = await pool.request().input('accessOrder', sql.VarChar, req.body.orderid)
      .query('SELECT * FROM tbl_dk_orders WHERE orderid = @accessOrder');
    const row = result.recordset[0];
    if (!await canRead(pool, sql, req, row)) return res.status(403).json({ message: 'Order access denied.' });
    if (role(req) === 'USER' && (String(row.paymentstatus).trim().toLowerCase() === 'paid' ||
        !['Placed','Cancelled'].includes(row.orderstatus))) {
      return res.status(409).json({ message: 'This order can no longer be cancelled here.' });
    }
    // Existing delivery clients send their assignment explicitly.
    if (req.body.mappedpartnerid != null) {
      if (!delivery(req) || String(req.body.mappedpartnerid) !== user) {
        return res.status(403).json({ message: 'Delivery assignment access denied.' });
      }
      delete req.body.mappedpartnerid;
    }
    const fields = ['orderid','orderstatus','rejectionreason','cancelIfUnpaid','statusactorrole','statusactorid','statusactorname','luu'];
    if (Object.keys(req.body).some(key => !fields.includes(key))) {
      return res.status(403).json({ message: 'Only order status may be updated.' });
    }
    req.body.statusactorrole = role(req) === 'PARTNER' ? 'DELIVERYPARTNER' : role(req);
    req.body.statusactorid = user;
    req.body.statusactorname = req.auth.name || user;
    req.body.luu = user;
    if (role(req) === 'USER') req.body.cancelIfUnpaid = true;
    next();
  } catch (error) { next(error); }
});

const SERVER_NOW_SQL = "GETDATE()";

const STATUS_TRACKING = {
  Placed: {
    flag: 'orderplaced',
    by: 'orderplacedby',
    time: 'orderplacedtime',
  },
  Accepted: {
    flag: 'orderaccepted',
    by: 'orderacceptedby',
    time: 'orderacceptedtime',
  },
  Preparing: {
    flag: 'orderpreparing',
    by: 'orderpreparingby',
    time: 'orderpreparingtime',
  },
  Ready: {
    flag: 'orderready',
    by: 'orderreadyby',
    time: 'orderreadytime',
  },
  Assigned: {
    flag: 'orderassigned',
    by: 'orderassignedby',
    time: 'orderassignedtime',
  },
  Picked: {
    flag: 'orderpicked',
    by: 'orderpickedby',
    time: 'orderpickedtime',
  },
  Delivered: {
    flag: 'orderdelivered',
    by: 'orderdeliveredby',
    time: 'orderdeliveredtime',
  },
  Cancelled: {
    flag: 'ordercancelled',
    by: 'ordercancelledby',
    time: 'ordercancelledtime',
  },
  Rejected: {
    flag: 'orderrejected',
    by: 'orderrejectedby',
    time: 'orderrejectedtime',
  },
};

const ROLE_STATUS_ACCESS = {
  KITCHENPARTNER: ['Accepted', 'Preparing', 'Ready'],
  DELIVERYPARTNER: ['Assigned', 'Picked', 'Delivered'],
  USER: ['Cancelled'],
  ADMIN: ['Placed', 'Accepted', 'Preparing', 'Ready', 'Assigned', 'Picked', 'Delivered', 'Cancelled', 'Rejected'],
};

const STATUS_TRANSITIONS = {
  placed: ['Accepted', 'Cancelled', 'Rejected'],
  accepted: ['Preparing', 'Cancelled', 'Rejected'],
  preparing: ['Ready', 'Cancelled', 'Rejected'],
  ready: ['Assigned', 'Cancelled', 'Rejected'],
  assigned: ['Picked', 'Cancelled'],
  picked: ['Delivered'],
  delivered: [],
  cancelled: [],
  rejected: [],
};

const normalizeRole = (value) => String(value || '').trim().toUpperCase();

const validateStatusAccess = ({ role, status }) => {
  const normalizedRole = normalizeRole(role);
  const normalizedStatus = String(status || '').trim();
  if (!normalizedRole || !normalizedStatus) return null;

  const allowedStatuses = ROLE_STATUS_ACCESS[normalizedRole];
  if (!allowedStatuses) {
    return `Invalid Dear Kitchen order role: ${role}`;
  }

  if (!allowedStatuses.includes(normalizedStatus)) {
    return `${normalizedRole} cannot update Dear Kitchen order status to ${normalizedStatus}`;
  }

  return null;
};

const isAdmin = (body) => normalizeRole(body.statusactorrole) === 'ADMIN';

const validateStatusTransition = (from, to) => {
  const current = String(from || '').trim().toLowerCase();
  const target = String(to || '').trim();
  if (!current || !target) return 'Current and next order statuses are required';
  if (current === target.toLowerCase()) return null;
  if (!(STATUS_TRANSITIONS[current] || []).includes(target)) {
    return `Invalid Dear Kitchen order status transition from ${from} to ${to}`;
  }
  return null;
};

const isNonNegativeMoney = (value) => Number.isFinite(Number(value)) && Number(value) >= 0;

const validateOrderTotals = ({ itemtotal, deliverycharge, tax, totalamount }) => {
  const values = { itemtotal, deliverycharge, tax, totalamount };
  if (Object.values(values).some((value) => !isNonNegativeMoney(value))) {
    return 'Order monetary values must be non-negative numbers.';
  }
  const expected = Number(itemtotal) + Number(deliverycharge) + Number(tax);
  if (Math.abs(expected - Number(totalamount)) > 0.01) {
    return 'Order total must equal items plus delivery charge plus tax.';
  }
  return null;
};

const addStatusTrackingUpdates = ({ updates, request, status, actor }) => {
  const config = STATUS_TRACKING[String(status || '').trim()];
  if (!config) return;

  updates.push(`${config.flag} = CASE WHEN ${config.flag} IS NULL THEN 1 ELSE ${config.flag} END`);
  updates.push(`${config.by} = CASE WHEN ${config.by} IS NULL THEN @statusactor ELSE ${config.by} END`);
  updates.push(`${config.time} = CASE WHEN ${config.time} IS NULL THEN ${SERVER_NOW_SQL} ELSE ${config.time} END`);
  request.input('statusactor', sql.VarChar, actor || 'System');
};

const addDeliveryPartnerAssignment = ({ updates, request, body, status }) => {
  const role = normalizeRole(body.statusactorrole);
  const partnerId = body.statusactorid || body.mappedpartnerid || body.luu;
  const shouldAssignPartner =
    role === 'DELIVERYPARTNER' &&
    ['Assigned', 'Picked'].includes(String(status || '').trim()) &&
    partnerId &&
    body.mappedpartnerid == null;

  if (!shouldAssignPartner) return;

  updates.push('mappedpartnerid = @assignedpartnerid');
  request.input('assignedpartnerid', sql.VarChar, partnerId);
};

const getStatusUpdateGuard = ({ body, status }) => {
  const role = normalizeRole(body.statusactorrole);
  const normalizedStatus = String(status || '').trim();
  const partnerId = body.statusactorid || body.mappedpartnerid || body.luu;

  if (role === 'DELIVERYPARTNER' && normalizedStatus === 'Assigned') {
    return {
      clause: "orderstatus = 'Ready' AND mappedpartnerid IS NULL",
      partnerId,
      conflictMessage: 'This kitchen order was already accepted by another delivery partner.',
    };
  }

  if (role === 'DELIVERYPARTNER' && normalizedStatus === 'Picked') {
    return {
      clause: "orderstatus = 'Assigned' AND mappedpartnerid = @guardpartnerid",
      partnerId,
      conflictMessage: 'This kitchen order is not assigned to this delivery partner.',
    };
  }

  if (role === 'DELIVERYPARTNER' && normalizedStatus === 'Delivered') {
    return {
      clause: "orderstatus = 'Picked' AND mappedpartnerid = @guardpartnerid",
      partnerId,
      conflictMessage: 'This kitchen order is not assigned to this delivery partner.',
    };
  }

  return null;
};

// GET orders by user, kitchen, or partner
router.get('/', async (req, res, next) => {
  try {
    await poolConnect;

    if (String(req.query.payout || '').toLowerCase() === '1') {
      const filterType = String(req.query.filterType || 'ALL').toUpperCase();
      const fromDate = req.query.fromDate || null;
      const toDate = req.query.toDate || null;
      const mappedpartnerid = req.query.mappedpartnerid || null;

      const result = await pool.request()
        .input('mappedpartnerid', sql.VarChar, mappedpartnerid)
        .input('filterType', sql.VarChar, filterType)
        .input('fromDate', sql.Date, fromDate)
        .input('toDate', sql.Date, toDate)
        .query(`
          DECLARE @Today DATE = CONVERT(DATE, ${SERVER_NOW_SQL});
          DECLARE @StartDate DATE = NULL;
          DECLARE @EndDate DATE = NULL;

          IF @filterType = 'TODAY'
          BEGIN
            SET @StartDate = @Today;
            SET @EndDate = DATEADD(DAY, 1, @Today);
          END
          ELSE IF @filterType = 'TOMORROW'
          BEGIN
            SET @StartDate = DATEADD(DAY, 1, @Today);
            SET @EndDate = DATEADD(DAY, 2, @Today);
          END
          ELSE IF @filterType = 'WEEK'
          BEGIN
            SET @StartDate = DATEADD(DAY, -6, @Today);
            SET @EndDate = DATEADD(DAY, 1, @Today);
          END
          ELSE IF @filterType = 'MONTH'
          BEGIN
            SET @StartDate = DATEFROMPARTS(YEAR(@Today), MONTH(@Today), 1);
            SET @EndDate = DATEADD(MONTH, 1, @StartDate);
          END
          ELSE IF @filterType = 'YEAR'
          BEGIN
            SET @StartDate = DATEFROMPARTS(YEAR(@Today), 1, 1);
            SET @EndDate = DATEADD(YEAR, 1, @StartDate);
          END
          ELSE IF @filterType = 'CUSTOM'
          BEGIN
            SET @StartDate = @fromDate;
            SET @EndDate = CASE WHEN @toDate IS NULL THEN NULL ELSE DATEADD(DAY, 1, @toDate) END;
          END

          SELECT
            o.orderid,
            o.orderid AS productorderid,
            o.userid,
            COALESCE(u.name, o.rcu, 'Client') AS username,
            COALESCE(u.name, o.rcu, 'Client') AS name,
            u.mobile AS usermobile,
            o.kitchenid,
            k.kitchenname,
            o.mappedpartnerid,
            4 AS isdailymilkuser,
            'kitchen_order' AS order_type,
            'Food Delivery' AS type,
            o.orderstatus,
            o.orderdata,
            o.itemtotal,
            o.deliverycharge,
            o.tax,
            o.totalamount,
            o.totalamount AS ordergrandtotal,
            o.deliveryaddress,
            o.deliverycity,
            o.deliverystate,
            o.deliverypincode,
            o.latitude,
            o.longitude,
            o.rcm AS ordertime,
            o.orderdelivered,
            o.orderdeliveredby,
            o.orderdeliveredtime,
            o.partnerpayoutapplicationid,
            o.partnerpayoutapplicationstatus,
            o.partnerpayoutpaid
          FROM dbo.tbl_dk_orders o
          LEFT JOIN dbo.tbl_user u ON u.transid = o.userid
          LEFT JOIN dbo.tbl_dk_kitchens k ON k.kitchenid = o.kitchenid
          WHERE (o.orderstatus = 'Delivered' OR ISNULL(o.orderdelivered, 0) = 1)
            AND o.mappedpartnerid IS NOT NULL
            AND (@mappedpartnerid IS NULL OR o.mappedpartnerid = @mappedpartnerid)
            AND (@StartDate IS NULL OR CONVERT(DATE, ISNULL(o.orderdeliveredtime, o.lum)) >= @StartDate)
            AND (@EndDate IS NULL OR CONVERT(DATE, ISNULL(o.orderdeliveredtime, o.lum)) < @EndDate)
          ORDER BY ISNULL(o.orderdeliveredtime, o.lum) DESC, o.orderid DESC;
        `);
      return res.json({ Response: result.recordset });
    }

    if (req.query.userid) {
      const result = await pool.request()
        .input('userid', sql.VarChar, req.query.userid)
        .query('EXEC sp_dk_GetOrdersByUser @userid;');
      return res.json({ Response: result.recordset });
    }

if (req.query.kitchenid) {
  const result = await pool.request()
    .input('kitchenid', sql.VarChar, req.query.kitchenid)
    .input('orderstatus', sql.NVarChar, req.query.orderstatus || null)
    .input('orderbucket', sql.VarChar, req.query.orderbucket || 'ALL')
    .query('EXEC sp_dk_GetOrdersByKitchen @kitchenid, @orderstatus, @orderbucket;');

  // Older versions of the kitchen list procedure omit payment fields.
  const rows = result.recordset;
  if (rows.some(row => row.paymentmode == null || row.paymentstatus == null)) {
    const payments = await pool.request()
      .input('kitchenid', sql.VarChar, req.query.kitchenid)
      .query('SELECT orderid, paymentmode, paymentstatus FROM tbl_dk_orders WHERE kitchenid = @kitchenid');
    const byId = new Map(payments.recordset.map(row => [String(row.orderid).toLowerCase(), row]));
    for (const row of rows) {
      const payment = byId.get(String(row.orderid).toLowerCase());
      if (payment) {
        row.paymentmode = payment.paymentmode;
        row.paymentstatus = payment.paymentstatus;
      }
    }
  }
  return res.json({ Response: rows });
}

    if (req.query.mappedpartnerid) {
      const result = await pool.request()
        .input('mappedpartnerid', sql.VarChar, req.query.mappedpartnerid)
        .query('EXEC sp_dk_GetOrdersByPartner @mappedpartnerid;');
      return res.json({ Response: result.recordset });
    }

    const result = await pool.request().query('SELECT * FROM tbl_dk_orders;');
    res.json({ Response: result.recordset });
  } catch (err) { next(err); }
});

// GET order detail by orderid
router.get('/:id', async (req, res, next) => {
  try {
    await poolConnect;
    const result = await pool.request()
      .input('orderid', sql.VarChar, req.params.id)
      .query('EXEC sp_dk_GetOrderDetail @orderid;');
    // sp_dk_GetOrderDetail returns two result sets: header (0) and items (1)
    const header = (result.recordsets && result.recordsets[0] && result.recordsets[0][0]) || (result.recordset && result.recordset[0]) || null;
    if (!await canRead(pool, sql, req, header)) {
      return res.status(403).json({ message: 'Order access denied.' });
    }
    const items = (result.recordsets && result.recordsets[1]) || [];
    res.json({ Response: { order: header, items } });
  } catch (err) { next(err); }
});

// CREATE order
const { slotOpen } = require('./kitchenSlot');

function validateKitchenDate(request, body) {
  return request
    .input('kitchenid', sql.VarChar, body.kitchenid)
    .input('deliverydate', sql.Date, body.deliverydate)
    .query(`
      DECLARE @Today DATE = CONVERT(DATE, SWITCHOFFSET(SYSDATETIMEOFFSET(), '+05:30'));

    SELECT
      allowprebooking,
      CASE
        WHEN @deliverydate < @Today THEN 'PAST_DATE'
        WHEN @deliverydate > DATEADD(DAY, 2, @Today) THEN 'BEYOND_LIMIT'
        WHEN @deliverydate > @Today AND ISNULL(allowprebooking, 0) <> 1 THEN 'PREBOOKING_DISABLED'
        ELSE 'OK'
      END AS validationstatus
    FROM dbo.tbl_dk_kitchens
    WHERE kitchenid = @kitchenid;
  `);

const rule = validation.recordset[0];
if (!rule) return res.status(400).json({ message: 'Kitchen not found.' });
    if (rule.validationstatus !== 'OK') {
  return res.status(400).json({
    message:
      rule.validationstatus === 'PAST_DATE'
        ? 'Past delivery dates are not allowed.'
        : rule.validationstatus === 'BEYOND_LIMIT'
          ? 'Pre-orders are allowed only up to 2 days.'
          : 'This kitchen does not accept pre-orders.',
  });
}

function insertKitchenOrder(request, body, orderId) {
  return request.input('orderid', sql.VarChar, orderId)
      .input('userid', sql.VarChar, body.userid)
      .input('kitchenid', sql.VarChar, body.kitchenid)
      .input('slotid', sql.VarChar, body.slotid)
      .input('mealtypeid', sql.VarChar, body.mealtypeid)
      .input('deliverydate', sql.Date, body.deliverydate)
      .input('deliveryaddress', sql.NVarChar, body.deliveryaddress)
      .input('deliverycity', sql.NVarChar, body.deliverycity)
      .input('deliverystate', sql.NVarChar, body.deliverystate)
      .input('deliverypincode', sql.VarChar, body.deliverypincode)
      .input('latitude', sql.Decimal(10, 7), body.latitude)
      .input('longitude', sql.Decimal(10, 7), body.longitude)
      .input('specialinstructions', sql.NVarChar, body.specialinstructions)
      // Default monetary fields to 0 when not provided
      .input('itemtotal', sql.Decimal(10, 2), body.itemtotal ?? 0)
      .input('deliverycharge', sql.Decimal(10, 2), body.deliverycharge ?? 0)
      .input('tax', sql.Decimal(10, 2), body.tax ?? 0)
      .input('totalamount', sql.Decimal(10, 2), body.totalamount ?? 0)
      .input('paymentmode', sql.NVarChar, body.paymentmode)
      .input('rcu', sql.VarChar, body.rcu)
      .input('orderdata', sql.NVarChar(sql.MAX), body.orderdata || null)
      .query(`
        INSERT INTO tbl_dk_orders
          (orderid, userid, kitchenid, mappedpartnerid, slotid, mealtypeid, deliverydate, deliveryaddress, deliverycity, deliverystate, deliverypincode, latitude, longitude, specialinstructions, itemtotal, deliverycharge, tax, totalamount, paymentmode, paymentstatus, orderstatus, orderplaced, orderplacedby, orderplacedtime, rcu, rcm, orderdata)
        OUTPUT INSERTED.*
        VALUES
          (@orderid, @userid, @kitchenid, NULL, @slotid, @mealtypeid, @deliverydate, @deliveryaddress, @deliverycity, @deliverystate, @deliverypincode, @latitude, @longitude, @specialinstructions, @itemtotal, @deliverycharge, @tax, @totalamount, @paymentmode, 'Pending', 'Placed', 1, @rcu, ${SERVER_NOW_SQL}, @rcu, ${SERVER_NOW_SQL}, @orderdata);
      `);
}

// A checkout ID is a UUID. Older clients prefix it with DK-.
router.post('/checkout', async (req, res, next) => {
  const body = req.body;
  const orderId = String(body.orderid || '').replace(/^DK-/i, '');
  const userId = String(req.auth?.userId || '');
  if (!userId || userId !== String(body.userid)) {
    return res.status(403).json({ message: 'Sign in to place your order.' });
  }
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(orderId) ||
      !body.kitchenid || !body.slotid || !body.mealtypeid || !body.deliverydate ||
      !body.deliveryaddress || !Array.isArray(body.items) || !body.items.length ||
      body.items.some(item => !item?.itemid || !Number.isSafeInteger(item.quantity) || item.quantity < 1)) {
    return res.status(400).json({ message: 'Check the delivery details and items.' });
  }

  const transaction = new sql.Transaction(pool);
  try {
    await poolConnect;
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    const existing = await new sql.Request(transaction)
      .input('orderid', sql.VarChar, orderId)
      .query('SELECT * FROM tbl_dk_orders WITH (UPDLOCK, HOLDLOCK) WHERE orderid = @orderid');
    const saved = existing.recordset[0];
    if (saved) {
      await transaction.rollback();
      if (String(saved.userid) !== userId || saved.orderstatus === 'Cancelled' ||
          saved.orderdata !== body.orderdata || saved.deliveryaddress !== body.deliveryaddress ||
          Number(saved.totalamount) !== Number(body.totalamount)) {
        return res.status(409).json({ message: 'Checkout changed. Check My Orders before starting again.' });
      }
      return res.json({ Response: { order: saved } });
    }

    const validation = await validateKitchenDate(new sql.Request(transaction), body);
    if (validation.recordset[0]?.validationstatus !== 'OK') {
      await transaction.rollback();
      return res.status(409).json({ message: 'Choose an available delivery date for this kitchen.' });
    }
    const lines = [];
    let subtotal = 0;
    for (const item of body.items) {
      const menu = await new sql.Request(transaction)
        .input('item', sql.VarChar, item.itemid)
        .input('kitchen', sql.VarChar, body.kitchenid)
        .input('meal', sql.VarChar, body.mealtypeid)
        .input('slot', sql.VarChar, body.slotid)
        .query(`
          SELECT i.itemname, i.price, i.isveg, t.slottime
          FROM tbl_dk_menuitems i
          JOIN tbl_dk_kitchens k ON k.kitchenid = i.kitchenid
          JOIN tbl_dk_menucategories c ON c.categoryid = i.categoryid
          JOIN tbl_dk_timeslots t ON t.kitchenid = k.kitchenid AND t.mealtypeid = c.mealtypeid
          WHERE i.itemid = @item AND i.kitchenid = @kitchen AND c.mealtypeid = @meal
            AND c.isactive = 1 AND t.slotid = @slot AND t.isactive = 1 AND k.isactive = 1 AND i.isavailable = 1;
        `);
      const product = menu.recordset[0];
      if (!product || product.price == null || !slotOpen(product.slottime, validation.recordset[0].dayOffset)) {
        await transaction.rollback();
        return res.status(409).json({ message: 'Meal or delivery slot unavailable. Refresh the menu.' });
      }
      subtotal += Math.round(Number(product.price) * 100) * item.quantity;
      lines.push({ ...item, ...product });
    }
    const fee = Number(process.env.DEAR_KITCHEN_DELIVERY_CHARGE || 20);
    const tax = Math.round(subtotal * Number(process.env.DEAR_KITCHEN_TAX_PERCENTAGE || 0) / 100);
    const total = subtotal + tax + Math.round(fee * 100);
    if (total !== Math.round(Number(body.totalamount) * 100)) {
      await transaction.rollback();
      return res.status(409).json({ message: 'The amount changed. Refresh your cart before paying.' });
    }
    const result = await insertKitchenOrder(new sql.Request(transaction), {
      ...body, tax: tax / 100, itemtotal: subtotal / 100, deliverycharge: fee, totalamount: total / 100, paymentmode: 'Razorpay',
    }, orderId);
    for (const line of lines) {
      await new sql.Request(transaction)
        .input('orderid', sql.VarChar, orderId)
        .input('itemid', sql.VarChar, line.itemid)
        .input('name', sql.NVarChar, line.itemname)
        .input('price', sql.Decimal(10, 2), line.price)
        .input('quantity', sql.Int, line.quantity)
        .input('veg', sql.Int, line.isveg)
        .input('rcu', sql.VarChar, body.rcu)
        .query(`
          INSERT INTO tbl_dk_orderitems
            (orderitemid, orderid, itemid, itemname, price, quantity, isveg, rcu, rcm)
          VALUES (NEWID(), @orderid, @itemid, @name, @price, @quantity, @veg, @rcu, ${SERVER_NOW_SQL});
        `);
    }
    await transaction.commit();
    res.status(201).json({ Response: { order: result.recordset[0] } });
  } catch (error) {
    await transaction.rollback().catch(() => {});
    next(error);
  }
});

router.post('/', async (req, res, next) => {
  try {
    await poolConnect;

    const validation = await validateKitchenDate(pool.request(), req.body);
    const rule = validation.recordset[0];
    if (!rule) return res.status(400).json({ message: 'Kitchen not found.' });
    if (rule.validationstatus !== 'OK') {
      return res.status(400).json({
        message:
          rule.validationstatus === 'PAST_DATE'
            ? 'Past delivery dates are not allowed.'
            : rule.validationstatus === 'BEYOND_LIMIT'
              ? 'Pre-orders are allowed only up to 2 days.'
              : 'This kitchen does not accept pre-orders.',
      });
    }
    const result = await insertKitchenOrder(pool.request(), req.body, require('crypto').randomUUID());
    res.status(201).json(result.recordset);
  } catch (err) { next(err); }
});

// UPDATE order by orderid in body
router.put('/', async (req, res, next) => {
  try {
    const id = req.body.orderid;
    const nextStatus = req.body.orderstatus;
    const role = normalizeRole(req.body.statusactorrole);
    if (!id) return res.status(400).json({ message: 'Order id is required.' });
    if (!role) return res.status(403).json({ message: 'A Dear Kitchen order actor role is required.' });
    const actor = req.body.statusactorname || req.body.statusactorid || req.body.luu || req.body.updatedby || req.body.mappedpartnerid || 'System';
    const statusGuard = getStatusUpdateGuard({
      body: req.body,
      status: nextStatus,
    });
    if (statusGuard && !statusGuard.partnerId) {
      return res.status(400).json({ message: 'Delivery partner id is required for this status update.' });
    }

    const totalsError = validateOrderTotals({
      itemtotal: req.body.itemtotal ?? 0,
      deliverycharge: req.body.deliverycharge ?? 0,
      tax: req.body.tax ?? 0,
      totalamount: req.body.totalamount ?? 0,
    });
    if (totalsError) return res.status(400).json({ message: totalsError });

    const accessError = validateStatusAccess({
      role: req.body.statusactorrole,
      status: nextStatus,
    });
    if (accessError) {
      return res.status(403).json({ message: accessError });
    }

    await poolConnect;
    const currentResult = await pool.request()
      .input('orderid', sql.VarChar, id)
      .query('SELECT TOP 1 userid, orderstatus FROM dbo.tbl_dk_orders WHERE orderid = @orderid;');
    const currentOrder = currentResult.recordset?.[0];
    if (!currentOrder) return res.status(404).json({ message: 'Not found' });

    if (nextStatus) {
      const transitionError = validateStatusTransition(currentOrder.orderstatus, nextStatus);
      if (transitionError) return res.status(409).json({ message: transitionError });
    }

    if (!isAdmin(req.body) && role === 'USER') {
      const actorId = String(req.body.statusactorid || req.body.userid || '').trim();
      if (!actorId || actorId !== String(currentOrder.userid || '').trim()) {
        return res.status(403).json({ message: 'Customers may update only their own Dear Kitchen orders.' });
      }
    }

    const protectedFields = ['userid', 'kitchenid', 'mappedpartnerid', 'itemtotal', 'deliverycharge', 'tax', 'totalamount', 'paymentmode', 'paymentstatus', 'partnerpayoutapplicationid', 'partnerpayoutapplicationstatus', 'partnerpayoutpaid'];
    if (!isAdmin(req.body) && protectedFields.some((field) => req.body[field] != null)) {
      return res.status(403).json({ message: 'Only an administrator may edit ownership, payment, totals, or payout fields.' });
    }

    const fields = ['userid', 'kitchenid', 'mappedpartnerid', 'slotid', 'mealtypeid', 'deliverydate', 'deliveryaddress', 'deliverycity', 'deliverystate', 'deliverypincode', 'latitude', 'longitude', 'specialinstructions', 'itemtotal', 'deliverycharge', 'tax', 'totalamount', 'paymentmode', 'paymentstatus', 'orderstatus', 'rejectionreason', 'partnerpayoutapplicationid', 'partnerpayoutapplicationstatus', 'partnerpayoutpaid', 'orderdata', 'luu'];
    const updates = [];
    const request = pool.request();
    request.input('orderid', sql.VarChar, id);
    if (statusGuard?.partnerId) {
      request.input('guardpartnerid', sql.VarChar, statusGuard.partnerId);
    }

    fields.forEach(f => {
      if (req.body[f] != null) {
        updates.push(`${f} = @${f}`);
        if (f === 'deliverydate') request.input(f, sql.Date, req.body[f]);
        else if (['latitude', 'longitude', 'itemtotal', 'deliverycharge', 'tax', 'totalamount'].includes(f)) request.input(f, sql.Decimal(10, 2), req.body[f]);
        else if (['userid', 'kitchenid', 'mappedpartnerid', 'slotid', 'mealtypeid', 'deliverypincode', 'partnerpayoutapplicationid', 'partnerpayoutapplicationstatus', 'partnerpayoutpaid', 'luu'].includes(f)) request.input(f, sql.VarChar, req.body[f]);
        else if (f === 'orderdata') request.input(f, sql.NVarChar(sql.MAX), req.body[f]);
        else request.input(f, sql.NVarChar, req.body[f]);
      }
    });

    addStatusTrackingUpdates({
      updates,
      request,
      status: nextStatus,
      actor,
    });

    addDeliveryPartnerAssignment({
      updates,
      request,
      body: req.body,
      status: nextStatus,
    });

    if (updates.length === 0) return res.status(400).json({ message: 'No fields provided to update' });
    const setClause = updates.join(', ') + `, lum = ${SERVER_NOW_SQL}`;
    const fulfillment = ['accepted', 'preparing', 'ready', 'assigned', 'picked', 'delivered']
      .includes(String(nextStatus || '').trim().toLowerCase());
    // Never advance an unpaid online order, even from an outdated partner screen.
    const paymentGuard = fulfillment
      ? " AND (UPPER(LTRIM(RTRIM(paymentmode))) IN ('COD','CASH ON DELIVERY') OR UPPER(LTRIM(RTRIM(paymentstatus))) = 'PAID') AND orderstatus NOT IN ('Cancelled','Rejected')"
      : req.body.cancelIfUnpaid === true ? " AND ISNULL(paymentstatus, '') <> 'Paid'" : '';
    request.input('accessUser', sql.VarChar, req.auth.userId);
    const accessGuard = role(req) === 'ADMIN' ? '' : role(req) === 'USER'
      ? " AND userid = @accessUser AND orderstatus IN ('Placed','Cancelled')"
      : role(req) === 'KITCHENPARTNER'
        ? " AND EXISTS (SELECT 1 FROM tbl_dk_kitchens k WHERE k.kitchenid = tbl_dk_orders.kitchenid AND k.partneruserid = @accessUser)"
        : '';
    const previous = { Accepted: 'Placed', Preparing: 'Accepted', Ready: 'Preparing' };
    const transitionGuard = role(req) === 'KITCHENPARTNER' && previous[nextStatus]
      ? " AND orderstatus = @previousStatus" : '';
    if (transitionGuard) request.input('previousStatus', sql.VarChar, previous[nextStatus]);
    const whereClause = statusGuard
      ? `orderid = @orderid AND ${statusGuard.clause}`
      : 'orderid = @orderid';
    const result = await request.query(`
      UPDATE tbl_dk_orders
      SET ${setClause}
      WHERE ${whereClause}${paymentGuard}${accessGuard}${transitionGuard};
      SELECT @@ROWCOUNT AS affected;
    `);
    if (result.recordset[0].affected === 0) {
      if (fulfillment && !statusGuard) return res.status(409).json({ message: 'Check payment and refresh the order before proceeding.' });
      return res.status(statusGuard ? 409 : 404).json({ message: statusGuard?.conflictMessage || 'Not found' });
    }
    res.json({ message: 'Updated successfully' });
  } catch (err) { next(err); }
});

// DELETE order by orderid in body
router.delete('/', async (req, res, next) => {
  try {
    const id = req.body.orderid;
    if (!id) return res.status(400).json({ message: 'Order id is required.' });
    if (!isAdmin(req.body)) return res.status(403).json({ message: 'Only an administrator may delete Dear Kitchen orders.' });
    await poolConnect;
    const result = await pool.request()
      .input('orderid', sql.VarChar, id)
      .query(`
        DELETE FROM tbl_dk_orders
        WHERE orderid = @orderid;
        SELECT @@ROWCOUNT AS affected;
      `);
    if (result.recordset[0].affected === 0) return res.status(404).json({ message: 'Not found' });
    res.json({ message: 'Deleted successfully' });
  } catch (err) { next(err); }
});

module.exports = router;
