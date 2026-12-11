/* Razorpay ledger for customer payments against delivered Daily Milk balances. */
IF OBJECT_ID('dbo.tbl_dailymilk_balance_payments', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.tbl_dailymilk_balance_payments (
    paymentid varchar(64) NOT NULL PRIMARY KEY,
    bookingid varchar(64) NOT NULL,
    userid varchar(64) NOT NULL,
    amount decimal(18,2) NOT NULL,
    status varchar(24) NOT NULL CONSTRAINT DF_dm_balance_payment_status DEFAULT ('PENDING'),
    razorpay_order_id varchar(100) NULL,
    razorpay_payment_id varchar(100) NULL,
    razorpay_signature varchar(255) NULL,
    paidat datetime NULL,
    rcm datetime NOT NULL CONSTRAINT DF_dm_balance_payment_rcm DEFAULT (DATEADD(MINUTE, 330, GETUTCDATE()))
  );

  CREATE INDEX IX_dm_balance_payment_booking_status
    ON dbo.tbl_dailymilk_balance_payments(bookingid, status, rcm DESC);

  CREATE INDEX IX_dm_balance_payment_user_status
    ON dbo.tbl_dailymilk_balance_payments(userid, status, rcm DESC);

  CREATE UNIQUE INDEX UX_dm_balance_payment_razorpay_order
    ON dbo.tbl_dailymilk_balance_payments(razorpay_order_id)
    WHERE razorpay_order_id IS NOT NULL;
END;
GO
