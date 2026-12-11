// routes/ClientProductsPrice.js
const express = require('express');
const router  = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_uutru');

// GET all rows
router.get('/', async (req, res, next) => {
  try {
    await poolConnect;
    const result = await pool.request()
      .query('SELECT * FROM tbl_clientproductsprice;');
   res.json({Response:result.recordset});
  } catch (err) {
    next(err);
  }
});

// GET by clientId (multiple rows)
router.get('/:clientId', async (req, res, next) => {
  try {
    await poolConnect;
    const result = await pool.request()
      .input('clientId', sql.VarChar, req.params.clientId)
      .query('SELECT * FROM tbl_clientproductsprice WHERE clientid = @clientId;');
   res.json({Response:result.recordset});
  } catch (err) {
    next(err);
  }
});

// POST – bulk insert
// Expects body.productPrices = { "<transid1>": { product fields… }, "<transid2>": { … } }
router.post('/', async (req, res, next) => {
  try {
    const { productPrices } = req.body;
    if (!productPrices || typeof productPrices !== 'object') {
      return res.status(400).json({ message: "Request must contain a 'productPrices' object." });
    }

    let inserted = 0;
    for (const [transid, p] of Object.entries(productPrices)) {
      const fields = [];
      const params = [];
      const request = pool.request();

      // (Optionally include transid here if your schema allows)
      // fields.push('transid');
      // params.push('@transid');
      // request.input('transid', sql.VarChar, transid);

      ['clientid','productid','productname','image','description','rate','rcu']
        .forEach(f => {
          if (p[f] != null) {
            fields.push(f);
            params.push(`@${f}`);
            request.input(f, sql.NVarChar, p[f]);
          }
        });

      if (fields.length === 0) {
        // skip if nothing to insert
        continue;
      }

      const colStr = fields.join(', ');
      const valStr = params.join(', ');

      await poolConnect;
      await request.query(`
        INSERT INTO tbl_clientproductsprice (${colStr})
        VALUES (${valStr});
      `);
      inserted++;
    }

    res.json({ message: `Configured ${inserted} product prices.` });
  } catch (err) {
    next(err);
  }
});

// PUT – bulk upsert
router.put('/', async (req, res, next) => {
  try {
    const { productPrices } = req.body;
    if (!productPrices || typeof productPrices !== 'object') {
      return res.status(400).json({ message: "Request must contain a 'productPrices' object." });
    }

    let updated = 0, inserted = 0;

    for (const [transid, p] of Object.entries(productPrices)) {
      // 1) check existence
      await poolConnect;
      const chk = await pool.request()
        .input('transid', sql.VarChar, transid)
        .query('SELECT COUNT(*) AS cnt FROM tbl_clientproductsprice WHERE transid = @transid;');
      const exists = chk.recordset[0].cnt > 0;

      if (exists) {
        // UPDATE path
        const updates = [];
        const request = pool.request();
        request.input('transid', sql.VarChar, transid);

        ['clientid','productid','productname','image','description','rate','luu']
          .forEach(f => {
            if (p[f] != null) {
              updates.push(`${f} = @${f}`);
              request.input(f, sql.NVarChar, p[f]);
            }
          });

        // bump last‐modified
        updates.push('lum = DATEADD(MINUTE, 330, GETUTCDATE())');

        if (updates.length > 1) {
          const setClause = updates.join(', ');
          await request.query(`
            UPDATE tbl_clientproductsprice
            SET ${setClause}
            WHERE transid = @transid;
          `);
          updated++;
        }
      } else {
        // INSERT path (include transid)
        const fields = ['transid'];
        const params = ['@transid'];
        const request = pool.request();
        request.input('transid', sql.VarChar, transid);

        ['clientid','productid','productname','image','description','rate','rcu']
          .forEach(f => {
            if (p[f] != null) {
              fields.push(f);
              params.push(`@${f}`);
              request.input(f, sql.NVarChar, p[f]);
            }
          });

        const colStr = fields.join(', ');
        const valStr = params.join(', ');

        await poolConnect;
        await request.query(`
          INSERT INTO tbl_clientproductsprice (${colStr})
          VALUES (${valStr});
        `);
        inserted++;
      }
    }

    res.json({ message: `Updated ${updated} – Inserted ${inserted}` });
  } catch (err) {
    next(err);
  }
});

// DELETE by transid in body
router.delete('/', async (req, res, next) => {
  try {
    const { transid } = req.body;
    if (!transid) {
      return res.status(400).json({ message: 'transid is required' });
    }
    await poolConnect;
    const result = await pool.request()
      .input('transid', sql.VarChar, transid)
      .query(`
        DELETE FROM tbl_clientproductsprice
        WHERE transid = @transid;
        SELECT @@ROWCOUNT AS affected;
      `);

    if (result.recordset[0].affected === 0) {
      return res.status(404).json({ message: 'Not found' });
    }
    res.json({ message: 'Deleted successfully' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
