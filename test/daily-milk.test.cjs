// node --test test/daily-milk.test.cjs
// Exercise the real JWT middleware and Express handlers without external services.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');

process.env.JWT_SECRET = randomUUID();
process.env.RAZORPAY_KEY_ID = 'fixture';
process.env.RAZORPAY_KEY_SECRET = 'fixture';
process.env.ORDER_DELIVERY_CHARGE = '20';
process.env.DEAR_KITCHEN_DELIVERY_CHARGE = '20';
process.env.DEAR_KITCHEN_TAX_PERCENTAGE = '0';
function stub(name, exports) {
  require.cache[require.resolve(name)] = { loaded: true, exports };
}

let orders = 0;
let writes = 0;
let assigned = true;
let unavailable = false;
const deliveryDates = [];
const checkoutLines = [];
const variantid = randomUUID();
const variant = { variantid, stockquantity: 20, sellingprice: 50, maxorderquantity: 10, isactive: 1 };
const cartItem = { variantid, quantity: 20, orderquantity: 2, price: 50 };
const pending = { productorderid: 'checkout', orderdata: JSON.stringify([cartItem]), itemtotal: 100,
  computeditemtotal: 100, deliverycharge: 20, userid: 'customer', razorpay_order_id: 'existing' };
const approvedBookings = [];
let inventory;
let kitchenPaid = false;
class BookingRequest {
  args = {};
  input(key, ...values) { this.args[key] = values.at(-1); return this; }
  async query(sql) {
    if (inventory) {
      if (sql.includes('SELECT stockdeducted')) return { recordset: [inventory.order] };
      if (sql.includes('SUM(CAST(orderquantity')) return { recordset: inventory.lines };
      if (sql.includes('SELECT stockquantity')) return { recordset: [inventory.stock[this.args.variantid]] };
      if (sql.includes('SET stockquantity')) inventory.stock[this.args.variantid].stockquantity -= this.args.quantity;
      if (sql.includes('SET stockdeducted')) inventory.order.stockdeducted = 1;
      if (sql.includes('Stock Issue - Refund Pending')) inventory.order.orderstatus = 'Stock Issue - Refund Pending';
      return { recordset: [] };
    }
    if (sql.includes('UPDATE b SET status')) {
      approvedBookings.push(this.args.booking);
      return { recordset: [{ affected: 1 }] };
    }
    if (sql.includes('FROM tbl_dk_orders WITH')) return { recordset: [] };
    if (sql.includes('AS validationstatus')) return { recordset: [{ validationstatus: 'OK', dayOffset: 1 }] };
    if (sql.includes('FROM tbl_dk_menuitems')) return { recordset: [{ price: 50, itemname: 'Meal', isveg: 1, slottime: '09:00 AM' }] };
    if (sql.includes('INSERT INTO tbl_dk_orderitems')) checkoutLines.push(this.args);
    if (sql.includes('INSERT INTO tbl_dailymilkstatus')) deliveryDates.push(this.args.date);
    return { recordset: [this.args] };
  }
}
const rows = ['p1', 'p2', null].map(mappedpartnerid => ({ mappedpartnerid }));
stub('dotenv', { config() {} });
stub('razorpay', class {
  orders = { create: async data => {
    orders++;
    return { ...data, id: 'test-order' };
  } };
});
stub('../src/config/db_dearbasket', {
  poolConnect: Promise.resolve(),
  sql: {
    VarChar: () => {}, NVarChar: () => {}, Decimal: () => {}, Date: 'date',
    ISOLATION_LEVEL: { SERIALIZABLE: 4 },
    Request: BookingRequest,
    Transaction: class { begin() {} commit() {} rollback() {} },
  },
  pool: { request() {
    const args = {};
    return {
      input(key, type, value) { args[key] = value; return this; },
      async query(sql) {
        if (sql.includes('fn_dailymilkaccountsdashboard')) {
          assert.match(sql, /b.transid = a.dailymilkstatusid AND b.userid = a.userid/);
          return { recordset: [
            { received_fullamount: 50, booking_paidamount: 50, payment_status: 0 },
            { received_fullamount: 160, booking_paidamount: 120, payment_status: 1 },
            { received_fullamount: 50, booking_paidamount: null, payment_status: 1 },
            { received_fullamount: 0, booking_paidamount: 0, payment_status: 1 },
          ] };
        }
        if (sql.includes('AS received_fullamount') && sql.includes('OUTER APPLY')) {
          assert.match(sql, /s.cancelled IS NULL/);
          assert.match(sql, /TRY_CONVERT\(int, s.received\) = 1/);
          assert.match(sql, /s.adjustedquantity/);
          assert.match(sql, /s.extra/);
          assert.match(sql, /b.deliverytype.*u.milkdeliverytype/);
          return { recordset: sql.includes('WHERE b.mappedpartnerid = @partnerId')
            ? rows.filter(r => r.mappedpartnerid === args.partnerId) : rows };
        }
        if (sql.includes('WHERE orderid = @accessOrder')) return { recordset: [{
          kitchenid: 'kitchen', userid: 'customer', paymentstatus: kitchenPaid ? 'Paid' : 'Pending', orderstatus: 'Placed'
        }] };
        if (sql.includes('FROM tbl_dk_kitchens') && sql.includes('@accessKitchen')) return { recordset: [{ kitchenid: 'kitchen' }] };
        if (sql.includes('UPDATE tbl_dk_orders')) {
          assert.match(sql, /WHERE .*paymentstatus.*PAID/);
          assert.match(sql, /CASH ON DELIVERY/);
          return { recordset: [{ affected: Number(kitchenPaid) }] };
        }
        if (sql.includes('FROM dbo.tbl_productvariants')) return { recordset: [variant] };
        if (sql.includes('AS computeditemtotal')) return { recordset: [pending] };
        if (sql.includes('FROM dbo.tbl_product_order_details')) return { recordset: [cartItem] };
        if (sql.includes('@existingProductOrderId')) return { recordset: [] };
        if (sql.includes('FROM dbo.tbl_user') && sql.includes('deliveryaddress')) {
          return { recordset: [{ name: 'Customer', deliveryaddress: 'Old address' }] };
        }
        if (sql.includes('b.mappedpartnerid = @partner')) {
          return { recordset: args.partner === 'p1' ? [{ transid: 'milk' }] : [] };
        }
        if (sql.includes('INSERT INTO tbl_product_orders')) return { recordset: [args] };
        if (sql.includes('FROM dbo.tbl_dailymilkproducts')) {
          return { recordset: [{ name: 'Milk', price: 50, milkdeliverytype: 'Evening' }] };
        }
        if (sql.includes('SELECT TOP 1 mappedpartnerid')) return { recordset: [] };
        if (sql.includes('fn_DailyMilkDashboard')) {
          assert.equal(args.FromDate, '2026-12-14');
          assert.equal(args.ToDate, '2026-12-15');
          if (!sql.includes('WHERE mappedpartnerid = @PartnerId')) return { recordset: rows };
          assert.ok(args.PartnerId);
          return { recordset: rows.filter(row => row.mappedpartnerid === args.PartnerId) };
        }
        if (sql.includes('JOIN dbo.tbl_user')) {
          assert.equal(args.userid, 'customer');
          assert.match(sql, /p.transid = u.mappedpartnerid/);
          assert.match(sql, /p.status = 1/);
          if (unavailable) throw new Error('mapping unavailable');
          return { recordset: assigned ? [{ transid: 'p1' }] : [] };
        }
        if (/INSERT INTO|UPDATE dbo/.test(sql)) writes++;
        else assert.match(sql, /FROM dbo.tbl_dailymilkregistration/);
        return { recordset: [] };
      },
    };
  } },
});

const { issueAccessToken } = require('../src/routes/dearbasket/auth/jwt');
const app = express();
app.use(express.json());
app.use(require('../src/routes/dearbasket/middleware/authenticate'));
app.use(require('../src/routes/dearbasket/middleware/authorizeRequest'));
app.use('/DailyMilkStatus', require('../src/routes/dearbasket/DailyMilkStatus'));
app.use('/DailyMilkBooking', require('../src/routes/dearbasket/DailyMilkBooking'));
app.use('/DearKitchen/Orders', require('../src/routes/dearbasket/Dear-Kitchen/DK_Orders'));
app.use('/ProductOrder', require('../src/routes/dearbasket/ProductOrder'));
app.use('/User', require('../src/routes/dearbasket/User'));
app.use('/Payment', require('../src/routes/dearbasket/Payment'));
app.use((err, req, res, next) => res.status(500).json({ message: err.message }));
let server;
before(async () => {
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
});
after(() => server.close());

async function call(path, role, id, payload, method = payload ? 'POST' : 'GET') {
  const headers = { 'Content-Type': 'application/json' };
  if (role) headers.Authorization = 'Bearer ' + issueAccessToken({ usertype: role, transid: id });
  const res = await fetch('http://127.0.0.1:' + server.address().port + path, {
    method, headers,
    body: payload && JSON.stringify(payload),
  });
  return { status: res.status, body: await res.json() };
}

const dashboard = '/DailyMilkStatus/Dashboard?from=2026-12-14&to=2026-12-15';
test('partner milk collections only include the authenticated route', async () => {
  const path = '/DailyMilkBooking/with-delivery-type?partnerId=p2';
  for (const role of ['PARTNER', 'DELIVERYPARTNER']) {
    assert.deepEqual((await call(path, role, 'p1')).body.Response, [rows[0]]);
  }
  assert.equal((await call(path, 'USER', 'customer')).status, 403);
  assert.deepEqual((await call(path, 'ADMIN', 'a')).body.Response, rows);
});
test('checkout uses the submitted address and checks eligibility for free delivery', async () => {
  const order = {
    userid: 'customer', productorderid: 'order', rcu: 'customer', deliveryaddress: 'New address',
    deliverycity: 'Chennai', deliverystate: 'TN', deliverypincode: '600001',
    latitude: '13', longitude: '80', orderdata: JSON.stringify([cartItem]),
  };
  const checkout = () => call('/ProductOrder', 'USER', 'customer', order);
  const fast = await checkout();
  assert.equal(fast.status, 201, JSON.stringify(fast.body));
  assert.equal(fast.body.order.deliveryaddress, 'New address');
  assert.equal(fast.body.order.deliverycharge, 20);
  assert.equal(fast.body.order.itemtotal, 100);
  assert.equal(fast.body.order.paymentstatus, 'Pending');
  order.isdailymilkuser = 1;
  order.mappedpartnerid = 'other';
  assert.equal((await checkout()).status, 409);
  order.mappedpartnerid = 'p1';
  const milk = await checkout();
  assert.equal(milk.status, 201);
  assert.equal(milk.body.order.deliverycharge, 0);
});
test('new starts follow IST cutoff, keep assigned shift and allow continuous renewal', async t => {
  const clock = t.mock.method(Date, 'now', () => Date.parse('2026-12-14T15:59:59Z'));
  const book = (start, end, renewal = 0) => call('/DailyMilkBooking', 'USER', 'customer', {
    userid: 'customer', transid: 'test', bookingid: 'test', rcu: 'customer',
    productname: 'Milk', productid: 'milk', price: 50, quantity: 1,
    bookingstartdate: start, bookingenddate: end, renewal, deliverytype: 'Morning',
  });
  const tomorrow = await book('2026-12-15', '2027-01-13');
  assert.equal(tomorrow.status, 201);
  assert.equal(tomorrow.body.booking.deliverytype, 'Evening');
  assert.equal(deliveryDates.length, 30);
  assert.equal(deliveryDates.at(-1), '2027-01-13');
  clock.mock.mockImplementation(() => Date.parse('2026-12-14T16:00:00Z'));
  const late = await book('2026-12-15', '2027-01-13');
  assert.equal(late.status, 400);
  assert.match(late.body.message, /2026-12-16/);
  assert.equal(deliveryDates.length, 30);
  assert.equal((await book('2026-12-16', '2027-01-14')).status, 201);
  const renewal = await book('2026-12-15', '2027-01-13', 1);
  assert.equal(renewal.status, 201);
  assert.equal(renewal.body.booking.deliverytype, 'Morning');
});
test('admin accounts reconcile delivered value against the exact booking', async () => {
  const result = await call('/DailyMilkStatus/DailyMilkAccountsDashboard', 'ADMIN', 'admin');
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.Response.map(row =>
    [row.paidamount, row.balanceamount, row.payment_status]), [
    [50, 0, 1], [120, 40, 0], [null, null, null], [0, 0, null],
  ]);
});

test('partners see only their own rows, admins retain the full dashboard', async () => {
  const partner = await call(dashboard + '&partnerid=p2', 'PARTNER', 'p1');
  assert.equal(partner.status, 200);
  assert.deepEqual(partner.body.Response, [rows[0]]);
  assert.deepEqual((await call(dashboard, 'DELIVERYPARTNER', 'p2')).body.Response, [rows[1]]);
  assert.deepEqual((await call(dashboard, 'PARTNER', 'p3')).body.Response, []);
  assert.deepEqual((await call(dashboard, 'ADMIN', 'admin')).body.Response, rows);
});
test('dashboard role restrictions and accounts permissions remain in place', async () => {
  assert.equal((await call(dashboard)).status, 401);
  for (const role of ['USER', 'KITCHENPARTNER']) {
    assert.equal((await call(dashboard, role, 'a')).status, 403);
  }
  assert.equal((await call('/DailyMilkStatus/DailyMilkAccountsDashboard', 'PARTNER', 'p1')).status, 403);
});

const lookup = '/User/daily-milk-partner/customer';
const registration = { userid: 'customer', name: 'Test', dob: '1999-01-01', address: 'Test', mobile: '0000000000' };
const pay = id => call('/Payment/dailymilk-deposit/create-order', 'USER', id, { registration });
test('customer checkout accepts correct totals and saves one kitchen line', async () => {
  const path = '/DearKitchen/Orders/checkout';
  const order = {
    userid: 'customer', orderid: randomUUID(), kitchenid: 'k', slotid: 's', mealtypeid: 'm',
    deliveryaddress: 'Test', deliverydate: '2026-12-15', rcu: 'customer',
    totalamount: 70, items: [{ itemid: 'meal', quantity: 1 }],
  };
  assert.equal((await call(path, 'USER', 'other', order)).status, 403);
  assert.equal((await call(path, 'USER', 'customer', { ...order, totalamount: 50 })).status, 409);
  const result = await call(path, 'USER', 'customer', order);
  assert.equal(result.status, 201, JSON.stringify(result.body));
  assert.equal(result.body.Response.order.orderid, order.orderid);
  assert.equal(checkoutLines.length, 1);
  assert.equal(checkoutLines[0].orderid, order.orderid);
});
test('milk approval requires the selected booking ID and an admin', async () => {
  const path = '/DailyMilkBooking/DailyMilkStatusUpdate';
  const body = { transid: 'registration', userid: 'customer', status: 1 };
  assert.equal((await call(path, 'ADMIN', 'a', body, 'PUT')).status, 400);
  body.dailymilkbookingid = 'selected';
  assert.equal((await call(path, 'USER', 'customer', body, 'PUT')).status, 403);
  const approved = await call(path, 'ADMIN', 'a', body, 'PUT');
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  assert.deepEqual(approvedBookings, ['selected']);
});
test('assignment is private and rechecked before any deposit or gateway order', async () => {
  assert.equal((await call(lookup)).status, 401);
  assert.equal((await call(lookup, 'USER', 'other')).status, 403);
  assert.equal((await pay('other')).status, 403);
  assert.deepEqual(await call(lookup, 'USER', 'customer'), { status: 200, body: { assigned: true } });
  assigned = false;
  assert.equal((await pay('customer')).status, 409);
  assert.deepEqual((await call(lookup, 'USER', 'customer')).body, { assigned: false });
  unavailable = true;
  assert.equal((await pay('customer')).status, 500);
  assert.equal(writes, 0);
  assert.equal(orders, 0);
  unavailable = false;
  assigned = true;
  const result = await pay('customer');
  assert.equal(result.status, 200);
  assert.equal(result.body.Response.amount, 19900);
  assert.equal(orders, 1);
});

test('payment retries check current price, stock, line totals and cancellation before Razorpay', async () => {
  const pay = () => call('/Payment/create-order', 'USER', 'customer',
    { orderType: 'GROCERY', orderId: pending.productorderid, userId: 'customer' });
  const initial = await pay();
  assert.equal(initial.status, 200, JSON.stringify(initial.body));
  assert.equal(initial.body.Response.amount, 12000);
  for (const [target, key, value] of [[variant,'sellingprice',60], [variant,'stockquantity',1],
    [variant,'isactive',0], [variant,'maxorderquantity',1], [pending,'itemtotal',1000],
    [pending,'computeditemtotal',50], [pending,'ordercancelled',1], [pending,'paymentstatus','Paid']]) {
    const old = target[key];
    target[key] = value;
    try { assert.equal((await pay()).status, 409, key); } finally { target[key] = old; }
  }
});

test('missing, partial, invalid or over-limit grocery lines cannot start checkout', () => {
  const { cartLines, reconcile } = require('../src/routes/dearbasket/groceryCheckout');
  for (const count of [undefined, -1, 0, 1.5]) {
    assert.equal(cartLines([{ ...cartItem, orderquantity: count }]), null);
  }
  assert.ok(reconcile(cartLines([cartItem]), [variant], pending, []).error);
  assert.ok(reconcile(cartLines([cartItem]), [variant], pending, [{ ...cartItem, orderquantity: 1 }]).error);
  assert.ok(reconcile(cartLines([cartItem, { ...cartItem, orderquantity: 9 }]), [variant]).error);
});

test('Foodie respects the IST slot boundary, midnight, and future dates', () => {
  const { slotOpen } = require('../src/routes/dearbasket/Dear-Kitchen/kitchenSlot');
  const now = Date.parse('2026-12-15T08:30:00Z');
  for (const time of ['09:00 AM', '1:59 PM - 3:00 PM', '12:00 AM', '1970-01-01T09:00:00.000Z']) {
    assert.equal(slotOpen(time, 0, now), false, time);
    assert.equal(slotOpen(time, 1, now), true);
  }
  assert.equal(slotOpen('2:00 PM', 0, now), true);
  assert.equal(slotOpen('14:01', 0, now), true);
  assert.equal(slotOpen('14:01', -1, now), false);
});

test('kitchen acceptance uses the conditional payment update and reports conflicts', async () => {
  const accept = () => call('/DearKitchen/Orders', 'KITCHENPARTNER', 'k', {
    orderid: 'meal', orderstatus: 'Accepted', statusactorrole: 'KITCHENPARTNER'
  }, 'PUT');
  assert.equal((await accept()).status, 409);
  kitchenPaid = true;
  assert.equal((await accept()).status, 200);
});

test('payment and webhook retries deduct once, shortages never partially deduct', async () => {
  const source = require('node:fs').readFileSync(require.resolve('../src/routes/dearbasket/Payment'), 'utf8');
  const deduct = Function('sql', 'IST_NOW_SQL', source.slice(source.indexOf('async function deductOrderStock'),
    source.indexOf('async function markOrderPaid')) + ';return deductOrderStock')(
      require('../src/config/db_dearbasket').sql, 'GETDATE()');
  inventory = { order: {}, stock: { a: { stockquantity: 20, isactive: 1 }, b: { stockquantity: 0, isactive: 1 } },
    lines: [{ variantid: 'a', quantity: 2 }] };
  try {
    assert.equal((await deduct({}, 'test')).deducted, true);
    assert.equal((await deduct({}, 'test')).alreadyDeducted, true);
    assert.equal(inventory.stock.a.stockquantity, 18);
    inventory.order = {};
    inventory.lines.push({ variantid: 'b', quantity: 1 });
    assert.equal((await deduct({}, 'other')).deducted, false);
    assert.equal((await deduct({}, 'other')).flaggedForRefund, true);
    assert.equal(inventory.stock.a.stockquantity, 18);
    inventory.order = { ordercancelled: 1 };
    assert.equal((await deduct({}, 'cancelled')).cancelled, true);
    inventory.order = {};
    inventory.lines = [];
    assert.equal((await deduct({}, 'empty')).deducted, false);
    assert.equal(inventory.order.orderstatus, 'Stock Issue - Refund Pending');
  } finally { inventory = null; }
});
