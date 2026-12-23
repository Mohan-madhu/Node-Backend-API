const express = require('express');
const router = express.Router();
const { pool, poolConnect } = require('../../config/db_dearbasket');

const isAdmin = (req) => String(req.auth?.role || req.auth?.usertype || '').toUpperCase() === 'ADMIN';
const count = async (query) => {
  try {
    const result = await pool.request().query(query);
    return Number(result.recordset?.[0]?.count || 0);
  } catch (error) {
    console.warn('[AdminDashboard] badge query skipped:', error.message);
    return 0;
  }
};

router.get('/BadgeCounts', async (req, res, next) => {
  try {
    if (!isAdmin(req)) return res.status(403).json({ message: 'Admin access is required.' });
    await poolConnect;
    const values = await Promise.all([
      count("SELECT COUNT_BIG(1) AS count FROM dbo.tbl_partner_applications WHERE UPPER(LTRIM(RTRIM(applicationstatus))) = 'PENDING'"),
      count('SELECT COUNT_BIG(1) AS count FROM dbo.tbl_dailymilkregistration WHERE status = 0'),
      count('SELECT COUNT_BIG(1) AS count FROM dbo.tbl_pregnancyapplications WHERE applicationstatus = 0'),
      count("SELECT COUNT_BIG(1) AS count FROM dbo.tbl_dailymilk_complaint_conversations WHERE UPPER(ISNULL(conversationstatus, 'OPEN')) NOT IN ('CLOSED', 'RESOLVED')"),
      count("SELECT COUNT_BIG(1) AS count FROM dbo.tbl_dailymilk_cancellation_requests WHERE UPPER(LTRIM(RTRIM(status))) = 'PENDING'"),
       count("SELECT COUNT_BIG(1) AS count FROM dbo.tbl_product_orders WHERE ISNULL(isdailymilkuser, 0) = 0 AND LOWER(LTRIM(RTRIM(ISNULL(orderstatus, '')))) IN ('pending', 'placed', 'order placed')"),
       count("SELECT COUNT_BIG(1) AS count FROM dbo.tbl_product_orders WHERE ISNULL(isdailymilkuser, 0) IN (1, 2, 3) AND LOWER(LTRIM(RTRIM(ISNULL(orderstatus, '')))) IN ('pending', 'placed', 'order placed')"),
       count("SELECT COUNT_BIG(1) AS count FROM dbo.tbl_dk_orders WHERE LOWER(LTRIM(RTRIM(ISNULL(orderstatus, '')))) IN ('placed', 'pending', 'order placed')"),
      count("SELECT COUNT_BIG(1) AS count FROM dbo.tbl_partner_payout_applications WHERE UPPER(LTRIM(RTRIM(payoutapplicationstatus))) IN ('APPLIED', 'APPROVED')"),
      count("SELECT COUNT_BIG(1) AS count FROM dbo.tbl_product_returns WHERE UPPER(LTRIM(RTRIM(returnstatus))) NOT IN ('REJECTED', 'REFUNDED', 'CLOSED')")
    ]);
    res.set('Cache-Control', 'no-store');
    res.json({ Response: {
      partnerApplications: values[0], milkApproval: values[1], pregnancyApplications: values[2],
      milkComplaints: values[3], milkCancellationRequests: values[4], fastDeliveryOrders: values[5],
      dailyMilkGroceryOrders: values[6], kitchenOrders: values[7], paymentApproval: values[8], returnOrders: values[9]
    }});
  } catch (error) { next(error); }
});

module.exports = router;
