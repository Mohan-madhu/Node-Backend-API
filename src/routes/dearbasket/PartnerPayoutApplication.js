const express = require('express');
const router = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_dearbasket');

const IST_NOW_SQL = `DATEADD(MINUTE, 330, GETUTCDATE())`;
const PARTNER_PAYOUT_PER_ORDER = Number(process.env.PARTNER_PAYOUT_PER_ORDER || 50);
const ADMIN_ROLE = 'ADMIN';

const ALLOWED_PAYOUT_TRANSITIONS = Object.freeze({
  applied: ['approved', 'cancelled', 'rejected'],
  approved: ['paid', 'cancelled', 'rejected'],
  paid: ['verified'],
  verified: [],
  cancelled: [],
  rejected: [],
});

function isAdmin(req) {
  return String(req.auth?.role || '').trim().toUpperCase() === ADMIN_ROLE;
}

function authenticatedPartnerId(req) {
  return String(req.auth?.userId || '').trim();
}

function partnerOwns(req, partnerid) {
  return isAdmin(req) || (
    authenticatedPartnerId(req) !== '' &&
    authenticatedPartnerId(req).toLowerCase() === String(partnerid || '').trim().toLowerCase()
  );
}

/**
 * Split comma separated ids into clean array
 */
function parseOrderIds(orderIdsString) {
  if (!orderIdsString || typeof orderIdsString !== 'string') return [];
  return orderIdsString
    .split(',')
    .map(x => x.trim())
    .filter(Boolean);
}

/**
 * Find possible columns in tbl_product_orders that may hold order identifiers.
 * This allows matching mixed values:
 * - productorderid like 369DO-B-20260301-02
 * - GUID-like values like 6f53a65c-efc9-49ea-8f23-3eb33d152756
 */
async function getOrderIdentifierColumns(transaction) {
  const request = new sql.Request(transaction);

  const result = await request.query(`
    SELECT name
    FROM sys.columns
    WHERE object_id = OBJECT_ID('dbo.tbl_product_orders')
  `);

  const existing = result.recordset.map(r => String(r.name).toLowerCase());

  // Add here if your table has some other id column names
  const candidates = [
    'productorderid',
    'orderid',
    'productorderguid',
    'orderguid',
    'orderuid',
    'uid',
    'id'
  ];

  return candidates.filter(col => existing.includes(col.toLowerCase()));
}

/**
 * Sync tbl_product_orders based on payout application.
 * Supports mixed values in payoutapplicationorderids:
 * - direct productorderid values
 * - GUID values, if there is a GUID column present in tbl_product_orders
 */
async function syncProductOrdersByPayout({
  transaction,
  payoutapplicationid,
  payoutapplicationstatus,
  payoutapplicationorderids,
  markPaid = false,
  clearPayoutId = false,
  luu = null
}) {
  const orderIds = parseOrderIds(payoutapplicationorderids);

  if (orderIds.length === 0) {
    return {
      updatedOrders: 0,
      matchedColumns: []
    };
  }

  const identifierColumns = await getOrderIdentifierColumns(transaction);

  if (identifierColumns.length === 0) {
    throw new Error(
      'No usable identifier columns found in tbl_product_orders. Please add productorderid/orderid/orderguid-like column.'
    );
  }

  const request = new sql.Request(transaction);

  const valueParams = [];
  orderIds.forEach((id, index) => {
    const paramName = `orderValue${index}`;
    request.input(paramName, sql.VarChar(sql.MAX), id);
    valueParams.push(`@${paramName}`);
  });

  request.input(
    'partnerpayoutapplicationid',
    sql.VarChar(sql.MAX),
    clearPayoutId ? null : payoutapplicationid
  );
  request.input(
    'partnerpayoutapplicationstatus',
    sql.VarChar(sql.MAX),
    payoutapplicationstatus || null
  );
  request.input('partnerpayoutpaid', sql.Bit, markPaid ? 1 : 0);
  request.input('luu', sql.VarChar(sql.MAX), luu);

  // Match against every usable id column found in table
  const whereParts = identifierColumns.map(col => {
    return `TRY_CONVERT(VARCHAR(100), ${col}) IN (${valueParams.join(',')})`;
  });

  const updateSql = `
    UPDATE tbl_product_orders
    SET
      partnerpayoutapplicationid = @partnerpayoutapplicationid,
      partnerpayoutapplicationstatus = @partnerpayoutapplicationstatus,
      partnerpayoutpaid = @partnerpayoutpaid,
      luu = COALESCE(@luu, luu),
      lum = ${IST_NOW_SQL}
    WHERE ${whereParts.join(' OR ')};

    SELECT @@ROWCOUNT AS affected;
  `;

  const result = await request.query(updateSql);

  return {
    updatedOrders: result.recordset[0]?.affected || 0,
    matchedColumns: identifierColumns
  };
}

// Kitchen orders use orderid (not productorderid), but must be marked in the
// same payout transaction as regular product orders.
async function syncKitchenOrdersByPayout({
  transaction,
  payoutapplicationid,
  payoutapplicationstatus,
  payoutapplicationorderids,
  markPaid = false,
  clearPayoutId = false,
  luu = null
}) {
  const orderIds = parseOrderIds(payoutapplicationorderids);
  if (!orderIds.length) return { updatedOrders: 0 };

  const request = new sql.Request(transaction);
  const values = orderIds.map((id, index) => {
    const name = `kitchenOrderValue${index}`;
    request.input(name, sql.VarChar(sql.MAX), id);
    return `@${name}`;
  });
  request.input('kitchenPayoutApplicationId', sql.VarChar(sql.MAX), clearPayoutId ? null : payoutapplicationid);
  request.input('kitchenPayoutStatus', sql.VarChar(sql.MAX), payoutapplicationstatus || null);
  request.input('kitchenPayoutPaid', sql.Bit, markPaid ? 1 : 0);
  request.input('kitchenPayoutLuu', sql.VarChar(sql.MAX), luu);
  const result = await request.query(`
    UPDATE dbo.tbl_dk_orders
    SET partnerpayoutapplicationid = @kitchenPayoutApplicationId,
        partnerpayoutapplicationstatus = @kitchenPayoutStatus,
        partnerpayoutpaid = @kitchenPayoutPaid,
        luu = COALESCE(@kitchenPayoutLuu, luu),
        lum = ${IST_NOW_SQL}
    WHERE TRY_CONVERT(VARCHAR(100), orderid) IN (${values.join(',')});
    SELECT @@ROWCOUNT AS affected;
  `);
  return { updatedOrders: result.recordset[0]?.affected || 0 };
}

/**
 * Get payout application by id
 */
async function getPayoutApplicationById(transaction, payoutapplicationid) {
  const request = new sql.Request(transaction);
  request.input('payoutapplicationid', sql.VarChar(sql.MAX), payoutapplicationid);

  const result = await request.query(`
    SELECT *
    FROM tbl_partner_payout_applications WITH (UPDLOCK, HOLDLOCK)
    WHERE payoutapplicationid = @payoutapplicationid
  `);

  return result.recordset[0] || null;
}

/**
 * Common payout status update helper
 */
async function updatePayoutStatus({
  req,
  payoutapplicationid,
  setClause,
  inputs = [],
  finalStatus,
  luu,
  markPaid = false,
  clearPayoutId = false
}) {
  await poolConnect;
  const transaction = new sql.Transaction(pool);

  try {
    await transaction.begin();

    const currentPayout = await getPayoutApplicationById(transaction, payoutapplicationid);
    if (!currentPayout) {
      await transaction.rollback();
      return { notFound: true };
    }
    if (!partnerOwns(req, currentPayout.partnerid)) {
      await transaction.rollback();
      return { forbidden: true };
    }
    const currentStatus = String(currentPayout.payoutapplicationstatus || '').trim().toLowerCase();
    const targetStatus = String(finalStatus || '').trim().toLowerCase();
    if (!ALLOWED_PAYOUT_TRANSITIONS[currentStatus]?.includes(targetStatus)) {
      await transaction.rollback();
      return {
        invalidTransition: true,
        message: `Invalid payout status transition from ${currentPayout.payoutapplicationstatus} to ${finalStatus}.`,
      };
    }

    const request = new sql.Request(transaction);
    request.input('payoutapplicationid', sql.VarChar(sql.MAX), payoutapplicationid);
    request.input('luu', sql.VarChar(sql.MAX), luu);
    request.input('finalStatus', sql.VarChar(sql.MAX), finalStatus);

    for (const item of inputs) {
      request.input(item.name, item.type, item.value);
    }

    const updateResult = await request.query(`
      UPDATE tbl_partner_payout_applications
      SET
        ${setClause},
        payoutapplicationstatus = @finalStatus,
        luu = @luu,
        lum = ${IST_NOW_SQL}
      WHERE payoutapplicationid = @payoutapplicationid;

      SELECT @@ROWCOUNT AS affected;
    `);

    const affected = updateResult.recordset[0]?.affected || 0;

    if (affected === 0) {
      await transaction.rollback();
      return { notFound: true };
    }

    const payoutRow = await getPayoutApplicationById(transaction, payoutapplicationid);

    if (!payoutRow) {
      await transaction.rollback();
      return { notFound: true };
    }

    const syncResult = await syncProductOrdersByPayout({
      transaction,
      payoutapplicationid: payoutRow.payoutapplicationid,
      payoutapplicationstatus: finalStatus,
      payoutapplicationorderids: payoutRow.payoutapplicationorderids,
      markPaid,
      clearPayoutId,
      luu
    });
    const kitchenSyncResult = await syncKitchenOrdersByPayout({
      transaction,
      payoutapplicationid: payoutRow.payoutapplicationid,
      payoutapplicationstatus: finalStatus,
      payoutapplicationorderids: payoutRow.payoutapplicationorderids,
      markPaid,
      clearPayoutId,
      luu
    });

    await transaction.commit();

    return {
      notFound: false,
      payout: payoutRow,
      updatedOrders: syncResult.updatedOrders,
      updatedKitchenOrders: kitchenSyncResult.updatedOrders,
      matchedColumns: syncResult.matchedColumns
    };
  } catch (err) {
    try {
      await transaction.rollback();
    } catch (_) {}
    throw err;
  }
}


// ==============================
// GET all payout applications
// ==============================
router.get('/', async (req, res, next) => {
  try {
    await poolConnect;

    const result = await pool.request().query(`
      SELECT *
      FROM tbl_partner_payout_applications
      ORDER BY rcm DESC
    `);

    res.json({ Response: result.recordset });
  } catch (err) {
    next(err);
  }
});


// ==============================
// GET payout applications by partner
// ==============================
router.get('/partner/:partnerid', async (req, res, next) => {
  try {
    if (!partnerOwns(req, req.params.partnerid)) {
      return res.status(403).json({ message: 'You can only access your own payout applications.' });
    }
    await poolConnect;

    const result = await pool.request()
      .input('partnerid', sql.VarChar(sql.MAX), req.params.partnerid)
      .query(`
        SELECT *
        FROM tbl_partner_payout_applications
        WHERE partnerid = @partnerid
        ORDER BY rcm DESC
      `);

    res.json({ Response: result.recordset });
  } catch (err) {
    next(err);
  }
});


// ==============================
// GET payout applications by status
// ==============================
router.get('/status/:status', async (req, res, next) => {
  try {
    await poolConnect;

    const result = await pool.request()
      .input('status', sql.VarChar(sql.MAX), req.params.status)
      .query(`
        SELECT *
        FROM tbl_partner_payout_applications
        WHERE payoutapplicationstatus = @status
        ORDER BY rcm DESC
      `);

    res.json({ Response: result.recordset });
  } catch (err) {
    next(err);
  }
});


// ==============================
// CREATE payout application
// ==============================
router.post('/', async (req, res, next) => {
  const transaction = new sql.Transaction(pool);

  try {
    const {
      partnerid: requestedPartnerId,
      partnername,
      nooforders,
      totalamount,
      payouttype,
      payoutgpaynumber,
      payoutbankname,
      payoutaccountnumber,
      payoutifsc,
      payoutapplicationapplied,
      payoutapplicationappliedby,
      payoutapplicationorderids,
      payoutapplicationproductorderids,
      payoutapplicationkitchenorderids,
      rcu
    } = req.body;

    const partnerid = isAdmin(req) ? requestedPartnerId : authenticatedPartnerId(req);

    if (!partnerid || !rcu) {
      return res.status(400).json({
        message: 'partnerid and rcu are required.'
      });
    }

    if (!partnerOwns(req, requestedPartnerId)) {
      return res.status(403).json({ message: 'Payout applications may only be created for the authenticated partner.' });
    }

    await poolConnect;
    await transaction.begin();

    const requestedProductOrderIds = [...new Set(parseOrderIds(
      payoutapplicationproductorderids || payoutapplicationorderids
    ))];
    const requestedKitchenOrderIds = [...new Set(parseOrderIds(payoutapplicationkitchenorderids))];
    if (requestedProductOrderIds.length + requestedKitchenOrderIds.length === 0) {
      await transaction.rollback();
      return res.status(400).json({ message: 'At least one payout order is required.' });
    }
    const findEligible = async (table, idColumn, ids, prefix) => {
      if (!ids.length) return [];
      const request = new sql.Request(transaction);
      request.input(`${prefix}PartnerId`, sql.VarChar(sql.MAX), partnerid);
      const values = ids.map((id, index) => {
        const name = `${prefix}Order${index}`;
        request.input(name, sql.VarChar(sql.MAX), id);
        return `@${name}`;
      });
      const result = await request.query(`
        SELECT ${idColumn} AS orderid
        FROM ${table} WITH (UPDLOCK, HOLDLOCK)
        WHERE TRY_CONVERT(VARCHAR(100), ${idColumn}) IN (${values.join(',')})
          AND mappedpartnerid = @${prefix}PartnerId
          AND LOWER(ISNULL(orderstatus, '')) IN ('delivered', 'order delivered')
          AND (NULLIF(LTRIM(RTRIM(ISNULL(partnerpayoutapplicationid, ''))), '') IS NULL
               OR LOWER(LTRIM(RTRIM(partnerpayoutapplicationid))) = 'partner not applied for payout')
          AND ISNULL(partnerpayoutpaid, 0) = 0;
      `);
      return result.recordset.map((row) => String(row.orderid));
    };
    const eligibleProductOrderIds = await findEligible('dbo.tbl_product_orders', 'productorderid', requestedProductOrderIds, 'product');
    const eligibleKitchenOrderIds = await findEligible('dbo.tbl_dk_orders', 'orderid', requestedKitchenOrderIds, 'kitchen');
    if (eligibleProductOrderIds.length !== requestedProductOrderIds.length ||
        eligibleKitchenOrderIds.length !== requestedKitchenOrderIds.length) {
      await transaction.rollback();
      return res.status(409).json({
        message: 'Only unique delivered orders belonging to this partner and not already paid can be submitted.',
        eligibleOrders: eligibleProductOrderIds.length + eligibleKitchenOrderIds.length,
      });
    }
    const eligibleOrderIds = [...eligibleProductOrderIds, ...eligibleKitchenOrderIds];
    const serverNoOfOrders = eligibleOrderIds.length;
    const serverTotalAmount = serverNoOfOrders * PARTNER_PAYOUT_PER_ORDER;

    const request = new sql.Request(transaction);

    const insertResult = await request
      .input('partnerid', sql.VarChar(sql.MAX), partnerid)
      .input('partnername', sql.VarChar(sql.MAX), partnername || null)
      .input('nooforders', sql.VarChar(sql.MAX), String(serverNoOfOrders))
      .input('totalamount', sql.VarChar(sql.MAX), String(serverTotalAmount))
      .input('payouttype', sql.VarChar(sql.MAX), payouttype || null)
      .input('payoutgpaynumber', sql.VarChar(sql.MAX), payoutgpaynumber || null)
      .input('payoutbankname', sql.VarChar(sql.MAX), payoutbankname || null)
      .input('payoutaccountnumber', sql.VarChar(sql.MAX), payoutaccountnumber || null)
      .input('payoutifsc', sql.VarChar(sql.MAX), payoutifsc || null)
      .input('payoutapplicationapplied', sql.VarChar(sql.MAX), payoutapplicationapplied || '1')
      .input('payoutapplicationappliedby', sql.VarChar(sql.MAX), payoutapplicationappliedby || null)
      .input('payoutapplicationorderids', sql.VarChar(sql.MAX), eligibleOrderIds.join(','))
      .input('payoutapplicationstatus', sql.VarChar(sql.MAX), 'Applied')
      .input('rcu', sql.VarChar(sql.MAX), rcu)
      .query(`
        INSERT INTO tbl_partner_payout_applications (
          partnerid,
          partnername,
          nooforders,
          totalamount,
          payouttype,
          payoutgpaynumber,
          payoutbankname,
          payoutaccountnumber,
          payoutifsc,
          payoutapplicationapplied,
          payoutapplicationappliedby,
          payoutapplicationstatus,
          payoutapplicationorderids,
          rcu
        )
        OUTPUT INSERTED.*
        VALUES (
          @partnerid,
          @partnername,
          @nooforders,
          @totalamount,
          @payouttype,
          @payoutgpaynumber,
          @payoutbankname,
          @payoutaccountnumber,
          @payoutifsc,
          @payoutapplicationapplied,
          @payoutapplicationappliedby,
          @payoutapplicationstatus,
          @payoutapplicationorderids,
          @rcu
        )
      `);

    const inserted = insertResult.recordset[0];

    const syncResult = await syncProductOrdersByPayout({
      transaction,
      payoutapplicationid: inserted.payoutapplicationid,
      payoutapplicationstatus: 'Applied',
      payoutapplicationorderids: inserted.payoutapplicationorderids,
      markPaid: false,
      clearPayoutId: false,
      luu: rcu
    });
    const kitchenSyncResult = await syncKitchenOrdersByPayout({
      transaction,
      payoutapplicationid: inserted.payoutapplicationid,
      payoutapplicationstatus: 'Applied',
      payoutapplicationorderids: eligibleKitchenOrderIds.join(','),
      markPaid: false,
      clearPayoutId: false,
      luu: rcu
    });

    await transaction.commit();

    res.status(201).json({
      message: 'Payout application created successfully.',
      updatedOrders: syncResult.updatedOrders,
      updatedKitchenOrders: kitchenSyncResult.updatedOrders,
      matchedColumns: syncResult.matchedColumns,
      Response: inserted
    });
  } catch (err) {
    try {
      await transaction.rollback();
    } catch (_) {}
    console.error('Error creating payout application:', err);
    next(err);
  }
});


// ==============================
// APPROVE payout application
// ==============================
router.put('/approve', async (req, res, next) => {
  try {
    const { payoutapplicationid, payoutapplicationapprovedby, luu } = req.body;

    if (!payoutapplicationid || !payoutapplicationapprovedby || !luu) {
      return res.status(400).json({
        message: 'payoutapplicationid, payoutapplicationapprovedby and luu are required.'
      });
    }

    const result = await updatePayoutStatus({
      req,
      payoutapplicationid,
      luu,
      finalStatus: 'Approved',
      markPaid: false,
      inputs: [
        {
          name: 'payoutapplicationapprovedby',
          type: sql.VarChar(sql.MAX),
          value: payoutapplicationapprovedby
        }
      ],
      setClause: `
        payoutapplicationapproved = '1',
        payoutapplicationapprovedby = @payoutapplicationapprovedby,
        payoutapplicationapprovedat = ${IST_NOW_SQL}
      `
    });

    if (result.invalidTransition) {
      return res.status(409).json({ message: result.message });
    }
    if (result.forbidden) {
      return res.status(403).json({ message: 'You can only change your own payout applications.' });
    }
    if (result.notFound) {
      return res.status(404).json({ message: 'Payout application not found.' });
    }

    res.json({
      message: 'Payout application approved successfully.',
      updatedOrders: result.updatedOrders,
      matchedColumns: result.matchedColumns
    });
  } catch (err) {
    console.error('Error approving payout application:', err);
    next(err);
  }
});


// ==============================
// MARK payout application as paid
// ==============================
router.put('/paid', async (req, res, next) => {
  try {
    const { payoutapplicationid, payoutapplicationamountpaidby, luu } = req.body;

    if (!payoutapplicationid || !payoutapplicationamountpaidby || !luu) {
      return res.status(400).json({
        message: 'payoutapplicationid, payoutapplicationamountpaidby and luu are required.'
      });
    }

    const result = await updatePayoutStatus({
      req,
      payoutapplicationid,
      luu,
      finalStatus: 'Paid',
      markPaid: true,
      inputs: [
        {
          name: 'payoutapplicationamountpaidby',
          type: sql.VarChar(sql.MAX),
          value: payoutapplicationamountpaidby
        }
      ],
      setClause: `
        payoutapplicationamountpaid = '1',
        payoutapplicationamountpaidby = @payoutapplicationamountpaidby,
        payoutapplicationamountpaidat = ${IST_NOW_SQL}
      `
    });

    if (result.invalidTransition) {
      return res.status(409).json({ message: result.message });
    }
    if (result.forbidden) {
      return res.status(403).json({ message: 'You can only change your own payout applications.' });
    }
    if (result.notFound) {
      return res.status(404).json({ message: 'Payout application not found.' });
    }

    res.json({
      message: 'Payout application marked as paid successfully.',
      updatedOrders: result.updatedOrders,
      matchedColumns: result.matchedColumns
    });
  } catch (err) {
    console.error('Error marking payout application as paid:', err);
    next(err);
  }
});


// ==============================
// VERIFY payout payment
// ==============================
router.put('/verify', async (req, res, next) => {
  try {
    const { payoutapplicationid, payoutapplicationpaymentverifiedby, luu } = req.body;

    if (!payoutapplicationid || !payoutapplicationpaymentverifiedby || !luu) {
      return res.status(400).json({
        message: 'payoutapplicationid, payoutapplicationpaymentverifiedby and luu are required.'
      });
    }

    const result = await updatePayoutStatus({
      req,
      payoutapplicationid,
      luu,
      finalStatus: 'Verified',
      markPaid: true,
      inputs: [
        {
          name: 'payoutapplicationpaymentverifiedby',
          type: sql.VarChar(sql.MAX),
          value: payoutapplicationpaymentverifiedby
        }
      ],
      setClause: `
        payoutapplicationpaymentverified = '1',
        payoutapplicationpaymentverifiedby = @payoutapplicationpaymentverifiedby,
        payoutapplicationpaymentverifiedat = ${IST_NOW_SQL}
      `
    });

    if (result.invalidTransition) {
      return res.status(409).json({ message: result.message });
    }
    if (result.forbidden) {
      return res.status(403).json({ message: 'You can only change your own payout applications.' });
    }
    if (result.notFound) {
      return res.status(404).json({ message: 'Payout application not found.' });
    }

    res.json({
      message: 'Payout payment verified successfully.',
      updatedOrders: result.updatedOrders,
      matchedColumns: result.matchedColumns
    });
  } catch (err) {
    console.error('Error verifying payout payment:', err);
    next(err);
  }
});


// ==============================
// CANCEL payout application
// ==============================
router.put('/cancel', async (req, res, next) => {
  try {
    const { payoutapplicationid, payoutapplicationcancelledby, luu } = req.body;

    if (!payoutapplicationid || !payoutapplicationcancelledby || !luu) {
      return res.status(400).json({
        message: 'payoutapplicationid, payoutapplicationcancelledby and luu are required.'
      });
    }

    const result = await updatePayoutStatus({
      req,
      payoutapplicationid,
      luu,
      finalStatus: 'Cancelled',
      markPaid: false,
      inputs: [
        {
          name: 'payoutapplicationcancelledby',
          type: sql.VarChar(sql.MAX),
          value: payoutapplicationcancelledby
        }
      ],
      setClause: `
        payoutapplicationcancelled = '1',
        payoutapplicationcancelledby = @payoutapplicationcancelledby,
        payoutapplicationcancelledat = ${IST_NOW_SQL}
      `
    });

    if (result.invalidTransition) {
      return res.status(409).json({ message: result.message });
    }
    if (result.forbidden) {
      return res.status(403).json({ message: 'You can only change your own payout applications.' });
    }
    if (result.notFound) {
      return res.status(404).json({ message: 'Payout application not found.' });
    }

    res.json({
      message: 'Payout application cancelled successfully.',
      updatedOrders: result.updatedOrders,
      matchedColumns: result.matchedColumns
    });
  } catch (err) {
    console.error('Error cancelling payout application:', err);
    next(err);
  }
});


// ==============================
// REJECT payout application
// ==============================
router.put('/reject', async (req, res, next) => {
  try {
    const {
      payoutapplicationid,
      payoutapplicationrejectedby,
      payoutapplicationrejectedreason,
      luu
    } = req.body;

    if (!payoutapplicationid || !payoutapplicationrejectedby || !luu) {
      return res.status(400).json({
        message: 'payoutapplicationid, payoutapplicationrejectedby and luu are required.'
      });
    }

    const result = await updatePayoutStatus({
      req,
      payoutapplicationid,
      luu,
      finalStatus: 'Rejected',
      markPaid: false,
      inputs: [
        {
          name: 'payoutapplicationrejectedby',
          type: sql.VarChar(sql.MAX),
          value: payoutapplicationrejectedby
        },
        {
          name: 'payoutapplicationrejectedreason',
          type: sql.VarChar(sql.MAX),
          value: payoutapplicationrejectedreason || null
        }
      ],
      setClause: `
        payoutapplicationrejected = '1',
        payoutapplicationrejectedby = @payoutapplicationrejectedby,
        payoutapplicationrejectedat = ${IST_NOW_SQL},
        payoutapplicationrejectedreason = @payoutapplicationrejectedreason
      `
    });

    if (result.invalidTransition) {
      return res.status(409).json({ message: result.message });
    }
    if (result.forbidden) {
      return res.status(403).json({ message: 'You can only change your own payout applications.' });
    }
    if (result.notFound) {
      return res.status(404).json({ message: 'Payout application not found.' });
    }

    res.json({
      message: 'Payout application rejected successfully.',
      updatedOrders: result.updatedOrders,
      matchedColumns: result.matchedColumns
    });
  } catch (err) {
    console.error('Error rejecting payout application:', err);
    next(err);
  }
});


// ==============================
// GENERAL UPDATE payout application
// ==============================
router.put('/', async (req, res, next) => {
  const transaction = new sql.Transaction(pool);

  try {
    const payoutapplicationid = req.body.payoutapplicationid;

    if (!payoutapplicationid) {
      return res.status(400).json({
        message: 'payoutapplicationid is required.'
      });
    }

    const allowedFields = [
      'payouttype',
      'payoutgpaynumber',
      'payoutbankname',
      'payoutaccountnumber',
      'payoutifsc',
      'payoutapplicationapplied',
      'payoutapplicationappliedby',
      'payoutapplicationapproved',
      'payoutapplicationapprovedby',
      'payoutapplicationamountpaid',
      'payoutapplicationamountpaidby',
      'payoutapplicationpaymentverified',
      'payoutapplicationpaymentverifiedby',
      'payoutapplicationcancelled',
      'payoutapplicationcancelledby',
      'payoutapplicationrejected',
      'payoutapplicationrejectedby',
      'payoutapplicationrejectedreason',
      'luu'
    ];

    await poolConnect;
    await transaction.begin();

    const request = new sql.Request(transaction);
    request.input('payoutapplicationid', sql.VarChar(sql.MAX), payoutapplicationid);

    const updates = [];

    if (req.body.payoutapplicationstatus !== undefined) {
      await transaction.rollback();
      return res.status(400).json({
        message: 'Use the dedicated payout status endpoint to change payoutapplicationstatus.'
      });
    }

    allowedFields.forEach((field) => {
      if (req.body[field] !== undefined) {
        updates.push(`${field} = @${field}`);
        request.input(field, sql.VarChar(sql.MAX), req.body[field]);
      }
    });

    if (updates.length === 0) {
      await transaction.rollback();
      return res.status(400).json({
        message: 'No valid fields provided to update.'
      });
    }

    const setClause = `${updates.join(', ')}, lum = ${IST_NOW_SQL}`;

    const result = await request.query(`
      UPDATE tbl_partner_payout_applications
      SET ${setClause}
      WHERE payoutapplicationid = @payoutapplicationid;

      SELECT @@ROWCOUNT AS affected;
    `);

    if ((result.recordset[0]?.affected || 0) === 0) {
      await transaction.rollback();
      return res.status(404).json({
        message: 'Payout application not found.'
      });
    }

    const payoutRow = await getPayoutApplicationById(transaction, payoutapplicationid);

    const currentStatus = payoutRow?.payoutapplicationstatus || null;
    const currentOrderIds = payoutRow?.payoutapplicationorderids || null;
    const markPaid = currentStatus === 'Paid' || currentStatus === 'Verified';

    const syncResult = await syncProductOrdersByPayout({
      transaction,
      payoutapplicationid,
      payoutapplicationstatus: currentStatus,
      payoutapplicationorderids: currentOrderIds,
      markPaid,
      clearPayoutId: false,
      luu: req.body.luu || null
    });

    const kitchenSyncResult = await syncKitchenOrdersByPayout({
      transaction,
      payoutapplicationid,
      payoutapplicationstatus: currentStatus,
      payoutapplicationorderids: currentOrderIds,
      markPaid,
      clearPayoutId: false,
      luu: req.body.luu || null
    });

    await transaction.commit();

    res.json({
      message: 'Payout application updated successfully.',
      updatedOrders: syncResult.updatedOrders,
      updatedKitchenOrders: kitchenSyncResult.updatedOrders,
      matchedColumns: syncResult.matchedColumns
    });
  } catch (err) {
    try {
      await transaction.rollback();
    } catch (_) {}
    console.error('Error updating payout application:', err);
    next(err);
  }
});


// ==============================
// DELETE payout application permanently
// ==============================
router.delete('/permanent', async (req, res, next) => {
  try {
    const { payoutapplicationid } = req.body;

    if (!payoutapplicationid) {
      return res.status(400).json({
        message: 'payoutapplicationid is required.'
      });
    }

    await poolConnect;

    const result = await pool.request()
      .input('payoutapplicationid', sql.VarChar(sql.MAX), payoutapplicationid)
      .query(`
        DELETE FROM tbl_partner_payout_applications
        WHERE payoutapplicationid = @payoutapplicationid;

        SELECT @@ROWCOUNT AS affected;
      `);

    if (result.recordset[0].affected === 0) {
      return res.status(404).json({
        message: 'Payout application not found.'
      });
    }

    res.json({ message: 'Payout application deleted permanently.' });
  } catch (err) {
    console.error('Error deleting payout application:', err);
    next(err);
  }
});


// ==============================
// GET payout application by ID
// ==============================
router.get('/:id', async (req, res, next) => {
  try {
    await poolConnect;

    const request = pool.request().input('id', sql.VarChar(sql.MAX), req.params.id);
    const ownershipClause = isAdmin(req) ? '' : ' AND partnerid = @requestPartnerId';
    if (!isAdmin(req)) {
      const partnerid = authenticatedPartnerId(req);
      if (!partnerid) return res.status(403).json({ message: 'Partner authorization required.' });
      request.input('requestPartnerId', sql.VarChar(sql.MAX), partnerid);
    }

    const result = await request
      .query(`
        SELECT *
        FROM tbl_partner_payout_applications
        WHERE payoutapplicationid = @id${ownershipClause}
      `);

    if (!result.recordset.length && !isAdmin(req)) {
      return res.status(404).json({ message: 'Payout application not found.' });
    }
    res.json({ Response: result.recordset });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
