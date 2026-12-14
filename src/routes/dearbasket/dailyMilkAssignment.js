const { pool, poolConnect, sql } = require("../../config/db_dearbasket");
const { normalizeRole } = require("./auth/jwt");

// Both the registration screen and payment creation must use the current mapping.
async function checkAssignment(auth, requestedId) {
  const userId = String(auth?.userId || "").trim();
  if (!userId || normalizeRole(auth?.role) !== "USER" || userId !== requestedId) {
    return { forbidden: true };
  }

  await poolConnect;
  const result = await pool.request()
    .input("userid", sql.VarChar, userId)
    .query(`
      SELECT TOP 1 p.transid
      FROM dbo.tbl_user AS u
      JOIN dbo.tbl_user AS p ON p.transid = u.mappedpartnerid
      WHERE u.transid = @userid AND u.status = 1
        AND UPPER(p.usertype) IN ('PARTNER', 'DELIVERYPARTNER')
        AND p.status = 1;
    `);
  return { assigned: result.recordset.length > 0 };
}

module.exports = checkAssignment;
