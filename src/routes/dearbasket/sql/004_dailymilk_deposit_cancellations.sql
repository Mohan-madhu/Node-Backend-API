/* Daily Milk refundable security deposit and registration cancellation workflow. */
IF COL_LENGTH('dbo.tbl_dailymilkregistration', 'securitydepositid') IS NULL
  ALTER TABLE dbo.tbl_dailymilkregistration ADD securitydepositid varchar(64) NULL;
GO

IF COL_LENGTH('dbo.tbl_dailymilkregistration', 'cancelledat') IS NULL
  ALTER TABLE dbo.tbl_dailymilkregistration ADD cancelledat datetime NULL;
GO
IF COL_LENGTH('dbo.tbl_dailymilkregistration', 'cancelledby') IS NULL
  ALTER TABLE dbo.tbl_dailymilkregistration ADD cancelledby varchar(max) NULL;
GO
IF COL_LENGTH('dbo.tbl_dailymilkregistration', 'cancellationreason') IS NULL
  ALTER TABLE dbo.tbl_dailymilkregistration ADD cancellationreason nvarchar(1000) NULL;
GO
IF COL_LENGTH('dbo.tbl_dailymilkregistration', 'cancellationrequestid') IS NULL
  ALTER TABLE dbo.tbl_dailymilkregistration ADD cancellationrequestid varchar(64) NULL;
GO

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = 'UX_dm_registration_deposit'
    AND object_id = OBJECT_ID('dbo.tbl_dailymilkregistration')
)
  CREATE UNIQUE INDEX UX_dm_registration_deposit
    ON dbo.tbl_dailymilkregistration(securitydepositid)
    WHERE securitydepositid IS NOT NULL;
GO

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = 'IX_dm_registration_status'
    AND object_id = OBJECT_ID('dbo.tbl_dailymilkregistration')
)
  CREATE INDEX IX_dm_registration_status ON dbo.tbl_dailymilkregistration(status);
GO

IF OBJECT_ID('dbo.tbl_dailymilk_security_deposits', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.tbl_dailymilk_security_deposits (
    depositid varchar(64) NOT NULL PRIMARY KEY,
    userid varchar(64) NOT NULL,
    registrationdata nvarchar(max) NOT NULL,
    amount decimal(18,2) NOT NULL CONSTRAINT DF_dm_deposit_amount DEFAULT (199.00),
    status varchar(24) NOT NULL CONSTRAINT DF_dm_deposit_status DEFAULT ('PENDING'),
    razorpay_order_id varchar(100) NULL,
    razorpay_payment_id varchar(100) NULL,
    registrationid varchar(max) NULL,
    paidat datetime NULL,
    refundedat datetime NULL,
    rcm datetime NOT NULL CONSTRAINT DF_dm_deposit_rcm DEFAULT (DATEADD(MINUTE, 330, GETUTCDATE()))
  );
  CREATE INDEX IX_dm_deposit_user_status ON dbo.tbl_dailymilk_security_deposits(userid, status);
  CREATE UNIQUE INDEX UX_dm_deposit_razorpay_order ON dbo.tbl_dailymilk_security_deposits(razorpay_order_id) WHERE razorpay_order_id IS NOT NULL;
END;
GO

IF OBJECT_ID('dbo.tbl_dailymilk_cancellation_requests', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.tbl_dailymilk_cancellation_requests (
    requestid varchar(64) NOT NULL PRIMARY KEY,
    registrationid varchar(64) NOT NULL,
    userid varchar(64) NOT NULL,
    reason nvarchar(2000) NOT NULL,
    bank_account_name nvarchar(300) NOT NULL,
    bank_account_number nvarchar(160) NOT NULL,
    bank_ifsc varchar(20) NOT NULL,
    upi_id nvarchar(300) NULL,
    status varchar(24) NOT NULL CONSTRAINT DF_dm_cancel_status DEFAULT ('PENDING'),
    refund_status varchar(24) NOT NULL CONSTRAINT DF_dm_cancel_refund_status DEFAULT ('NOT_APPLICABLE'),
    adminid varchar(max) NULL,
    adminremarks nvarchar(1000) NULL,
    requestedat datetime NOT NULL CONSTRAINT DF_dm_cancel_requestedat DEFAULT (DATEADD(MINUTE, 330, GETUTCDATE())),
    reviewedat datetime NULL,
    refundedat datetime NULL
  );
  CREATE INDEX IX_dm_cancel_status ON dbo.tbl_dailymilk_cancellation_requests(status, requestedat DESC);
  CREATE INDEX IX_dm_cancel_registration ON dbo.tbl_dailymilk_cancellation_requests(registrationid, status);
END;
GO

/* Existing installs created upi_id as NOT NULL; UPI is optional for a manual bank refund. */
IF COL_LENGTH('dbo.tbl_dailymilk_cancellation_requests', 'upi_id') IS NOT NULL
  EXEC('ALTER TABLE dbo.tbl_dailymilk_cancellation_requests ALTER COLUMN upi_id nvarchar(300) NULL;');
GO

/* Preserve cancelled registrations and history, but hide them from active milk lists/deliveries. */
CREATE OR ALTER FUNCTION dbo.fn_get_all_dailymilk_active_users()
RETURNS TABLE
AS
RETURN
  SELECT COALESCE(dmb.transid, 'NO_BOOKING_YET') AS user_booked,
         CASE WHEN (GETDATE() AT TIME ZONE 'UTC' AT TIME ZONE 'India Standard Time')
                   BETWEEN dmb.bookingstartdate AND dmb.bookingenddate THEN 1 ELSE 0 END AS is_active_booking,
         dmb.*, dmr.name, dmr.dob, dmr.address, dmr.mobile, dmr.latitude, dmr.longitude, dmr.familymembers
  FROM dbo.tbl_dailymilkregistration dmr
  LEFT JOIN dbo.tbl_dailymilkbooking dmb ON dmr.transid = dmb.dailymilkregistrationid
  WHERE ISNULL(dmr.status, 0) = 1;
GO

/* Keep approved, non-cancelled delivery rows in partner/admin delivery queues only. */
CREATE OR ALTER FUNCTION dbo.fn_get_today_dailymilk_deliveries()
RETURNS TABLE
AS
RETURN
  SELECT
    CASE WHEN EXISTS (
      SELECT 1 FROM dbo.tbl_pregnancyapplications tp
      WHERE tp.userid = tu.transid AND tp.applicationstatus = 1 AND tp.isbenefitsactive = 1
        AND tp.isactive = 1 AND tp.isdeleted = 0
        AND (YEAR(GETDATE()) < tp.expectedendyear OR (YEAR(GETDATE()) = tp.expectedendyear AND MONTH(GETDATE()) <= tp.expectedendmonth))
    ) THEN 1 ELSE 0 END AS pregnancy_status,
    dms.orderid AS dailymilkorderid, dms.transid AS productorderid, dmr.userid, dmr.name,
    3 AS isdailymilkuser, tu.mappedpartnerid,
    dms.amount + ((dms.amount / NULLIF(dms.quantity, 0)) * COALESCE(dms.extra, 0)) AS itemtotal,
    0 AS deliverycharge, 0 AS tax, dmr.address AS deliveryaddress,
    '' AS deliverycity, '' AS deliverystate, '' AS deliverypincode,
    dmr.latitude, dmr.longitude, dms.rcm AS ordertime, 'Out Of Delivery' AS orderstatus,
    1 AS orderplaced, 'Daily Milk Admin' AS orderplacedby, dms.rcm AS orderpalcedtime,
    1 AS orderconfirmed, 'Daily Milk Admin' AS orderconfirmedby, dms.rcm AS orderconfirmedtime,
    1 AS orderpacked, 'Daily Milk Admin' AS orderpackedby, dms.rcm AS orderpackedtime,
    1 AS orderoutofdelivery, (SELECT TOP 1 name FROM dbo.tbl_user WHERE transid=tu.mappedpartnerid) AS orderoutofdeliveryby,
    dms.rcm AS orderoutofdeliverytime, COALESCE(dms.received, NULL) AS orderdelivered,
    CASE WHEN dms.received = 1 THEN (SELECT TOP 1 name FROM dbo.tbl_user WHERE transid=tu.mappedpartnerid) ELSE NULL END AS orderdeliveredby,
    CASE WHEN dms.received = 1 THEN dms.receivedtime ELSE NULL END AS orderdeliveredtime,
    NULL AS ordercancelled, NULL AS ordercalcelledby, NULL AS ordercancelledtime, NULL AS ordercancelledreason,
    dms.rcm AS rcu, dms.rcm, dms.luu, dms.lum, tu.milkdeliverytype AS orderdata, dmr.mobile AS user_mobile,
    ISNULL((SELECT dm.* FROM dbo.fn_get_dailymilk_product_foruser(CONVERT(VARCHAR(64), dmr.userid)) AS dm
            FOR JSON PATH, INCLUDE_NULL_VALUES), '[]') AS dailymilk_json
  FROM dbo.tbl_dailymilkstatus dms
  INNER JOIN dbo.tbl_dailymilkbooking dmb ON dms.dailymilkbookingid = dmb.transid
  INNER JOIN dbo.tbl_dailymilkregistration dmr ON dmr.transid = dmb.dailymilkregistrationid
  LEFT JOIN dbo.tbl_user tu ON tu.transid = dmr.userid
  WHERE dms.date = CONVERT(date, SYSDATETIMEOFFSET() AT TIME ZONE 'India Standard Time')
    AND (dms.received IS NULL OR dms.received = 0)
    AND (
      ISNULL(dmr.status, 0) = 1
      OR (
        dmr.status = 3
        AND dmr.cancelledat IS NOT NULL
        AND CONVERT(date, dmr.cancelledat) = CONVERT(date, SYSDATETIMEOFFSET() AT TIME ZONE 'India Standard Time')
      )
    )
    AND (dms.cancelled IS NULL OR LTRIM(RTRIM(dms.cancelled)) IN ('', '0', 'false'));
GO
