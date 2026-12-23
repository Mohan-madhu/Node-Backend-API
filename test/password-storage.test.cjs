const {test}=require('node:test');
const assert=require('node:assert/strict');
const {hashPassword,verifyPassword}=require('../src/routes/dearbasket/auth/password');
test('salted credentials round-trip and reject wrong, stored and legacy inputs',async()=>{
  const input='fixture-சோதனை';
  const first=await hashPassword(input);
  assert.equal(first.length,107);
  assert.notEqual(first,await hashPassword(input));
  assert.equal(await verifyPassword(input,first),true);
  assert.equal(await verifyPassword('wrong',first),false);
  assert.equal(await verifyPassword(first,first),false);
  assert.equal(await verifyPassword(input,input),false);
});

const {migrate}=require('../scripts/migrate-dear-passwords.cjs');
test('migration rolls back if the application table cannot be converted',async()=>{
  const events=[];
  class Transaction {
    async begin(){events.push('begin')}
    async commit(){events.push('commit')}
    async rollback(){events.push('rollback')}
  }
  class Request {
    input(){return this}
    async query(text) {
      if(text.includes('sys.parameters'))return {recordset:Array(4).fill({dbname:'qa',kind:'nvarchar',width:400})};
      if(text.includes('sys.columns'))return {recordset:[{kind:'nvarchar',width:400}]};
      if(text.includes('AS secret'))return {recordset:[{rowid:1,secret:text.includes('tbl_login')?'test':null}]};
      if(text.includes('sys.check_constraints'))return {recordset:[]};
      if(text.includes('UPDATE dbo.')){events.push('converted');return {recordset:[{changed:1}]};}
      if(!text.includes('ADD CONSTRAINT'))throw Error('unexpected query');
    }
  }
  const sql={Transaction,Request,NVarChar:()=>{}};
  await assert.rejects(migrate(sql,{},'qa',true),/empty or mixed/);
  assert.deepEqual(events,['begin','converted','rollback']);
});

test('overlapping password checks wait for capacity and keep separate results', async () => {
  const stored = await hashPassword('fixture');
  const verify = input => verifyPassword(input, stored);
  assert.deepEqual(await Promise.all(['fixture','fixture','fixture','wrong'].map(verify)),
    [true,true,true,false]);
  assert.equal(await verify('fixture'), true);
});
