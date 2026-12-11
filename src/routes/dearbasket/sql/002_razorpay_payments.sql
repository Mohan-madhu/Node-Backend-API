/*
  Dear-Basket - Razorpay payment support
  Run this once against the Dear-Basket database before starting the payment routes.

  Safe to re-run: every change is guarded.
*/

/* -------------------------------------------------------------------------
   Grocery orders (tbl_product_orders)
   ------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.tbl_product_orders', 'paymentmode') IS NULL
  ALTER TABLE dbo.tbl_product_orders ADD paymentmode NVARCHAR(30) NULL;
GO

IF COL_LENGTH('dbo.tbl_product_orders', 'paymentstatus') IS NULL
  ALTER TABLE dbo.tbl_product_orders ADD paymentstatus NVARCHAR(30) NULL;
GO

IF COL_LENGTH('dbo.tbl_product_orders', 'razorpay_order_id') IS NULL
  ALTER TABLE dbo.tbl_product_orders ADD razorpay_order_id NVARCHAR(100) NULL;
GO

IF COL_LENGTH('dbo.tbl_product_orders', 'razorpay_payment_id') IS NULL
  ALTER TABLE dbo.tbl_product_orders ADD razorpay_payment_id NVARCHAR(100) NULL;
GO

IF COL_LENGTH('dbo.tbl_product_orders', 'razorpay_signature') IS NULL
  ALTER TABLE dbo.tbl_product_orders ADD razorpay_signature NVARCHAR(255) NULL;
GO

IF COL_LENGTH('dbo.tbl_product_orders', 'paidtime') IS NULL
  ALTER TABLE dbo.tbl_product_orders ADD paidtime DATETIME2 NULL;
GO

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = 'IX_tbl_product_orders_razorpay_order_id'
    AND object_id = OBJECT_ID('dbo.tbl_product_orders')
)
  CREATE INDEX IX_tbl_product_orders_razorpay_order_id
    ON dbo.tbl_product_orders (razorpay_order_id);
GO

/* -------------------------------------------------------------------------
   Dear Kitchen orders (tbl_dk_orders)
   paymentmode / paymentstatus already exist here.
   ------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.tbl_dk_orders', 'razorpay_order_id') IS NULL
  ALTER TABLE dbo.tbl_dk_orders ADD razorpay_order_id NVARCHAR(100) NULL;
GO

IF COL_LENGTH('dbo.tbl_dk_orders', 'razorpay_payment_id') IS NULL
  ALTER TABLE dbo.tbl_dk_orders ADD razorpay_payment_id NVARCHAR(100) NULL;
GO

IF COL_LENGTH('dbo.tbl_dk_orders', 'razorpay_signature') IS NULL
  ALTER TABLE dbo.tbl_dk_orders ADD razorpay_signature NVARCHAR(255) NULL;
GO

IF COL_LENGTH('dbo.tbl_dk_orders', 'paidtime') IS NULL
  ALTER TABLE dbo.tbl_dk_orders ADD paidtime DATETIME2 NULL;
GO

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = 'IX_tbl_dk_orders_razorpay_order_id'
    AND object_id = OBJECT_ID('dbo.tbl_dk_orders')
)
  CREATE INDEX IX_tbl_dk_orders_razorpay_order_id
    ON dbo.tbl_dk_orders (razorpay_order_id);
GO

/* -------------------------------------------------------------------------
   Webhook audit / idempotency
   ------------------------------------------------------------------------- */
IF OBJECT_ID('dbo.tbl_razorpay_webhook_events', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.tbl_razorpay_webhook_events (
    event_id           NVARCHAR(100) NOT NULL CONSTRAINT PK_tbl_razorpay_webhook_events PRIMARY KEY,
    event_type         NVARCHAR(100) NULL,
    order_type         NVARCHAR(20)  NULL,
    razorpay_order_id  NVARCHAR(100) NULL,
    payload            NVARCHAR(MAX) NULL,
    processedtime      DATETIME2     NOT NULL CONSTRAINT DF_tbl_razorpay_webhook_events_processedtime DEFAULT (DATEADD(MINUTE, 330, GETUTCDATE()))
  );
END
GO

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = 'IX_tbl_razorpay_webhook_events_rzp_order'
    AND object_id = OBJECT_ID('dbo.tbl_razorpay_webhook_events')
)
  CREATE INDEX IX_tbl_razorpay_webhook_events_rzp_order
    ON dbo.tbl_razorpay_webhook_events (razorpay_order_id);
GO
