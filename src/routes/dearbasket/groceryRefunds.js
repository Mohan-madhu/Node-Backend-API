const { randomUUID, createHash } = require('node:crypto');
const { pool, sql, poolConnect } = require('../../config/db_dearbasket');

async function queueRefund(tx, orderId, paymentId) {
  await new sql.Request(tx)
    .input('id', sql.VarChar(sql.MAX), String(orderId))
    .input('payment', sql.VarChar(100), paymentId)
    .query(`
      INSERT INTO dbo.tbl_grocery_refunds(paymentid, productorderid, gatewayorderid, paise)
      SELECT razorpay_payment_id, productorderid, razorpay_order_id,
             ROUND((itemtotal + ISNULL(deliverycharge,0) + ISNULL(tax,0))*100,0)
      FROM dbo.tbl_product_orders WHERE productorderid=@id AND razorpay_payment_id=@payment
        AND paymentstatus='Paid' AND ISNULL(stockdeducted,0)=0;
      IF @@ROWCOUNT <> 1 THROW 50001, 'Refund could not be queued', 1;
    `);
}

// One immutable amount, receipt and idempotency key per payment across all retries.
async function reconcile(job, request) {
  const amount = Number(job.paise);
  const path = '/payments/' + encodeURIComponent(job.paymentid);
  const key = createHash('sha256').update('grocery:' + job.paymentid).digest('hex').slice(0,32);
  const review = { state: 'review' };
  if (!Number.isSafeInteger(amount) || amount <= 0) return review;
  const payment = await request(path);
  if (payment.id !== job.paymentid || payment.order_id !== job.gatewayorderid ||
      payment.currency !== 'INR' || payment.amount !== amount) return review;

  let refund;
  if (job.refundid) {
    refund = await request('/refunds/' + encodeURIComponent(job.refundid));
  } else if (payment.amount_refunded > 0 || payment.status === 'refunded' || job.attempts > 1) {
    // Resolve a lost response or an external refund before sending anything.
    const list = await request(path + '/refunds');
    if (!Array.isArray(list.items)) return review;
    refund = list.items.find(item => item.receipt === key);
    if (!refund && (list.items.length || payment.amount_refunded > 0 || payment.status === 'refunded')) return review;
  }
  if (!refund) {
    if (payment.status !== 'captured' || payment.captured !== true || payment.amount_refunded !== 0) return review;
    refund = await request(path + '/refund', { amount, speed: 'normal', receipt: key }, key);
  }
  if (!refund.id || (job.refundid && refund.id !== job.refundid) ||
      refund.payment_id !== job.paymentid || refund.amount !== amount || refund.currency !== 'INR') return review;
  const state = refund.status === 'processed' ? 'processed' : refund.status === 'pending' ? 'pending' : 'review';
  return { state, refundid: refund.id };
}

async function gateway(path, body, key) {
  const id = process.env.RAZORPAY_KEY_ID, secret = process.env.RAZORPAY_KEY_SECRET;
  if (!id || !secret) throw Error('Missing gateway configuration');
  const headers = { Authorization: 'Basic ' + Buffer.from(id + ':' + secret).toString('base64') };
  if (body) Object.assign(headers, { 'Content-Type': 'application/json', 'X-Refund-Idempotency': key });
  const response = await fetch('https://api.razorpay.com/v1' + path, {
    method: body ? 'POST' : 'GET', headers, body: JSON.stringify(body),
    redirect: 'error', signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw Error('Refund provider unavailable');
  return response.json();
}

async function runOne(request) {
  await poolConnect;
  const lease = randomUUID();
  const claimed = await pool.request().input('lease', sql.UniqueIdentifier, lease).query(`
    ;WITH due AS (
      SELECT TOP (1) * FROM dbo.tbl_grocery_refunds WITH (UPDLOCK, ROWLOCK)
      WHERE state IN ('queued','pending') AND nextutc <= SYSUTCDATETIME()
      ORDER BY nextutc, paymentid
    )
    UPDATE due SET lease=@lease, attempts=attempts+1, nextutc=DATEADD(MINUTE,2,SYSUTCDATETIME())
    OUTPUT INSERTED.*;
  `);
  const job = claimed.recordset[0];
  if (!job) return false;
  let result;
  try {
    result = await reconcile(job, request);
  } catch {
    result = { state: job.refundid ? 'pending' : 'queued' };
  }
  if (job.attempts >= 20 && result.state !== 'processed') result.state = 'review';
  await pool.request()
    .input('lease', sql.UniqueIdentifier, lease)
    .input('payment', sql.VarChar(100), job.paymentid)
    .input('refund', sql.VarChar(100), result.refundid || null)
    .input('state', sql.VarChar(16), result.state)
    .query(`
      SET XACT_ABORT ON;
      BEGIN TRANSACTION;
      UPDATE dbo.tbl_grocery_refunds
      SET state=@state, refundid=COALESCE(@refund,refundid), lease=NULL,
          nextutc=DATEADD(MINUTE, CASE WHEN attempts<6 THEN attempts ELSE 10 END, SYSUTCDATETIME())
      WHERE paymentid=@payment AND lease=@lease;
      IF @@ROWCOUNT=1 AND @state='processed'
      BEGIN
        UPDATE o SET paymentstatus='Refunded',
          orderstatus=CASE WHEN o.ordercancelled=1 THEN 'Cancelled' ELSE 'Stock Issue - Refunded' END
        FROM dbo.tbl_product_orders o JOIN dbo.tbl_grocery_refunds r ON r.productorderid=o.productorderid
        WHERE r.paymentid=@payment AND o.razorpay_payment_id=@payment AND ISNULL(o.stockdeducted,0)=0;
        IF @@ROWCOUNT <> 1 THROW 50002, 'Refund needs reconciliation', 1;
      END;
      COMMIT TRANSACTION;
    `);
  return true;
}

function startWorker() {
  if (process.env.GROCERY_AUTO_REFUNDS !== 'true') return;
  async function tick() {
    try {
      for (let i = 0; i < 10 && await runOne(gateway); i++) {}
    } catch {
      console.error('Grocery refund worker failed. Check the refund queue.');
    } finally {
      setTimeout(tick, 30000).unref();
    }
  }
  void tick();
}
module.exports = { queueRefund, reconcile, runOne, startWorker };
