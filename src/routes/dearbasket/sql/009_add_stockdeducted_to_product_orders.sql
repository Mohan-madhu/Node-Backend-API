/*
  Dear-Basket - OBS-134: atomic stock deduction tracking.

  Adds stockdeducted to grocery orders so the backend can deduct variant stock
  exactly once across /Payment/verify and the Razorpay webhook, and restore it
  exactly once when the order is cancelled.

  Safe to re-run: the column is only added when missing, and the one-time
  backfill runs at the same time.
*/

IF COL_LENGTH('dbo.tbl_product_orders', 'stockdeducted') IS NULL
BEGIN
  ALTER TABLE dbo.tbl_product_orders
    ADD stockdeducted BIT NOT NULL
      CONSTRAINT DF_tbl_product_orders_stockdeducted DEFAULT (0);

  /* Dynamic SQL so the UPDATE is compiled after the column exists. Paid orders
     placed before this migration were decremented by the old mobile client
     after payment. Already-cancelled orders stay at 0 because the cancel route
     short-circuits on ordercancelled = 1. */
  EXEC sp_executesql N'
    UPDATE dbo.tbl_product_orders
    SET stockdeducted = 1
    WHERE ISNULL(paymentstatus, '''') = ''Paid''
      AND ISNULL(ordercancelled, 0) = 0;
  ';
END
GO
