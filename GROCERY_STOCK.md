# Grocery inventory release notes

Apply grocery-holds.sql to the Dear Basket SQL Server database before deploying the API. It adds reservation and refund tables with indexes. Test on a staging copy first. Ensure order IDs fit varchar(255), variant IDs are GUIDs, and the service account can read and write the new table.

Before rollout, reconcile in-flight confirmed, packed or dispatched orders with stockdeducted missing or zero against actual inventory. They cannot advance until reconciled. Do not set the flag without checking the underlying stock. Drain legacy checkouts and update all API workers together. Old workers ignore holds.

- The stock count remains physical inventory. Checkout reserves the requested units for 15 minutes before returning a payment handle. Retrying refreshes the hold. Cancellation releases it immediately. Expired rows no longer block sales and are removed on subsequent activity.
- Grocery and kitchen verification now require a matching captured gateway payment. Test the configured capture policy and signed webhook delivery in Razorpay test mode. A pending payment must not trigger a second charge.
- An expired hold does not invalidate a payment session at the gateway. Monitor late captures and cancelled paid orders. New captures that cannot be fulfilled because of insufficient stock or a prior cancellation queue a full refund without partially deducting inventory. Previously captured orders need independent review. Normal post-payment cancellations are outside this worker.

## Refund processing

The worker is off by default. Check the database accepts the new Refunded payment status and Stock Issue - Refunded order status. Confirm Razorpay test keys and gateway refund permissions in staging. Only after reviewing eligible rows, set GROCERY_AUTO_REFUNDS=true in the environment for src/server.js. A custom production entry point must explicitly start the worker. Never point staging at live keys. Enabling the worker submits actual refund requests for queued payments. Reconcile manual actions before enabling it.

The worker leases due entries and retries with the same receipt and idempotency header. It polls pending refunds and records completion only after matching provider evidence. Monitor dbo.tbl_grocery_refunds for overdue queued or pending rows and state review. Investigate mismatches, partial refunds and unresolved attempts with the provider before any manual action. Confirm a replay does not cause a second refund. Test missing responses and duplicate webhooks. Stop and drain the worker before rollback.
- COD deducts on confirmation. Cancellation restores deducted units once. This does not enable COD in the app.

Run node --test test/*.test.cjs with existing dependencies. In staging, race two customer checkouts for one remaining unit. Expect one payment handle and one 409. Confirm that cancellation or expiry permits a retry, capture deducts once, and COD confirmation, packing and delivery deduct only once in total.

For rollback, drain open checkouts, reconcile outstanding payments and revert the API as a unit. Keep the new table until all dependent workers have stopped.
