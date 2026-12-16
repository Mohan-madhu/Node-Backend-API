const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { buildOrderPartners } = require('../src/routes/dearbasket/orderAnalyticsGroups');
test('mixed-case partners share one subtotal calculated from the displayed orders', () => {
  const rows = [
    { productorderid:'1', mappedpartnerid:'Admin', userid:'u', ordergrandtotal:182 },
    { productorderid:'2', mappedpartnerid:'admin', userid:'U', ordergrandtotal:4332.25 }
  ];
  const groups = buildOrderPartners(rows, [
    { mappedpartnerid:'Admin', totalamount:4514.25 }, { mappedpartnerid:'admin', totalamount:4514.25 }
  ]);
  assert.equal(groups.length,1);
  assert.equal(groups[0].totalorders,2);
  assert.equal(groups[0].totalusers,1);
  assert.equal(groups[0].totalamount,4514.25);
  assert.equal(groups[0].users[0].usergrandtotal,4514.25);
});
test('unassigned users retain real counts and subtotals despite zero SQL aggregates', () => {
  const groups = buildOrderPartners([
    { mappedpartnerid:null, userid:'one', ordergrandtotal:99.99, userordercount:0, usergrandtotal:0 },
    { mappedpartnerid:'', userid:'one', ordergrandtotal:0.01, userordercount:0, usergrandtotal:0 },
    { mappedpartnerid:null, userid:'two', ordergrandtotal:89 }
  ]);
  assert.equal(groups.length,1);
  assert.equal(groups[0].totalamount,189);
  assert.equal(groups[0].totalorders,3);
  assert.equal(groups[0].totalusers,2);
  assert.deepEqual(groups[0].users[0].usersummary,{ totalorders:2, totalamount:100 });
  assert.deepEqual(buildOrderPartners([],[{mappedpartnerid:'stale',totalamount:999}]),[]);
});

process.env.JWT_SECRET = randomUUID();
let writes = 0;
require.cache[require.resolve('../src/config/db_dearbasket')] = { loaded:true, exports: {
  poolConnect:Promise.resolve(), sql:{ VarChar:()=>{},NVarChar:()=>{},Int:'int' },
  pool:{request:()=>({ args:{}, input(key,...values){this.args[key]=values.at(-1);return this},
    async query(sql){
      writes++;
      assert.equal(this.args.usertype,'KITCHENPARTNER');
      assert.match(sql,/UPDATE dbo.tbl_user/);
      assert.match(sql,/UPDATE dbo.tbl_login/);
      return {recordset:[{transid:this.args.transid,usertype:this.args.usertype}]};
    }})}
}};
const express = require('express'), { once } = require('node:events');
const { issueAccessToken } = require('../src/routes/dearbasket/auth/jwt');
const app=express();
app.use(express.json());
app.use(require('../src/routes/dearbasket/middleware/authenticate'));
app.use(require('../src/routes/dearbasket/middleware/authorizeRequest'));
app.use('/User',require('../src/routes/dearbasket/User'));
let server;
before(async()=>{server=app.listen(0,'127.0.0.1');await once(server,'listening')});
after(()=>server.close());
test('Admin can save a Kitchen Partner while unsupported roles and non-admins cannot',async()=>{
  const send=(role,usertype)=>fetch('http://127.0.0.1:'+server.address().port+'/User/admin/accounts',{
    method:'PUT',headers:{'Content-Type':'application/json',Authorization:'Bearer '+issueAccessToken({transid:'admin',usertype:role})},
    body:JSON.stringify({transid:'kitchen',name:'QA Kitchen',mobile:'9000000000',username:'9000000000',usertype,status:1})
  });
  const valid=await send('ADMIN','KITCHENPARTNER');
  assert.equal(valid.status,200);
  assert.equal((await valid.json()).Response[0].usertype,'KITCHENPARTNER');
  const count=writes;
  assert.equal((await send('ADMIN','UNKNOWN')).status,400);
  assert.equal((await send('USER','KITCHENPARTNER')).status,403);
  assert.equal(writes,count);
});
