-- Run once before rolling out stock-aware checkout to all API workers.
IF OBJECT_ID('dbo.tbl_grocery_holds','U') IS NULL
BEGIN
  CREATE TABLE dbo.tbl_grocery_holds (
    productorderid varchar(255) NOT NULL,
    variantid uniqueidentifier NOT NULL,
    quantity int NOT NULL CHECK (quantity > 0),
    expiresutc datetime2 NOT NULL,
    PRIMARY KEY (variantid, productorderid)
  );
  CREATE INDEX ix_grocery_hold_order ON dbo.tbl_grocery_holds(productorderid);
  CREATE INDEX ix_grocery_hold_expiry ON dbo.tbl_grocery_holds(expiresutc);
END;

-- Transactional outbox for new captures that could not fulfil a grocery order.
IF OBJECT_ID('dbo.tbl_grocery_refunds','U') IS NULL
BEGIN
  CREATE TABLE dbo.tbl_grocery_refunds (
    paymentid varchar(100) NOT NULL PRIMARY KEY,
    productorderid varchar(255) NOT NULL UNIQUE,
    gatewayorderid varchar(100) NOT NULL,
    paise bigint NOT NULL CHECK (paise > 0),
    state varchar(16) NOT NULL DEFAULT 'queued',
    refundid varchar(100) NULL,
    attempts int NOT NULL DEFAULT 0,
    nextutc datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
    lease uniqueidentifier NULL
  );
  CREATE INDEX ix_grocery_refunds_due ON dbo.tbl_grocery_refunds(state,nextutc);
END;
