const { test } = require('node:test');
const assert = require('node:assert/strict');
require.cache[require.resolve('../src/config/db_dearbasket')] = { loaded:true, exports:{} };
const { reconcile } = require('../src/routes/dearbasket/groceryRefunds');
const job = { paymentid:'pay_local', gatewayorderid:'order_local', paise:10500, attempts:1 };
const pay = { id:job.paymentid, order_id:job.gatewayorderid, amount:10500, amount_refunded:0,
  status:'captured', captured:true, currency:'INR' };
const refund = { id:'rfnd_local', payment_id:job.paymentid, currency:'INR', amount:10500, status:'processed' };

test('a lost provider response reconciles by receipt without submitting another refund', async () => {
  let receipt, writes=0;
  const gateway = async (path, body, key) => {
    if (body) {
      writes++;
      assert.equal(body.amount,10500);
      assert.equal(body.receipt,key);
      receipt=key;
      throw Error('response lost');
    }
    return path.endsWith('/refunds') ? {items:[{...refund,receipt}]} : pay;
  };
  await assert.rejects(reconcile(job,gateway),/response lost/);
  assert.equal((await reconcile({...job,attempts:2},gateway)).state,'processed');
  assert.equal(writes,1);
});

test('retry with no provider record uses the identical key and body', async () => {
  const calls=[];
  const gateway = async (path,body,key) => {
    if (body) { calls.push({body,key}); return {...refund,status:'pending'}; }
    return path.endsWith('/refunds') ? {items:[]} : pay;
  };
  for (const attempts of [1,2]) assert.equal((await reconcile({...job,attempts},gateway)).state,'pending');
  assert.equal(calls.length,2);
  assert.deepEqual(calls[0],calls[1]);
  assert.match(calls[0].key,/^[a-f0-9]{32}$/);
});

test('mismatch, partial refund, foreign refund or uncaptured payment requires review', async()=>{
  for (const change of [{id:'other'},{order_id:'other'},{amount:1},{currency:'USD'},
    {amount_refunded:500},{status:'authorized'},{captured:false}]) {
    const result=await reconcile(job,async(path,body)=>{
      assert.equal(body,undefined);
      return path.endsWith('/refunds') ? {items:[{...refund,receipt:'another'}]} : {...pay,...change};
    });
    assert.equal(result.state,'review');
  }
});

test('a pending refund must match the saved provider identifier and amount', async()=>{
  for (const change of [{id:'different'},{amount:2},{status:'failed'},{payment_id:'other'}]) {
    const result=await reconcile({...job,refundid:refund.id},async(path,body)=>{
      assert.equal(body,undefined);
      return path.startsWith('/refunds/') ? {...refund,...change} : pay;
    });
    assert.equal(result.state,'review');
  }
});
