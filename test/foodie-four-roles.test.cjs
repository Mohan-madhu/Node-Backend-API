// Local HTTP integration checks. SQL and external payments are simulated.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
process.env.JWT_SECRET = randomUUID();
const order = { orderid: 'foreign-order', userid: 'customer-b', kitchenid: 'kitchen-b',
  mappedpartnerid: 'delivery-b', paymentmode: 'Razorpay', paymentstatus: 'Paid', orderstatus: 'Placed' };
const writes = [];
let activeOrder;
const request = () => ({ args: {}, input(k, ...v) { this.args[k] = v.at(-1); return this; },
  async query(sql) {
    if (!sql.includes('UPDATE tbl_dk_orders') && sql.includes('FROM tbl_dk_kitchens')) return { recordset: this.args.accessKitchen === 'kitchen-a' &&
      this.args.accessUser === 'kitchenpartner-a' ? [{ kitchenid: 'kitchen-a' }] : [] };
    if (activeOrder && (sql.includes('WHERE orderid = @accessOrder') || sql.includes('sp_dk_GetOrderDetail'))) return sql.includes('sp_dk_GetOrderDetail') ? { recordsets: [[activeOrder], []] } : { recordset: [activeOrder] };
    if (sql.includes('WHERE orderid = @accessOrder')) return { recordset: this.args.accessOrder === 'own-order'
      ? [{ ...order, userid: 'user-a', paymentstatus: 'Pending' }] : [order] };
    if (sql.includes('UPDATE tbl_dk_orders')) {
      writes.push({ sql, ...this.args });
      return { recordset: [{ affected: 1 }] };
    }
    if (sql.includes('sp_dk_GetOrderDetail')) return { recordsets: [[order], []] };
    return { recordset: [order] };
  }
});
require.cache[require.resolve('../src/config/db_dearbasket')] = { loaded: true, exports: {
  poolConnect: Promise.resolve(), pool: { request }, sql: { VarChar: () => {}, NVarChar: () => {}, Decimal: () => {}, Date: 'date' }
} };
const { issueAccessToken } = require('../src/routes/dearbasket/auth/jwt');
const app = express();
app.use(express.json());
app.use(require('../src/routes/dearbasket/middleware/authenticate'));
app.use(require('../src/routes/dearbasket/middleware/authorizeRequest'));
app.use('/DearKitchen/Orders', require('../src/routes/dearbasket/Dear-Kitchen/DK_Orders'));
app.use((error, req, res, next) => res.status(500).json({ message: error.message }));
let server;
before(async () => { server = app.listen(0, '127.0.0.1'); await once(server, 'listening'); });
after(() => server.close());
async function call(role, path = '', payload) {
  const headers = { 'Content-Type': 'application/json' };
  if (role) headers.Authorization = 'Bearer ' + issueAccessToken({ usertype: role, transid: role.toLowerCase() + '-a' });
  const res = await fetch('http://127.0.0.1:' + server.address().port + '/DearKitchen/Orders' + path, {
    method: payload ? 'PUT' : 'GET', headers, body: payload && JSON.stringify(payload)
  });
  return { status: res.status, body: await res.json() };
}
test('unsigned users cannot read Foodie orders', async () => assert.equal((await call()).status, 401));
test('Admin can read all Foodie orders', async () => assert.equal((await call('ADMIN')).status, 200));
for (const role of ['USER', 'KITCHENPARTNER', 'DELIVERYPARTNER']) {
  test(role + ' cannot read the complete order collection', async () => {
    assert.equal((await call(role)).status, 403);
  });
  test(role + ' cannot read an unrelated order', async () => {
    const res = await call(role, '/foreign-order');
    assert.ok([403, 404].includes(res.status), JSON.stringify(res));
  });
}
test('Customer can cancel their unpaid Foodie checkout through the app endpoint', async () => {
  // This is a required recovery action from the customer payment-error handler.
  assert.equal((await call('USER', '', { orderid: 'own-order', orderstatus: 'Cancelled', cancelIfUnpaid: true })).status, 200);
});
test('Kitchen partner cannot impersonate Admin to mark an order Delivered', async () => {
  assert.equal((await call('KITCHENPARTNER', '', { orderid: 'foreign-order', orderstatus: 'Delivered', statusactorrole: 'ADMIN' })).status, 403);
});
test('Delivery partner cannot impersonate a kitchen to start Preparing', async () => {
  assert.equal((await call('DELIVERYPARTNER', '', { orderid: 'foreign-order', orderstatus: 'Preparing', statusactorrole: 'KITCHENPARTNER' })).status, 403);
});
test('Kitchen partner cannot accept another kitchen order', async () => {
  const before = writes.length;
  const res = await call('KITCHENPARTNER', '', { orderid: 'foreign-order', orderstatus: 'Accepted', statusactorrole: 'KITCHENPARTNER' });
  assert.ok([403, 404].includes(res.status));
  assert.equal(writes.length, before);
});
test('A request without actor role cannot bypass status authorization', async () => {
  assert.equal((await call('KITCHENPARTNER', '', { orderid: 'foreign-order', orderstatus: 'Delivered' })).status, 403);
});

test('each role can read its own authorized order scope', async () => {
  for (const [role, path] of [['USER','?userid=user-a'], ['KITCHENPARTNER','?kitchenid=kitchen-a'],
    ['DELIVERYPARTNER','?mappedpartnerid=deliverypartner-a'], ['DELIVERYPARTNER','?payout=1&mappedpartnerid=deliverypartner-a']]) {
    assert.equal((await call(role, path)).status, 200, role);
  }
  for (const [role, path] of [['USER','?userid=customer-b'], ['KITCHENPARTNER','?kitchenid=kitchen-b'],
    ['DELIVERYPARTNER','?mappedpartnerid=delivery-b'], ['USER','?payout=1&userid=user-a']]) {
    assert.equal((await call(role, path)).status, 403, role);
  }
});

test('authorized kitchen and delivery updates bind identity and conditional state guards', async () => {
  activeOrder = { ...order, kitchenid: 'kitchen-a', mappedpartnerid: null };
  try {
    let res = await call('KITCHENPARTNER', '', { orderid: order.orderid, orderstatus: 'Accepted',
      statusactorid: 'someone-else', statusactorrole: 'ADMIN' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    let update = writes.at(-1);
    assert.equal(update.statusactor, 'kitchenpartner-a');
    assert.equal(update.accessUser, 'kitchenpartner-a');
    assert.equal(update.previousStatus, 'Placed');
    assert.match(update.sql, /k.partneruserid = @accessUser/);
    assert.match(update.sql, /orderstatus = @previousStatus/);
    for (const [from, next] of [['Accepted','Preparing'], ['Preparing','Ready']]) {
      activeOrder.orderstatus = from;
      assert.equal((await call('KITCHENPARTNER','', { orderid: order.orderid, orderstatus: next })).status, 200);
      assert.equal(writes.at(-1).previousStatus, from);
    }
    activeOrder.orderstatus = 'Ready';
    res = await call('DELIVERYPARTNER', '', { orderid: order.orderid, orderstatus: 'Assigned', mappedpartnerid: 'deliverypartner-a',
      statusactorid: 'delivery-b', statusactorrole: 'ADMIN' });
    assert.equal(res.status, 200);
    update = writes.at(-1);
    assert.equal(update.assignedpartnerid, 'deliverypartner-a');
    assert.equal(update.guardpartnerid, 'deliverypartner-a');
    assert.match(update.sql, /orderstatus = 'Ready' AND mappedpartnerid IS NULL/);
    activeOrder.mappedpartnerid = 'deliverypartner-a';
    activeOrder.orderstatus = 'Assigned';
    assert.equal((await call('DELIVERYPARTNER', '', { orderid: order.orderid, orderstatus: 'Picked' })).status, 200);
    assert.match(writes.at(-1).sql, /mappedpartnerid = @guardpartnerid/);
    activeOrder.orderstatus = 'Picked';
    assert.equal((await call('DELIVERYPARTNER','', { orderid: order.orderid, orderstatus: 'Delivered' })).status, 200);
    assert.match(writes.at(-1).sql, /orderstatus = 'Picked' AND mappedpartnerid = @guardpartnerid/);
  } finally { activeOrder = null; }
});

test('customers cannot cancel paid, preparing or unrelated orders', async () => {
  try {
    for (const row of [{ userid:'user-a', paymentstatus:'Paid', orderstatus:'Placed' },
      { userid:'user-a', paymentstatus:'Pending', orderstatus:'Preparing' }, { userid:'customer-b', paymentstatus:'Pending', orderstatus:'Placed' }]) {
      activeOrder = { ...order, ...row };
      const before = writes.length;
      const res = await call('USER', '', { orderid: order.orderid, orderstatus:'Cancelled', cancelIfUnpaid:true });
      assert.ok([403,409].includes(res.status));
      assert.equal(writes.length, before);
    }
    activeOrder = { ...order, userid:'user-a', paymentstatus:'Pending' };
    assert.equal((await call('USER','', { orderid:order.orderid, orderstatus:'Cancelled', cancelIfUnpaid:true })).status, 200);
    assert.match(writes.at(-1).sql, /userid = @accessUser/);
    assert.ok(writes.at(-1).sql.includes("paymentstatus, '') <> 'Paid'"));
  } finally { activeOrder = null; }
});
