// Reproduces order-line authorization failures through real local HTTP routes.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
process.env.JWT_SECRET = randomUUID();
const variantid = randomUUID(), productid = randomUUID();
let parent = { productorderid: randomUUID(), userid: 'qa-unassigned', mappedpartnerid: 'assigned-delivery',
  orderstatus:'Order Placed', paymentstatus:'Pending', orderdata: JSON.stringify([{ variantid, price:50, orderquantity:2 }]) };
let variant = { variantid, productid, sellingprice:50, baseprice:100, stockquantity:20, maxorderquantity:10, isactive:1 };
let writes = 0;
require.cache[require.resolve('../src/config/db_dearbasket')] = { loaded: true, exports: {
  poolConnect: Promise.resolve(), pool: { request: () => ({
    input() { return this; }, async query(query) {
      if (query.includes('WHERE productorderid = @lineOrder')) return { recordset: [parent] };
      if (query.includes('SELECT productorderid FROM tbl_product_order_details')) return { recordset: [{ productorderid: parent.productorderid }] };
      if (query.includes('FROM dbo.tbl_productvariants')) return { recordset: [variant] };
      if (query.includes('BEGIN TRANSACTION')) {
        assert.match(query,/UPDLOCK, HOLDLOCK/);
        assert.match(query,/razorpay_order_id IS NULL/);
        assert.ok(query.includes("ISNULL(paymentstatus,'') <> 'Paid'"));
        writes++; return { recordset: [{ productorderid:parent.productorderid }] }; }
      return { recordset: [{ affected: 1 }] };
    }
  }) }, sql: { VarChar: () => {}, NVarChar: () => {}, Decimal: () => {}, Int: 'int', UniqueIdentifier: 'uuid' }
} };
const { issueAccessToken } = require('../src/routes/dearbasket/auth/jwt');
const app = express();
app.use(express.json());
app.use(require('../src/routes/dearbasket/middleware/authenticate'));
app.use(require('../src/routes/dearbasket/middleware/authorizeRequest'));
app.use('/ProductOrderDetails', require('../src/routes/dearbasket/ProductOrderDetails'));
let server;
before(async () => { server = app.listen(0, '127.0.0.1'); await once(server, 'listening'); });
after(() => server.close());
async function update(role, endpoint, body) {
  return fetch('http://127.0.0.1:' + server.address().port + '/ProductOrderDetails/' + endpoint, {
    method: 'PUT', headers: { 'Content-Type': 'application/json',
      Authorization: 'Bearer ' + issueAccessToken({ usertype: role, transid: 'qa-unassigned' }) },
    body: JSON.stringify({ productorderdetailsid: randomUUID(), luu: 'qa', ...body })
  });
}
for (const role of ['KITCHENPARTNER', 'PARTNER']) {
  test(role + ' cannot edit an unrelated grocery quantity', async () => {
    assert.equal((await update(role, 'quantity', { orderquantity: 2 })).status, 403);
  });
  test(role + ' cannot edit an unrelated grocery price', async () => {
    assert.equal((await update(role, 'price', { price: 1, baseprice: 99, discount: 0 })).status, 403);
  });
}
test('even Admin cannot store a negative ordered quantity', async () => {
  assert.equal((await update('ADMIN', 'quantity', { orderquantity: -2 })).status, 400);
});

async function request(role, path, body) {
  return fetch('http://127.0.0.1:' + server.address().port + '/ProductOrderDetails' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type':'application/json', Authorization:'Bearer '+issueAccessToken({ usertype:role, transid:'qa-unassigned' }) },
    body: body && JSON.stringify(body)
  });
}
test('order lines and summaries are private while owners and Admin retain access', async () => {
  for (const path of ['/order/order','/summary/order','/line-id']) {
    assert.equal((await request('USER',path)).status,200);
    assert.equal((await request('ADMIN',path)).status,200);
    assert.equal((await request('KITCHENPARTNER',path)).status,403);
    assert.equal((await request('PARTNER',path)).status,403);
    parent.mappedpartnerid = 'qa-unassigned';
    assert.equal((await request('PARTNER',path)).status,200);
    parent.mappedpartnerid = 'assigned-delivery';
    parent.userid = 'other-customer';
    assert.equal((await request('USER',path)).status,403);
    parent.userid = 'qa-unassigned';
  }
});

test('unpaid customer checkout accepts matching items and rejects price, quantity and stock changes', async () => {
  const line={ productorderdetailsid: randomUUID(), productorderid:parent.productorderid, variantid, productid,
    productname:'QA item', price:50, orderquantity:2, rcu:'QA' };
  const result = await request('USER','/',line);
  assert.equal(result.status,201,await result.text());
  for(const override of [{orderquantity:-2},{orderquantity:0},{orderquantity:1.5},{price:1},{orderquantity:21},{productid:randomUUID()}]) {
    const before=writes;
    const response=await request('USER','/',{...line,...override});
    assert.ok([400,409].includes(response.status));
    assert.equal(writes,before);
  }
  for (const [target,field,value] of [[parent,'userid','someone-else'],[parent,'paymentstatus','Paid'],
    [parent,'razorpay_order_id','provider-order'],[parent,'ordercancelled',1],
    [variant,'stockquantity',1],[variant,'sellingprice',60],[variant,'isactive',0]]) {
    const old=target[field],before=writes;
    target[field]=value;
    try {
      assert.ok([403,409].includes((await request('USER','/',line)).status),field);
      assert.equal(writes,before);
    } finally { target[field]=old; }
  }
});
test('even valid Admin amount edits are blocked to preserve payment history', async () => {
  assert.equal((await update('ADMIN','quantity',{orderquantity:2})).status,409);
  assert.equal((await update('ADMIN','price',{price:1})).status,409);
});
