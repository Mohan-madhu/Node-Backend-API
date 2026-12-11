// Enterprise Menu Products controller
// routes/API/ConstructionDelivery/EnterpriseMenuProduct.js
const express = require('express');
const router = express.Router();
const { pool, poolConnect, sql } = require('../../config/db_buildmate'); 
// ^ change to your actual DB config file

/**
 * =========================
 * HELPERS
 * =========================
 */

async function getEnterprises(transid = '') {
  const request = pool.request();
  let query = `SELECT * FROM fn_enterprises()`;

  if (transid) {
    request.input('transid', sql.VarChar(sql.MAX), transid);
    query += ` WHERE transid = @transid`;
  }

  const result = await request.query(query);
  return result.recordset ?? [];
}

async function getMenusByEnterprise(enterpriseId) {
  const result = await pool.request()
    .input('enterpriseid', sql.VarChar(sql.MAX), enterpriseId)
    .query(`
      SELECT *
      FROM tbl_menu
      WHERE enterpriseid = @enterpriseid;
    `);

  return result.recordset ?? [];
}

async function getMaterialsByMenu(menuId) {
  const result = await pool.request()
    .input('menuid', sql.VarChar(sql.MAX), menuId)
    .query(`
      SELECT *
      FROM fn_materials()
      WHERE menuid = @menuid;
    `);

  return result.recordset ?? [];
}

async function getRecommendedMaterialsByEnterprise(enterpriseId) {
  const result = await pool.request()
    .input('enterpriseid', sql.VarChar(sql.MAX), enterpriseId)
    .query(`
      SELECT *
      FROM fn_recommended_materials(@enterpriseid);
    `);

  return result.recordset ?? [];
}

/**
 * =========================
 * ROUTES
 * =========================
 */

// GET all enterprises with menu + materials
router.get('/', async (req, res, next) => {
  try {
    await poolConnect;

    const enterprises = await getEnterprises('');

    const payload = [];
    for (const e of enterprises) {
      const enterpriseId = String(e.transid ?? '');

      // recommended materials (if any)
      const recommendedMaterials = await getRecommendedMaterialsByEnterprise(enterpriseId);

      // menus for enterprise
      const menus = await getMenusByEnterprise(enterpriseId);

      const menuList = [];

      // add synthetic "Recommended" menu first (only if non-empty)
      if (recommendedMaterials && recommendedMaterials.length > 0) {
        menuList.push({
          menuname: 'Recommended',
          materials: recommendedMaterials.map(m => ({
            transid: String(m.transid ?? ''),
            materialname: String(m.materialname ?? ''),
            materialdescription: String(m.materialdescription ?? ''),
            materialtype: String(m.materialtype ?? ''),
            quantitytypeid: String(m.quantitytypeid ?? ''),
            minorderquantity: String(m.minorderquantity ?? ''),
            priceperquantity: String(m.priceperquantity ?? ''),
            isrecommended: String(m.isrecommended ?? ''),
            isbestseller: String(m.isbestseller ?? ''),
            isactive: String(m.isactive ?? ''),
            sort: String(m.sort ?? ''),
            rating: String(m.rating ?? ''),
            menuid: String(m.menuid ?? ''),
            enterpriseid: String(m.enterpriseid ?? ''),
            enterprisename: String(m.enterprisename ?? ''),
            materialimage: String(m.materialimage ?? ''),
            imagesid: String(m.imagesid ?? ''),
            createdby: String(m.createdby ?? ''),
            createdat: String(m.createdat ?? ''),
            lastupdatedby: String(m.lastupdatedby ?? ''),
            lastupdatedat: String(m.lastupdatedat ?? ''),
          }))
        });
      }

      // each menu + its materials
      for (const menu of menus) {
        const menuId = String(menu.transid ?? '');
        const materials = await getMaterialsByMenu(menuId);

        menuList.push({
          transid: String(menu.transid ?? ''),
          menuname: String(menu.menuname ?? ''),
          enterpriseid: String(menu.enterpriseid ?? ''),
          createdby: String(menu.createdby ?? ''),
          createdat: String(menu.createdat ?? ''),
          lastupdatedby: String(menu.lastupdatedby ?? ''),
          lastupdatedat: String(menu.lastupdatedat ?? ''),
          materials: (materials ?? []).map(m => ({
            transid: String(m.transid ?? ''),
            materialname: String(m.materialname ?? ''),
            materialdescription: String(m.materialdescription ?? ''),
            materialtype: String(m.materialtype ?? ''),
            quantitytypeid: String(m.quantitytypeid ?? ''),
            minorderquantity: String(m.minorderquantity ?? ''),
            priceperquantity: String(m.priceperquantity ?? ''),
            isrecommended: String(m.isrecommended ?? ''),
            isbestseller: String(m.isbestseller ?? ''),
            isactive: String(m.isactive ?? ''),
            sort: String(m.sort ?? ''),
            rating: String(m.rating ?? ''),
            menuid: String(m.menuid ?? ''),
            enterpriseid: String(m.enterpriseid ?? ''),
            enterprisename: String(m.enterprisename ?? ''),
            materialimage: String(m.materialimage ?? ''),
            imagesid: String(m.imagesid ?? ''),
            createdby: String(m.createdby ?? ''),
            createdat: String(m.createdat ?? ''),
            lastupdatedby: String(m.lastupdatedby ?? ''),
            lastupdatedat: String(m.lastupdatedat ?? ''),
          }))
        });
      }

      payload.push({
        transid: String(e.transid ?? ''),
        businessname: String(e.businessname ?? ''),
        contactperson: String(e.contactperson ?? ''),
        email: String(e.email ?? ''),
        phone: String(e.phone ?? ''),
        businesstype: String(e.businesstype ?? ''),
        registration_number: String(e.registration_number ?? ''),
        taxid: String(e.taxid ?? ''),
        gstno: e.gstno == null ? null : String(e.gstno),
        address: String(e.address ?? ''),
        city: String(e.city ?? ''),
        state: String(e.state ?? ''),
        country: String(e.country ?? ''),
        postalcode: String(e.postalcode ?? ''),
        latitude: e.latitude == null ? null : Number(e.latitude),
        longitude: e.longtitude == null ? null : Number(e.longtitude),
        businesslogourl: String(e.businesslogourl ?? ''),
        websiteurl: String(e.websiteurl ?? ''),
        createdat: e.createdat == null ? null : String(e.createdat),
        createdby: String(e.createdby ?? ''),
        menu: menuList
      });
    }

    res.json({ Response: payload });
  } catch (err) {
    next(err);
  }
});

// GET single enterprise (by transid) with menu + materials
router.get('/:id', async (req, res, next) => {
  try {
    await poolConnect;

    const enterprises = await getEnterprises(req.params.id);

    const payload = [];
    for (const e of enterprises) {
      const enterpriseId = String(e.transid ?? '');

      const recommendedMaterials = await getRecommendedMaterialsByEnterprise(enterpriseId);
      const menus = await getMenusByEnterprise(enterpriseId);

      const menuList = [];

      if (recommendedMaterials && recommendedMaterials.length > 0) {
        menuList.push({
          menuname: 'Recommended',
          materials: recommendedMaterials.map(m => ({
            transid: String(m.transid ?? ''),
            materialname: String(m.materialname ?? ''),
            materialdescription: String(m.materialdescription ?? ''),
            materialtype: String(m.materialtype ?? ''),
            quantitytypeid: String(m.quantitytypeid ?? ''),
            minorderquantity: String(m.minorderquantity ?? ''),
            priceperquantity: String(m.priceperquantity ?? ''),
            isrecommended: String(m.isrecommended ?? ''),
            isbestseller: String(m.isbestseller ?? ''),
            isactive: String(m.isactive ?? ''),
            sort: String(m.sort ?? ''),
            rating: String(m.rating ?? ''),
            menuid: String(m.menuid ?? ''),
            enterpriseid: String(m.enterpriseid ?? ''),
            enterprisename: String(m.enterprisename ?? ''),
            materialimage: String(m.materialimage ?? ''),
            imagesid: String(m.imagesid ?? ''),
            createdby: String(m.createdby ?? ''),
            createdat: String(m.createdat ?? ''),
            lastupdatedby: String(m.lastupdatedby ?? ''),
            lastupdatedat: String(m.lastupdatedat ?? ''),
          }))
        });
      }

      for (const menu of menus) {
        const menuId = String(menu.transid ?? '');
        const materials = await getMaterialsByMenu(menuId);

        menuList.push({
          transid: String(menu.transid ?? ''),
          menuname: String(menu.menuname ?? ''),
          enterpriseid: String(menu.enterpriseid ?? ''),
          createdby: String(menu.createdby ?? ''),
          createdat: String(menu.createdat ?? ''),
          lastupdatedby: String(menu.lastupdatedby ?? ''),
          lastupdatedat: String(menu.lastupdatedat ?? ''),
          materials: (materials ?? []).map(m => ({
            transid: String(m.transid ?? ''),
            materialname: String(m.materialname ?? ''),
            materialdescription: String(m.materialdescription ?? ''),
            materialtype: String(m.materialtype ?? ''),
            quantitytypeid: String(m.quantitytypeid ?? ''),
            minorderquantity: String(m.minorderquantity ?? ''),
            priceperquantity: String(m.priceperquantity ?? ''),
            isrecommended: String(m.isrecommended ?? ''),
            isbestseller: String(m.isbestseller ?? ''),
            isactive: String(m.isactive ?? ''),
            sort: String(m.sort ?? ''),
            rating: String(m.rating ?? ''),
            menuid: String(m.menuid ?? ''),
            enterpriseid: String(m.enterpriseid ?? ''),
            enterprisename: String(m.enterprisename ?? ''),
            materialimage: String(m.materialimage ?? ''),
            imagesid: String(m.imagesid ?? ''),
            createdby: String(m.createdby ?? ''),
            createdat: String(m.createdat ?? ''),
            lastupdatedby: String(m.lastupdatedby ?? ''),
            lastupdatedat: String(m.lastupdatedat ?? ''),
          }))
        });
      }

      payload.push({
        transid: String(e.transid ?? ''),
        businessname: String(e.businessname ?? ''),
        contactperson: String(e.contactperson ?? ''),
        email: String(e.email ?? ''),
        phone: String(e.phone ?? ''),
        businesstype: String(e.businesstype ?? ''),
        registration_number: String(e.registration_number ?? ''),
        taxid: String(e.taxid ?? ''),
        gstno: e.gstno == null ? null : String(e.gstno),
        address: String(e.address ?? ''),
        city: String(e.city ?? ''),
        state: String(e.state ?? ''),
        country: String(e.country ?? ''),
        postalcode: String(e.postalcode ?? ''),
        latitude: e.latitude == null ? null : Number(e.latitude),
        longitude: e.longtitude == null ? null : Number(e.longtitude),
        businesslogourl: String(e.businesslogourl ?? ''),
        websiteurl: String(e.websiteurl ?? ''),
        createdat: e.createdat == null ? null : String(e.createdat),
        createdby: String(e.createdby ?? ''),
        menu: menuList
      });
    }

    res.json({ Response: payload });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
