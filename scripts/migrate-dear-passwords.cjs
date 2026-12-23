// Run only during a coordinated maintenance window, with legacy writers stopped.
const {hashPassword, verifyPassword} = require('../src/routes/dearbasket/auth/password');
const tables = [['tbl_login','transid'], ['tbl_partner_applications','applicationid']];

async function migrate(sql, pool, database, apply) {
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const request = () => new sql.Request(tx);
    const info = await request().query(`
      SELECT DB_NAME() AS dbname, OBJECT_NAME(p.object_id) AS procname,
        TYPE_NAME(p.system_type_id) AS kind, p.max_length AS width
      FROM sys.parameters p WHERE p.name='@password'
        AND OBJECT_SCHEMA_NAME(p.object_id)='dbo'
        AND OBJECT_NAME(p.object_id) IN ('sp_login','sp_insertuser','sp_insertuser_new','sp_update_partner_details')`);
    if (info.recordset.length !== 4 || info.recordset.some(row =>
        row.dbname !== database || !['nvarchar','varchar'].includes(row.kind) ||
        (row.width !== -1 && row.width < (row.kind === 'nvarchar' ? 214 : 107)))) {
      throw Error('Check database and password procedure parameter widths before migration.');
    }
    const counts = {};
    for (const [table,id] of tables) {
      const meta = (await request().query(`
        SELECT TYPE_NAME(system_type_id) AS kind, max_length AS width, is_nullable AS nullable
        FROM sys.columns WHERE object_id=OBJECT_ID('dbo.${table}') AND name='password'`)).recordset[0];
      if (!meta || !['varchar','nvarchar'].includes(meta.kind)) throw Error('Review password column type.');
      if (!apply) {
        const count = await request().query(`SELECT COUNT(*) AS total FROM dbo.${table} WHERE [password] IS NOT NULL`);
        counts[table] = count.recordset[0].total;
        continue;
      }
      const rows = (await request().query(`SELECT ${id} AS rowid, [password] AS secret
        FROM dbo.${table} WITH (TABLOCKX,HOLDLOCK) WHERE [password] IS NOT NULL`)).recordset;
      counts[table] = rows.length;
      const constraint = 'CK_' + table + '_scrypt_v1';
      const done = (await request().query(`SELECT 1 AS ok FROM sys.check_constraints
        WHERE parent_object_id=OBJECT_ID('dbo.${table}') AND name='${constraint}' AND is_disabled=0 AND is_not_trusted=0`)).recordset.length;
      if (done) continue;
      if (meta.width !== -1 && meta.width < (meta.kind === 'nvarchar' ? 214 : 107)) {
        await request().query(`ALTER TABLE dbo.${table} ALTER COLUMN [password] ${meta.kind}(200) ${meta.nullable ? 'NULL':'NOT NULL'}`);
      }
      for (const row of rows) {
        if (!row.secret || row.secret.startsWith('scrypt-v1$')) throw Error('Review empty or mixed-format credentials.');
        const digest = await hashPassword(row.secret);
        if (!await verifyPassword(row.secret, digest)) throw Error('Password round-trip failed.');
        const result = await request().input('id',row.rowid).input('digest',sql.NVarChar(200),digest)
          .query(`UPDATE dbo.${table} SET [password]=@digest WHERE ${id}=@id;
            SELECT @@ROWCOUNT AS changed;`);
        if (result.recordset[0].changed !== 1) throw Error('Unexpected row count.');
      }
      await request().query(`ALTER TABLE dbo.${table} WITH CHECK ADD CONSTRAINT ${constraint}
        CHECK ([password] IS NULL OR (LEN([password])=107 AND LEFT([password],10)='scrypt-v1$'
          AND SUBSTRING([password],43,1)='$'))`);
    }
    if (apply) await tx.commit();
    else await tx.rollback();
    return counts;
  } catch (err) {
    await tx.rollback().catch(() => {});
    throw err;
  }
}

module.exports = {migrate};
if (require.main === module) {
  require('dotenv').config();
  const [database, mode] = process.argv.slice(2);
  if (!database || database !== process.env.DB_DEAR_NAME || !['--check','--apply'].includes(mode)) {
    throw Error('Specify the configured database name followed by --check or --apply.');
  }
  const {pool, poolConnect, sql} = require('../src/config/db_dearbasket');
  poolConnect.then(() => migrate(sql,pool,database,mode === '--apply'))
    .then(counts => console.log(mode,counts))
    .catch(() => {console.error('Migration failed. Check database, procedure widths and source credentials.'); process.exitCode=1;})
    .finally(() => pool.close());
}
