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
function stub(name, exports) {
  require.cache[require.resolve(name)] = { loaded: true, exports };
}

let orders = 0;
let writes = 0;
let assigned = true;
let unavailable = false;
const deliveryDates = [];
class BookingRequest {
  args = {};
  input(key, ...values) { this.args[key] = values.at(-1); return this; }
  async query(sql) {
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
    VarChar: () => {}, NVarChar: () => {}, Date: 'date',
    Request: BookingRequest,
    Transaction: class { begin() {} commit() {} rollback() {} },
  },
  pool: { request() {
    const args = {};
    return {
      input(key, type, value) { args[key] = value; return this; },
      async query(sql) {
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
app.use('/User', require('../src/routes/dearbasket/User'));
app.use('/Payment', require('../src/routes/dearbasket/Payment'));
app.use((err, req, res, next) => res.status(500).json({ message: err.message }));
let server;
before(async () => {
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
});
after(() => server.close());

async function call(path, role, id, registration) {
  const headers = { 'Content-Type': 'application/json' };
  if (role) headers.Authorization = 'Bearer ' + issueAccessToken({ usertype: role, transid: id });
  const res = await fetch('http://127.0.0.1:' + server.address().port + path, {
    method: registration ? 'POST' : 'GET', headers,
    body: registration && JSON.stringify(path === '/DailyMilkBooking' ? registration : { registration }),
  });
  return { status: res.status, body: await res.json() };
}

const dashboard = '/DailyMilkStatus/Dashboard?from=2026-12-14&to=2026-12-15';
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
const pay = id => call('/Payment/dailymilk-deposit/create-order', 'USER', id, registration);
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
