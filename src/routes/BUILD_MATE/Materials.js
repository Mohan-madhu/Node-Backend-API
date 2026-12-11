// Materials controller
// routes/API/ConstructionDelivery/Materials.js
const express = require('express');
const router = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_buildmate');
// ^ change to your actual DB config for DB_Construction

/**
 * =========================
 * CRUD
 * =========================
 */

// GET all materials (optional pagination)
router.get('/', async (req, res, next) => {
  try {
    await poolConnect;

    const page = parseInt(req.query.page ?? '1', 10);
    const limit = parseInt(req.query.limit ?? '200', 10);
    const offset = (page - 1) * limit;

    const result = await pool.request()
      .input('offset', sql.Int, offset)
      .input('limit', sql.Int, limit)
      .query(`
        SELECT *
        FROM fn_materials()
        ORDER BY
          ISNULL(TRY_CONVERT(int, sort), 999999) ASC,
          rcm DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;
      `);

    res.json({ Response: result.recordset, page, limit });
  } catch (err) {
    next(err);
  }
});

// GET material by transid
router.get('/:id', async (req, res, next) => {
  try {
    await poolConnect;

    const result = await pool.request()
      .input('transid', sql.VarChar(sql.MAX), req.params.id)
      .query(`
        SELECT *
        FROM fn_materials()
        WHERE transid = @transid;
      `);

    res.json({ Response: result.recordset });
  } catch (err) {
    next(err);
  }
});

// CREATE material
router.post('/', async (req, res, next) => {
  try {
    const {
      materialname,
      materialdescription,
      materialtype,
      materialtypeid,
      quantitytype,
      quantitytypeid,
      minorderquantity,
      priceperquantity,
      isrecommended,
      menuid,
      enterpriseid,
      materialimage,
      imagesid,
      createdby,
    } = req.body;

    if (!materialname) return res.status(400).json({ message: 'materialname is required' });
    if (!createdby) return res.status(400).json({ message: 'createdby is required' });

    await poolConnect;

    // Generate transid like Guid.NewGuid()
    const result = await pool.request()
      .input('materialname', sql.VarChar(sql.MAX), materialname)
      .input('materialdescription', sql.VarChar(sql.MAX), materialdescription ?? null)
      .input('materialtype', sql.VarChar(sql.MAX), materialtype ?? null)
      .input('materialtypeid', sql.VarChar(sql.MAX), materialtypeid ?? null)
      .input('quantitytype', sql.VarChar(sql.MAX), quantitytype ?? null)
      .input('quantitytypeid', sql.VarChar(sql.MAX), quantitytypeid ?? null)
      .input('minorderquantity', sql.VarChar(sql.MAX), minorderquantity ?? null)
      .input('priceperquantity', sql.VarChar(sql.MAX), priceperquantity ?? null)
      .input('isrecommended', sql.VarChar(sql.MAX), isrecommended ?? null)
      .input('menuid', sql.VarChar(sql.MAX), menuid ?? null)
      .input('enterpriseid', sql.VarChar(sql.MAX), enterpriseid ?? null)
      .input('materialimage', sql.VarChar(sql.MAX), materialimage ?? null)
      .input('imagesid', sql.VarChar(sql.MAX), imagesid ?? null)
      .input('createdby', sql.VarChar(sql.MAX), createdby)
      .query(`
        INSERT INTO tbl_materials
          (transid, materialname, materialdescription, materialtype, materialtypeid, quantitytype, quantitytypeid,
           minorderquantity, priceperquantity, isrecommended, menuid, enterpriseid, materialimage, imagesid, createdby)
        OUTPUT INSERTED.*
        VALUES
          (CONVERT(varchar(36), NEWID()), @materialname, @materialdescription, @materialtype, @materialtypeid, @quantitytype, @quantitytypeid,
           @minorderquantity, @priceperquantity, @isrecommended, @menuid, @enterpriseid, @materialimage, @imagesid, @createdby);
      `);

    res.status(201).json({ Response: result.recordset[0] });
  } catch (err) {
    next(err);
  }
});

// UPDATE material (by transid in body)
router.put('/', async (req, res, next) => {
  try {
    const { transid } = req.body;
    if (!transid) return res.status(400).json({ message: 'transid required' });

    const allowed = [
      'materialname',
      'materialdescription',
      'materialtype',
      'materialtypeid',
      'quantitytype',
      'quantitytypeid',
      'minorderquantity',
      'priceperquantity',
      'isrecommended',
      'isbestseller',
      'isactive',
      'sort',
      'rating',
      'menuid',
      'enterpriseid',
      'materialimage',
      'imagesid',
      'lastupdatedby',
    ];

    const updates = [];
    const request = pool.request().input('transid', sql.VarChar(sql.MAX), transid);

    for (const f of allowed) {
      if (req.body[f] != null) {
        updates.push(`${f} = @${f}`);
        request.input(f, sql.VarChar(sql.MAX), req.body[f]);
      }
    }

    // always set lastupdatedat
    updates.push(`lastupdatedat = GETDATE()`);

    if (updates.length === 1) {
      return res.status(400).json({ message: 'No fields provided to update' });
    }

    await poolConnect;

    const result = await request.query(`
      UPDATE tbl_materials
      SET ${updates.join(', ')}
      WHERE transid = @transid;

      SELECT @@ROWCOUNT AS affected;
    `);

    if (result.recordset[0].affected === 0) {
      return res.status(404).json({ message: 'Not found' });
    }

    res.json({ message: 'Updated successfully' });
  } catch (err) {
    next(err);
  }
});

// DELETE material (hard delete by transid in body)
router.delete('/', async (req, res, next) => {
  try {
    const { transid } = req.body;
    if (!transid) return res.status(400).json({ message: 'transid required' });

    await poolConnect;

    const result = await pool.request()
      .input('transid', sql.VarChar(sql.MAX), transid)
      .query(`
        DELETE FROM tbl_materials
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
