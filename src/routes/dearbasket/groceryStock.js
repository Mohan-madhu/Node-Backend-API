const { sql, pool } = require('../../config/db_dearbasket');
const { cartLines } = require('./groceryCheckout');
const IST_NOW_SQL = "DATEADD(MINUTE, 330, GETUTCDATE())";

async function releaseHold(transaction, orderId) {
  await new sql.Request(transaction)
    .input("orderid", sql.VarChar(sql.MAX), String(orderId))
    .query("DELETE FROM dbo.tbl_grocery_holds WHERE productorderid = @orderid");
}

/**
 * Deducts variant stock for a grocery order exactly once.
 *
 * Must run inside an open transaction. The order row is locked (UPDLOCK) and
 * stockdeducted is checked so /verify and /webhook cannot double-deduct.
 *
 * Returns:
 *   { deducted: true }                       -> stock deducted (or already was)
 *   { deducted: false, insufficient: [...] } -> payment kept, order flagged for refund
 */
async function deductOrderStock(transaction, orderId, mode = "capture") {
  const orderResult = await new sql.Request(transaction)
    .input("orderid", sql.VarChar(sql.MAX), String(orderId))
    .query(`
      SELECT stockdeducted, ordercancelled, orderstatus, paymentstatus, paymentmode, razorpay_order_id, orderdata, itemtotal, productorderid
      FROM dbo.tbl_product_orders WITH (UPDLOCK, ROWLOCK)
      WHERE productorderid = @orderid;
    `);

  const order = orderResult.recordset?.[0];
  if (!order) {
    return { deducted: false, insufficient: [], notFound: true };
  }

  if (Number(order.stockdeducted) === 1) {
    return { deducted: true, alreadyDeducted: true, insufficient: [] };
  }

  // Never touch stock for a cancelled order or one already awaiting a refund.
  // This covers late/duplicate webhook events arriving after cancellation or
  // after the insufficient-stock path flagged the order.
  if (Number(order.ordercancelled) === 1) {
    return { deducted: false, insufficient: [], cancelled: true };
  }

  if (String(order.orderstatus || "").trim() === "Stock Issue - Refund Pending") {
    return { deducted: false, insufficient: [], flaggedForRefund: true };
  }

  const expected = mode === "capture" ? null : cartLines(order.orderdata);
  if (mode !== "capture") {
    if (!/^(pending|order placed.*)$/i.test(order.orderstatus) ||
        /^paid$/i.test(order.paymentstatus) ||
        (mode === "reserve" && !/^(online|razorpay)$/i.test(order.paymentmode))) {
      return { deducted: false };
    }
    const details = await new sql.Request(transaction)
      .input("orderid", sql.VarChar(sql.MAX), String(orderId))
      .query("SELECT variantid, price, orderquantity FROM dbo.tbl_product_order_details WHERE productorderid = @orderid");
    const saved = cartLines(details.recordset);
    if (!expected || !saved || expected.size !== saved.size ||
        [...expected].some(([id, line]) => saved.get(id)?.count !== line.count || saved.get(id)?.price !== line.price)) {
      return { deducted: false };
    }
  }

  const linesResult = await new sql.Request(transaction)
    .input("orderid", sql.VarChar(sql.MAX), String(orderId))
    .query(`
      SELECT variantid, SUM(CAST(orderquantity AS INT)) AS quantity
      FROM dbo.tbl_product_order_details
      WHERE productorderid = @orderid
        AND variantid IS NOT NULL
      GROUP BY variantid
      HAVING SUM(CAST(orderquantity AS INT)) > 0
      ORDER BY variantid;
    `);

  const lines = linesResult.recordset || [];

  // Check every variant first while holding UPDLOCK on each row. Lines are
  // ordered by variantid so concurrent orders lock rows in the same order.
  const insufficient = lines.length ? [] : [{ reason: "Missing order items" }];
  for (const line of lines) {
    const stockResult = await new sql.Request(transaction)
      .input("variantid", sql.VarChar(sql.MAX), String(line.variantid))
      .query(`
        SELECT stockquantity, isactive, sellingprice, maxorderquantity
        FROM dbo.tbl_productvariants WITH (UPDLOCK, ROWLOCK)
        WHERE variantid = @variantid;
      `);

    const variant = stockResult.recordset?.[0];
    // All writers lock the variant first. A checkout never competes with its own hold.
    const reserved = await new sql.Request(transaction)
      .input("variantid", sql.UniqueIdentifier, line.variantid)
      .input("orderid", sql.VarChar(sql.MAX), String(orderId))
      .query(`
        DELETE FROM dbo.tbl_grocery_holds WHERE variantid = @variantid AND expiresutc <= SYSUTCDATETIME();
        SELECT SUM(quantity) AS held FROM dbo.tbl_grocery_holds
        WHERE variantid = @variantid AND productorderid <> @orderid AND expiresutc > SYSUTCDATETIME();
      `);
    const available = Number(variant?.stockquantity ?? 0) - Number(reserved.recordset[0]?.held || 0);
    if (mode !== "capture") {
      const item = expected.get(String(line.variantid).toLowerCase());
      if (!item || Math.round(Number(variant?.sellingprice) * 100) !== item.price ||
          (variant?.maxorderquantity > 0 && item.count > variant.maxorderquantity)) return { deducted: false };
    }
    const requested = Number(line.quantity || 0);

    if (!variant || Number(variant.isactive) !== 1 || !Number.isFinite(available) || available < requested) {
      insufficient.push({
        variantid: String(line.variantid),
        requested,
        available: variant ? available : 0,
      });
    }
  }

  if (mode !== "capture" && insufficient.length) return { deducted: false, insufficient };
  await releaseHold(transaction, orderId);
  if (mode === "reserve") {
    await new sql.Request(transaction)
      .input("orderid", sql.VarChar(sql.MAX), String(orderId))
      .query(`
        INSERT INTO dbo.tbl_grocery_holds(productorderid, variantid, quantity, expiresutc)
        SELECT @orderid, variantid, SUM(CAST(orderquantity AS INT)), DATEADD(MINUTE, 15, SYSUTCDATETIME())
        FROM dbo.tbl_product_order_details WHERE productorderid = @orderid GROUP BY variantid;
      `);
    return { reserved: true, gatewayId: order.razorpay_order_id };
  }

  if (insufficient.length > 0) {
    // The payment transaction queues the refund without touching inventory.
    await new sql.Request(transaction)
      .input("orderid", sql.VarChar(sql.MAX), String(orderId))
      .query(`
        UPDATE dbo.tbl_product_orders
        SET orderstatus = 'Stock Issue - Refund Pending',
            luu = 'SYSTEM',
            lum = ${IST_NOW_SQL}
        WHERE productorderid = @orderid;
      `);
    return { deducted: false, insufficient };
  }

  for (const line of lines) {
    await new sql.Request(transaction)
      .input("variantid", sql.VarChar(sql.MAX), String(line.variantid))
      .input("quantity", sql.Int, Number(line.quantity || 0))
      .query(`
        UPDATE dbo.tbl_productvariants
        SET stockquantity = ISNULL(stockquantity, 0) - @quantity,
            luu = 'SYSTEM',
            lcm = ${IST_NOW_SQL}
        WHERE variantid = @variantid;
      `);
  }

  await new sql.Request(transaction)
    .input("orderid", sql.VarChar(sql.MAX), String(orderId))
    .query(`
      UPDATE dbo.tbl_product_orders
      SET stockdeducted = 1, lum = ${IST_NOW_SQL}
      WHERE productorderid = @orderid;
    `);

  return { deducted: true, insufficient: [] };
}

// Never return a payment handle until its inventory has been reserved.
// Concurrent retries must all use the same persisted gateway order.
async function reserveCheckout(orderId, gatewayId) {
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const result = await deductOrderStock(tx, orderId, 'reserve');
    if (!result.reserved) {
      await tx.rollback();
      return null;
    }
    if (!result.gatewayId) {
      await new sql.Request(tx)
        .input('id', sql.VarChar(sql.MAX), orderId)
        .input('gateway', sql.VarChar(100), gatewayId)
        .query("UPDATE dbo.tbl_product_orders SET razorpay_order_id=@gateway, paymentmode='Razorpay', paymentstatus='Pending' WHERE productorderid=@id");
    }
    await tx.commit();
    return result.gatewayId || gatewayId;
  } catch (err) {
    try { await tx.rollback(); } catch {}
    throw err;
  }
}

module.exports = { deductOrderStock, reserveCheckout, releaseHold };
