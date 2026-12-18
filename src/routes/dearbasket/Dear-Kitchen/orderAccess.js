const role = req => String(req.auth?.role || '').toUpperCase();
const delivery = req => ['PARTNER','DELIVERYPARTNER'].includes(role(req));
async function ownsKitchen(pool, sql, kitchen, user) {
  const result = await pool.request().input('accessKitchen', sql.VarChar, kitchen)
    .input('accessUser', sql.VarChar, user).query(
      'SELECT kitchenid FROM tbl_dk_kitchens WHERE kitchenid = @accessKitchen AND partneruserid = @accessUser');
  return result.recordset.length > 0;
}
async function canRead(pool, sql, req, row) {
  if (!row) return false;
  if (role(req) === 'ADMIN') return true;
  if (role(req) === 'USER') return String(row.userid) === req.auth.userId;
  if (role(req) === 'KITCHENPARTNER') return ownsKitchen(pool, sql, row.kitchenid, req.auth.userId);
  return delivery(req) && (String(row.mappedpartnerid) === req.auth.userId ||
    (!row.mappedpartnerid && row.orderstatus === 'Ready' && (/^(paid)$/i.test(row.paymentstatus || '') || /^(cod|cash on delivery)$/i.test(row.paymentmode || ''))));
}
module.exports = { role, delivery, ownsKitchen, canRead };
