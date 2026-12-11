CREATE OR ALTER PROCEDURE dbo.usp_get_all_orders_combined_all3
(
      @UserId    VARCHAR(64) = NULL,
      @OrderFrom DATETIME2   = NULL,
      @OrderTo   DATETIME2   = NULL,
      @KitchenId VARCHAR(64) = NULL
)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
        p.*,
        dbo.fn_getusercontact(p.userid) AS user_mobile
    INTO #Orders
    FROM dbo.tbl_product_orders AS p
    WHERE (@UserId    IS NULL OR p.userid = @UserId)
      AND (@OrderFrom IS NULL OR p.ordertime >= @OrderFrom)
      AND (@OrderTo   IS NULL OR p.ordertime <  @OrderTo);

    ;WITH BaseOrders AS (
        SELECT
            CAST(o.productorderid AS VARCHAR(100)) AS productorderid,
            CAST(o.userid AS VARCHAR(64)) AS userid,
            CAST(o.name AS VARCHAR(MAX)) AS name,
            CAST(o.isdailymilkuser AS INT) AS isdailymilkuser,
            CAST(o.mappedpartnerid AS VARCHAR(100)) AS mappedpartnerid,
            CAST(o.itemtotal AS FLOAT) AS itemtotal,
            CAST(o.deliverycharge AS FLOAT) AS deliverycharge,
            CAST(o.tax AS FLOAT) AS tax,
            CAST(o.deliveryaddress AS VARCHAR(MAX)) AS deliveryaddress,
            CAST(o.deliverycity AS VARCHAR(100)) AS deliverycity,
            CAST(o.deliverystate AS VARCHAR(100)) AS deliverystate,
            CAST(o.deliverypincode AS VARCHAR(50)) AS deliverypincode,
            CAST(o.latitude AS VARCHAR(50)) AS latitude,
            CAST(o.longitude AS VARCHAR(50)) AS longitude,
            CONVERT(VARCHAR(50), o.ordertime, 126) AS ordertime,
            CAST(o.orderstatus AS VARCHAR(MAX)) AS orderstatus,

            CAST(o.orderplaced AS INT) AS orderplaced,
            CAST(o.orderplacedby AS VARCHAR(MAX)) AS orderplacedby,
            CONVERT(VARCHAR(50), o.orderpalcedtime, 126) AS orderpalcedtime,

            CAST(o.orderconfirmed AS INT) AS orderconfirmed,
            CAST(o.orderconfirmedby AS VARCHAR(MAX)) AS orderconfirmedby,
            CONVERT(VARCHAR(50), o.orderconfirmedtime, 126) AS orderconfirmedtime,

            CAST(o.orderpacked AS INT) AS orderpacked,
            CAST(o.orderpackedby AS VARCHAR(MAX)) AS orderpackedby,
            CONVERT(VARCHAR(50), o.orderpackedtime, 126) AS orderpackedtime,

            CAST(o.orderoutofdelivery AS INT) AS orderoutofdelivery,
            CAST(o.orderoutofdeliveryby AS VARCHAR(MAX)) AS orderoutofdeliveryby,
            CONVERT(VARCHAR(50), o.orderoutofdeliverytime, 126) AS orderoutofdeliverytime,

            CAST(o.orderdelivered AS INT) AS orderdelivered,
            CAST(o.orderdeliveredby AS VARCHAR(MAX)) AS orderdeliveredby,
            CONVERT(VARCHAR(50), o.orderdeliveredtime, 126) AS orderdeliveredtime,

            CAST(o.ordercancelled AS INT) AS ordercancelled,
            CAST(o.ordercalcelledby AS VARCHAR(MAX)) AS ordercalcelledby,
            CONVERT(VARCHAR(50), o.ordercancelledtime, 126) AS ordercancelledtime,
            CAST(o.ordercancelledreason AS VARCHAR(MAX)) AS ordercancelledreason,

            CAST(o.rcu AS VARCHAR(MAX)) AS rcu,
            CONVERT(VARCHAR(50), o.rcm, 126) AS rcm,
            CAST(o.luu AS VARCHAR(MAX)) AS luu,
            CONVERT(VARCHAR(50), o.lum, 126) AS lum,
            CAST(o.orderdata AS VARCHAR(MAX)) AS orderdata,
            CAST(o.paymentmode AS VARCHAR(30)) AS paymentmode,
            CAST(o.paymentstatus AS VARCHAR(30)) AS paymentstatus,
            CAST(o.user_mobile AS VARCHAR(50)) AS user_mobile,

            ISNULL((
                SELECT dm.*
                FROM dbo.fn_get_dailymilk_product_foruser(CONVERT(VARCHAR(64), o.userid)) AS dm
                FOR JSON PATH, INCLUDE_NULL_VALUES
            ), '[]') AS dailymilk_json,

            CAST((
                SELECT TOP 1 dmr.dob
                FROM dbo.tbl_dailymilkregistration dmr
                WHERE dmr.userid = o.userid
                  AND dmr.status = 1
            ) AS VARCHAR(50)) AS DOB,

            CAST('normal_order' AS VARCHAR(50)) AS order_type,

            CAST(NULL AS INT) AS dk_orderplaced,
            CAST(NULL AS VARCHAR(MAX)) AS dk_orderplacedby,
            CAST(NULL AS VARCHAR(50)) AS dk_orderplacedtime,
            CAST(NULL AS INT) AS dk_orderaccepted,
            CAST(NULL AS VARCHAR(MAX)) AS dk_orderacceptedby,
            CAST(NULL AS VARCHAR(50)) AS dk_orderacceptedtime,
            CAST(NULL AS INT) AS dk_orderpreparing,
            CAST(NULL AS VARCHAR(MAX)) AS dk_orderpreparingby,
            CAST(NULL AS VARCHAR(50)) AS dk_orderpreparingtime,
            CAST(NULL AS INT) AS dk_orderready,
            CAST(NULL AS VARCHAR(MAX)) AS dk_orderreadyby,
            CAST(NULL AS VARCHAR(50)) AS dk_orderreadytime,
            CAST(NULL AS INT) AS dk_orderassigned,
            CAST(NULL AS VARCHAR(MAX)) AS dk_orderassignedby,
            CAST(NULL AS VARCHAR(50)) AS dk_orderassignedtime,
            CAST(NULL AS INT) AS dk_orderpicked,
            CAST(NULL AS VARCHAR(MAX)) AS dk_orderpickedby,
            CAST(NULL AS VARCHAR(50)) AS dk_orderpickedtime,
            CAST(NULL AS INT) AS dk_orderdelivered,
            CAST(NULL AS VARCHAR(MAX)) AS dk_orderdeliveredby,
            CAST(NULL AS VARCHAR(50)) AS dk_orderdeliveredtime,
            CAST(NULL AS INT) AS dk_ordercancelled,
            CAST(NULL AS VARCHAR(MAX)) AS dk_ordercancelledby,
            CAST(NULL AS VARCHAR(50)) AS dk_ordercancelledtime,
            CAST(NULL AS INT) AS dk_orderrejected,
            CAST(NULL AS VARCHAR(MAX)) AS dk_orderrejectedby,
            CAST(NULL AS VARCHAR(50)) AS dk_orderrejectedtime
        FROM #Orders AS o
    ),

    TodayDM AS (
        SELECT
            CAST(d.productorderid AS VARCHAR(100)) AS productorderid,
            CAST(d.userid AS VARCHAR(64)) AS userid,
            CAST(d.name AS VARCHAR(MAX)) AS name,
            CAST(d.isdailymilkuser AS INT) AS isdailymilkuser,
            CAST(d.mappedpartnerid AS VARCHAR(100)) AS mappedpartnerid,
            CAST(d.itemtotal AS FLOAT) AS itemtotal,
            CAST(d.deliverycharge AS FLOAT) AS deliverycharge,
            CAST(d.tax AS FLOAT) AS tax,
            CAST(d.deliveryaddress AS VARCHAR(MAX)) AS deliveryaddress,
            CAST(d.deliverycity AS VARCHAR(100)) AS deliverycity,
            CAST(d.deliverystate AS VARCHAR(100)) AS deliverystate,
            CAST(d.deliverypincode AS VARCHAR(50)) AS deliverypincode,
            CAST(d.latitude AS VARCHAR(50)) AS latitude,
            CAST(d.longitude AS VARCHAR(50)) AS longitude,
            CAST(d.ordertime AS VARCHAR(50)) AS ordertime,
            CAST(d.orderstatus AS VARCHAR(MAX)) AS orderstatus,

            CAST(d.orderplaced AS INT) AS orderplaced,
            CAST(d.orderplacedby AS VARCHAR(MAX)) AS orderplacedby,
            CAST(d.orderpalcedtime AS VARCHAR(50)) AS orderpalcedtime,

            CAST(d.orderconfirmed AS INT) AS orderconfirmed,
            CAST(d.orderconfirmedby AS VARCHAR(MAX)) AS orderconfirmedby,
            CAST(d.orderconfirmedtime AS VARCHAR(50)) AS orderconfirmedtime,

            CAST(d.orderpacked AS INT) AS orderpacked,
            CAST(d.orderpackedby AS VARCHAR(MAX)) AS orderpackedby,
            CAST(d.orderpackedtime AS VARCHAR(50)) AS orderpackedtime,

            CAST(d.orderoutofdelivery AS INT) AS orderoutofdelivery,
            CAST(d.orderoutofdeliveryby AS VARCHAR(MAX)) AS orderoutofdeliveryby,
            CAST(d.orderoutofdeliverytime AS VARCHAR(50)) AS orderoutofdeliverytime,

            CAST(d.orderdelivered AS INT) AS orderdelivered,
            CAST(d.orderdeliveredby AS VARCHAR(MAX)) AS orderdeliveredby,
            CAST(d.orderdeliveredtime AS VARCHAR(50)) AS orderdeliveredtime,

            CAST(d.ordercancelled AS INT) AS ordercancelled,
            CAST(d.ordercalcelledby AS VARCHAR(MAX)) AS ordercalcelledby,
            CAST(d.ordercancelledtime AS VARCHAR(50)) AS ordercancelledtime,
            CAST(d.ordercancelledreason AS VARCHAR(MAX)) AS ordercancelledreason,

            CAST(d.rcu AS VARCHAR(MAX)) AS rcu,
            CAST(d.rcm AS VARCHAR(50)) AS rcm,
            CAST(d.luu AS VARCHAR(MAX)) AS luu,
            CAST(d.lum AS VARCHAR(50)) AS lum,
            CAST(d.orderdata AS VARCHAR(MAX)) AS orderdata,
            CAST(NULL AS VARCHAR(30)) AS paymentmode,
            CAST(NULL AS VARCHAR(30)) AS paymentstatus,
            CAST(d.user_mobile AS VARCHAR(50)) AS user_mobile,
            CAST(d.dailymilk_json AS VARCHAR(MAX)) AS dailymilk_json,
            CAST(NULL AS VARCHAR(50)) AS DOB,
            CAST('today_dailymilk_delivery' AS VARCHAR(50)) AS order_type,

            CAST(NULL AS INT) AS dk_orderplaced,
            CAST(NULL AS VARCHAR(MAX)) AS dk_orderplacedby,
            CAST(NULL AS VARCHAR(50)) AS dk_orderplacedtime,
            CAST(NULL AS INT) AS dk_orderaccepted,
            CAST(NULL AS VARCHAR(MAX)) AS dk_orderacceptedby,
            CAST(NULL AS VARCHAR(50)) AS dk_orderacceptedtime,
            CAST(NULL AS INT) AS dk_orderpreparing,
            CAST(NULL AS VARCHAR(MAX)) AS dk_orderpreparingby,
            CAST(NULL AS VARCHAR(50)) AS dk_orderpreparingtime,
            CAST(NULL AS INT) AS dk_orderready,
            CAST(NULL AS VARCHAR(MAX)) AS dk_orderreadyby,
            CAST(NULL AS VARCHAR(50)) AS dk_orderreadytime,
            CAST(NULL AS INT) AS dk_orderassigned,
            CAST(NULL AS VARCHAR(MAX)) AS dk_orderassignedby,
            CAST(NULL AS VARCHAR(50)) AS dk_orderassignedtime,
            CAST(NULL AS INT) AS dk_orderpicked,
            CAST(NULL AS VARCHAR(MAX)) AS dk_orderpickedby,
            CAST(NULL AS VARCHAR(50)) AS dk_orderpickedtime,
            CAST(NULL AS INT) AS dk_orderdelivered,
            CAST(NULL AS VARCHAR(MAX)) AS dk_orderdeliveredby,
            CAST(NULL AS VARCHAR(50)) AS dk_orderdeliveredtime,
            CAST(NULL AS INT) AS dk_ordercancelled,
            CAST(NULL AS VARCHAR(MAX)) AS dk_ordercancelledby,
            CAST(NULL AS VARCHAR(50)) AS dk_ordercancelledtime,
            CAST(NULL AS INT) AS dk_orderrejected,
            CAST(NULL AS VARCHAR(MAX)) AS dk_orderrejectedby,
            CAST(NULL AS VARCHAR(50)) AS dk_orderrejectedtime
        FROM dbo.fn_get_today_dailymilk_deliveries() AS d
        WHERE (@UserId IS NULL OR d.userid = @UserId)
    ),

    KitchenOrders AS (
        SELECT
            CAST(dk.orderid AS VARCHAR(100)) AS productorderid,
            CAST(dk.userid AS VARCHAR(64)) AS userid,
            CAST(COALESCE(u.name, dk.rcu) AS VARCHAR(MAX)) AS name,
            CAST(4 AS INT) AS isdailymilkuser,
            CAST(dk.mappedpartnerid AS VARCHAR(100)) AS mappedpartnerid,
            CAST(dk.itemtotal AS FLOAT) AS itemtotal,
            CAST(dk.deliverycharge AS FLOAT) AS deliverycharge,
            CAST(dk.tax AS FLOAT) AS tax,
            CAST(dk.deliveryaddress AS VARCHAR(MAX)) AS deliveryaddress,
            CAST(dk.deliverycity AS VARCHAR(100)) AS deliverycity,
            CAST(dk.deliverystate AS VARCHAR(100)) AS deliverystate,
            CAST(dk.deliverypincode AS VARCHAR(50)) AS deliverypincode,
            CAST(dk.latitude AS VARCHAR(50)) AS latitude,
            CAST(dk.longitude AS VARCHAR(50)) AS longitude,
            CONVERT(VARCHAR(50), dk.rcm, 126) AS ordertime,
            CAST(dk.orderstatus AS VARCHAR(MAX)) AS orderstatus,

            CAST(ISNULL(dk.orderplaced, 1) AS INT) AS orderplaced,
            CAST(COALESCE(dk.orderplacedby, dk.rcu) AS VARCHAR(MAX)) AS orderplacedby,
            CONVERT(VARCHAR(50), COALESCE(dk.orderplacedtime, dk.rcm), 126) AS orderpalcedtime,

            CAST(CASE WHEN dk.orderaccepted = 1 OR dk.orderstatus IN ('Accepted','Preparing','Ready','Assigned','Picked','Delivered') THEN 1 ELSE NULL END AS INT) AS orderconfirmed,
            CAST(dk.orderacceptedby AS VARCHAR(MAX)) AS orderconfirmedby,
            CONVERT(VARCHAR(50), dk.orderacceptedtime, 126) AS orderconfirmedtime,

            CAST(CASE WHEN dk.orderready = 1 OR dk.orderstatus IN ('Ready','Assigned','Picked','Delivered') THEN 1 ELSE NULL END AS INT) AS orderpacked,
            CAST(dk.orderreadyby AS VARCHAR(MAX)) AS orderpackedby,
            CONVERT(VARCHAR(50), dk.orderreadytime, 126) AS orderpackedtime,

            CAST(CASE WHEN dk.orderpicked = 1 OR dk.orderstatus IN ('Picked','Delivered') THEN 1 ELSE NULL END AS INT) AS orderoutofdelivery,
            CAST(dk.orderpickedby AS VARCHAR(MAX)) AS orderoutofdeliveryby,
            CONVERT(VARCHAR(50), dk.orderpickedtime, 126) AS orderoutofdeliverytime,

            CAST(CASE WHEN dk.orderdelivered = 1 OR dk.orderstatus = 'Delivered' THEN 1 ELSE NULL END AS INT) AS orderdelivered,
            CAST(dk.orderdeliveredby AS VARCHAR(MAX)) AS orderdeliveredby,
            CONVERT(VARCHAR(50), dk.orderdeliveredtime, 126) AS orderdeliveredtime,

            CAST(CASE WHEN dk.ordercancelled = 1 OR dk.orderrejected = 1 OR dk.orderstatus IN ('Cancelled','Rejected') THEN 1 ELSE NULL END AS INT) AS ordercancelled,
            CAST(COALESCE(dk.ordercancelledby, dk.orderrejectedby) AS VARCHAR(MAX)) AS ordercalcelledby,
            CONVERT(VARCHAR(50), COALESCE(dk.ordercancelledtime, dk.orderrejectedtime), 126) AS ordercancelledtime,
            CAST(dk.rejectionreason AS VARCHAR(MAX)) AS ordercancelledreason,

            CAST(dk.rcu AS VARCHAR(MAX)) AS rcu,
            CONVERT(VARCHAR(50), dk.rcm, 126) AS rcm,
            CAST(dk.luu AS VARCHAR(MAX)) AS luu,
            CONVERT(VARCHAR(50), dk.lum, 126) AS lum,
            CAST(dk.orderdata AS VARCHAR(MAX)) AS orderdata,
            CAST(dk.paymentmode AS VARCHAR(30)) AS paymentmode,
            CAST(dk.paymentstatus AS VARCHAR(30)) AS paymentstatus,
            CAST(dbo.fn_getusercontact(dk.userid) AS VARCHAR(50)) AS user_mobile,
            CAST('[]' AS VARCHAR(MAX)) AS dailymilk_json,
            CAST(NULL AS VARCHAR(50)) AS DOB,
            CAST('kitchen_order' AS VARCHAR(50)) AS order_type,

            CAST(ISNULL(dk.orderplaced, 1) AS INT) AS dk_orderplaced,
            CAST(COALESCE(dk.orderplacedby, dk.rcu) AS VARCHAR(MAX)) AS dk_orderplacedby,
            CONVERT(VARCHAR(50), COALESCE(dk.orderplacedtime, dk.rcm), 126) AS dk_orderplacedtime,

            CAST(dk.orderaccepted AS INT) AS dk_orderaccepted,
            CAST(dk.orderacceptedby AS VARCHAR(MAX)) AS dk_orderacceptedby,
            CONVERT(VARCHAR(50), dk.orderacceptedtime, 126) AS dk_orderacceptedtime,

            CAST(dk.orderpreparing AS INT) AS dk_orderpreparing,
            CAST(dk.orderpreparingby AS VARCHAR(MAX)) AS dk_orderpreparingby,
            CONVERT(VARCHAR(50), dk.orderpreparingtime, 126) AS dk_orderpreparingtime,

            CAST(dk.orderready AS INT) AS dk_orderready,
            CAST(dk.orderreadyby AS VARCHAR(MAX)) AS dk_orderreadyby,
            CONVERT(VARCHAR(50), dk.orderreadytime, 126) AS dk_orderreadytime,

            CAST(dk.orderassigned AS INT) AS dk_orderassigned,
            CAST(dk.orderassignedby AS VARCHAR(MAX)) AS dk_orderassignedby,
            CONVERT(VARCHAR(50), dk.orderassignedtime, 126) AS dk_orderassignedtime,

            CAST(dk.orderpicked AS INT) AS dk_orderpicked,
            CAST(dk.orderpickedby AS VARCHAR(MAX)) AS dk_orderpickedby,
            CONVERT(VARCHAR(50), dk.orderpickedtime, 126) AS dk_orderpickedtime,

            CAST(dk.orderdelivered AS INT) AS dk_orderdelivered,
            CAST(dk.orderdeliveredby AS VARCHAR(MAX)) AS dk_orderdeliveredby,
            CONVERT(VARCHAR(50), dk.orderdeliveredtime, 126) AS dk_orderdeliveredtime,

            CAST(dk.ordercancelled AS INT) AS dk_ordercancelled,
            CAST(dk.ordercancelledby AS VARCHAR(MAX)) AS dk_ordercancelledby,
            CONVERT(VARCHAR(50), dk.ordercancelledtime, 126) AS dk_ordercancelledtime,

            CAST(dk.orderrejected AS INT) AS dk_orderrejected,
            CAST(dk.orderrejectedby AS VARCHAR(MAX)) AS dk_orderrejectedby,
            CONVERT(VARCHAR(50), dk.orderrejectedtime, 126) AS dk_orderrejectedtime
        FROM dbo.tbl_dk_orders AS dk
        LEFT JOIN dbo.tbl_user AS u ON u.transid = dk.userid
        WHERE (@UserId    IS NULL OR dk.userid = @UserId)
          AND (@OrderFrom IS NULL OR dk.rcm >= @OrderFrom)
          AND (@OrderTo   IS NULL OR dk.rcm <  @OrderTo)
          AND (@KitchenId IS NULL OR dk.kitchenid = @KitchenId)
    )

    SELECT *
    FROM (
        SELECT * FROM BaseOrders
        UNION ALL
        SELECT * FROM TodayDM
        UNION ALL
        SELECT * FROM KitchenOrders
    ) AS x
    ORDER BY x.rcm DESC, x.productorderid;

    DROP TABLE #Orders;
END;