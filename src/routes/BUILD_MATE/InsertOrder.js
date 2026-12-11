// Insert Order controller
// routes/API/ConstructionDelivery/InsertOrder.js
const express = require('express');
const router = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_buildmate'); 
// ^ change to your actual DB config file

/**
 * =========================
 * Helpers
 * =========================
 */

function processCartData(cartData) {
  const cart = Array.isArray(cartData) ? cartData : [];

  // group by enterpriseid
  const byEnterprise = new Map();
  for (const item of cart) {
    const enterpriseid = String(item.enterpriseid ?? '');
    if (!enterpriseid) continue;

    if (!byEnterprise.has(enterpriseid)) byEnterprise.set(enterpriseid, []);
    byEnterprise.get(enterpriseid).push(item);
  }

  let totalamount = 0;
  let totalnoofitems = 0;
  let amountpaid = 0;
  const totalnoofenterprises = byEnterprise.size;

  const enterprises = [];

  for (const [enterpriseid, items] of byEnterprise.entries()) {
    let enterprise_totalamount = 0;
    let enterprise_totalnoofitems = 0;

    const materials = [];

    for (const item of items) {
      const priceperquantity = Number(item.priceperquantity ?? 0);
      const quantity = Number(item.quantity ?? 0);

      const totalmaterialcost = priceperquantity * quantity;

      enterprise_totalamount += totalmaterialcost;
      enterprise_totalnoofitems += quantity;

      materials.push({
        materialid: String(item.transid ?? ''), // ASP.NET uses item.transid as materialid
        quantity,
      });
    }

    totalamount += enterprise_totalamount;
    totalnoofitems += enterprise_totalnoofitems;
    amountpaid += enterprise_totalamount; // matches your ASP.NET assumption: full payment

    enterprises.push({
      enterpriseid,
      totalamount: enterprise_totalamount,
      amountpaid: enterprise_totalamount,
      totalnoofitems: enterprise_totalnoofitems,
      materials,
    });
  }

  return {
    totalamount,
    totalnoofitems,
    amountpaid,
    totalnoofenterprises,
    enterprises,
  };
}

/**
 * =========================
 * POST: Insert Order
 * =========================
 * Body:
 * {
 *   "cart": [...],
 *   "user": { "id": "..." }
 * }
 */
router.post('/', async (req, res, next) => {
  try {
    const data = req.body ?? {};
    const cart = data.cart;
    const user = data.user;

    const userid = user?.id ? String(user.id) : null;
    if (!userid) return res.status(400).json({ message: 'user.id is required' });

    if (!Array.isArray(cart) || cart.length === 0) {
      return res.status(400).json({ message: 'cart must be a non-empty array' });
    }

    const structured = processCartData(cart);

    await poolConnect;

    // Use a SQL transaction to match “all or nothing”
    const tx = new sql.Transaction(pool);
    await tx.begin();

    try {
      const orderid = (await new sql.Request(tx).query(`SELECT CONVERT(varchar(36), NEWID()) AS id;`))
        .recordset?.[0]?.id;

      // 1) Insert order summary
      const r1 = new sql.Request(tx)
        .input('transid', sql.VarChar(sql.MAX), orderid)
        .input('userid', sql.VarChar(sql.MAX), userid)
        .input('totalamount', sql.Decimal(18, 2), structured.totalamount)
        .input('amountpaid', sql.Decimal(18, 2), structured.amountpaid)
        .input('totalnoofitems', sql.Int, structured.totalnoofitems)
        .input('totalnoofenterprices', sql.Int, structured.totalnoofenterprises) // keeping SP param name from C#
        .output('msg', sql.VarChar(sql.MAX));

      const summaryResult = await r1.execute('sp_insert_order_summary');
      const summaryMsg = summaryResult.output?.msg ?? null;

      const enterpriseRows = [];

      // 2) Insert enterprise rows + 3) insert materials
      for (const ent of structured.enterprises) {
        const enterpriseorderid = (await new sql.Request(tx).query(`SELECT CONVERT(varchar(36), NEWID()) AS id;`))
          .recordset?.[0]?.id;

        // Insert enterprise
        await new sql.Request(tx)
          .input('orderid', sql.VarChar(sql.MAX), orderid)
          .input('enterpriseorderid', sql.VarChar(sql.MAX), enterpriseorderid)
          .input('enterpriseid', sql.VarChar(sql.MAX), ent.enterpriseid)
          .input('totalamount', sql.Decimal(18, 2), ent.totalamount)
          .input('amountpaid', sql.Decimal(18, 2), ent.amountpaid)
          .input('totalnoofitems', sql.Int, ent.totalnoofitems)
          .execute('sp_insert_enterprise');

        // Insert materials for this enterprise
        for (const m of ent.materials) {
          if (!m.materialid) continue;

          await new sql.Request(tx)
            .input('enterpriseorderid', sql.VarChar(sql.MAX), enterpriseorderid)
            .input('materialid', sql.VarChar(sql.MAX), m.materialid)
            .input('quantity', sql.Int, m.quantity)
            .execute('sp_insert_material');
        }

        enterpriseRows.push({
          enterpriseorderid,
          enterpriseid: ent.enterpriseid,
          totalamount: ent.totalamount,
          amountpaid: ent.amountpaid,
          totalnoofitems: ent.totalnoofitems,
          materials: ent.materials,
        });
      }

      await tx.commit();

      return res.status(201).json({
        Response: {
          orderid,
          userid,
          summary: {
            totalamount: structured.totalamount,
            amountpaid: structured.amountpaid,
            totalnoofitems: structured.totalnoofitems,
            totalnoofenterprises: structured.totalnoofenterprises,
            msg: summaryMsg,
          },
          enterprises: enterpriseRows,
        },
      });
    } catch (e) {
      await tx.rollback();
      throw e;
    }
  } catch (err) {
    next(err);
  }
});

module.exports = router;
