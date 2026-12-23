const {test,before,after}=require('node:test'),assert=require('node:assert/strict');
const express=require('express'),{once}=require('node:events'),{randomUUID}=require('node:crypto');
process.env.JWT_SECRET=randomUUID();
const fixtures=require('../src/routes/dearbasket/groceryDelivery');
let rows=[],writes=0,queries=[];
const reset=(patch={})=>{rows=[{productorderid:'qa-order',userid:'customer',isdailymilkuser:0,orderstatus:'Packed',paymentmode:'ONLINE',paymentstatus:'Paid',stockdeducted:1,mappedpartnerid:null,orderoutofdeliveryby:null,...patch}];writes=0;queries=[];};
const clone=x=>JSON.parse(JSON.stringify(x));
const text=x=>String(x||'').trim().toLowerCase();
function request(){const args={};return{input(k,...values){args[k]=values.at(-1);return this;},async execute(name){assert.equal(name,'sp_get_all_orders');return{recordset:clone(rows)};},async query(query){queries.push(query);
if(query.includes('SELECT paymentmode FROM dbo.tbl_product_orders'))return{recordset:rows.filter(r=>r.productorderid===args.id)};
if(query.includes('fn_get_today_dailymilk_deliveries'))return{recordset:[]};
if(query.startsWith('SELECT * FROM tbl_product_orders WHERE')){assert(query.includes(fixtures.OPEN_GROCERY_SQL));return{recordset:clone(rows.filter(fixtures.isOpenGroceryPickup))};}
if(query.includes('SET orderconfirmed = 1')||query.includes('SET orderpacked = 1')){
  const row=rows.find(r=>r.productorderid===args.productorderid);const packing=query.includes('SET orderpacked = 1');
  assert(query.includes('AND '+(packing?"LOWER(orderstatus) = 'confirmed'":"(LOWER(orderstatus) = 'pending' OR LOWER(orderstatus) LIKE 'order placed%')")));
  const allowed=row&&row.stockdeducted===1&&(!['online','razorpay'].includes(text(row.paymentmode))||text(row.paymentstatus)==='paid')&&(packing?text(row.orderstatus)==='confirmed':['pending','order placed'].includes(text(row.orderstatus)));
  if(allowed){row.orderstatus=packing?'Packed':'Confirmed';writes++;}return{recordset:[{affected:allowed?1:0}]};
}
const claim=query.includes('SET mappedpartnerid = CASE');const complete=query.includes('SET orderdelivered = 1');
if(!claim&&!complete)throw Error('Unexpected database access');
assert.match(query,/WHERE productorderid = @productorderid/);assert.match(query,/ISNULL\(ordercancelled, 0\) <> 1/);assert(query.includes(fixtures.PAID_OR_COD_SQL));
const row=rows.find(r=>r.productorderid===args.productorderid);const driver=args.deliveryPartner;let allowed=!!row&&!row.ordercancelled&&!row.orderdelivered&&(!['online','razorpay'].includes(text(row.paymentmode))||text(row.paymentstatus)==='paid');
if(row?.isdailymilkuser===0)allowed=allowed&&(text(row.paymentstatus)==='paid'||['cod','cash on delivery'].includes(text(row.paymentmode)));
if(claim){assert.match(query,/orderstatus\)\)\) = 'packed'/);assert.match(query,/mappedpartnerid = CASE WHEN @deliveryPartner IS NOT NULL THEN @deliveryPartner/);allowed=allowed&&text(row.orderstatus)==='packed';
if(driver){assert.match(query,/isdailymilkuser = 0 AND NULLIF/);assert.match(query,/orderoutofdeliveryby\)\)\) = LOWER\(@deliveryPartner\)/);allowed=allowed&&((row.isdailymilkuser===0&&!text(row.mappedpartnerid))||text(row.mappedpartnerid)===text(driver))&&(!text(row.orderoutofdeliveryby)||text(row.orderoutofdeliveryby)===text(driver));}
else allowed=allowed&&row.isdailymilkuser!==0;
if(allowed){row.mappedpartnerid=driver||row.mappedpartnerid;row.orderstatus='Out for Delivery';row.orderoutofdeliveryby=args.orderoutofdeliveryby;writes++;}
}else{assert.match(query,/orderstatus\)\)\) = 'out for delivery'/);allowed=allowed&&text(row.orderstatus)==='out for delivery';if(driver){assert.match(query,/mappedpartnerid\)\)\) = LOWER\(@deliveryPartner\)/);allowed=allowed&&text(row.mappedpartnerid)===text(driver)&&(row.isdailymilkuser!==0||text(row.orderoutofdeliveryby)===text(driver));}if(allowed){row.orderstatus='Delivered';row.orderdelivered=1;row.orderdeliveredby=args.orderdeliveredby;writes++;}}
return{recordset:[{affected:allowed?1:0}]};}};}
require.cache[require.resolve('../src/config/db_dearbasket')]={loaded:true,exports:{poolConnect:Promise.resolve(),pool:{request},sql:{Request:request,Transaction:class {begin(){this.before=clone(rows)} commit(){} rollback(){rows=this.before}},VarChar:()=>{},NVarChar:()=>{},Decimal:()=>{}}}};
const {issueAccessToken}=require('../src/routes/dearbasket/auth/jwt');const app=express();app.use(express.json());app.use(require('../src/routes/dearbasket/middleware/authenticate'));app.use(require('../src/routes/dearbasket/middleware/authorizeRequest'));app.use('/ProductOrder',require('../src/routes/dearbasket/ProductOrder'));app.use((e,q,s,n)=>s.status(500).json({message:e.message}));let server;
before(async()=>{server=app.listen(0,'127.0.0.1');await once(server,'listening');});after(()=>new Promise(resolve=>server.close(resolve)));
async function call(role,id,path,body){return fetch('http://127.0.0.1:'+server.address().port+'/ProductOrder'+path,{method:body?'PUT':'GET',headers:{'Content-Type':'application/json',Authorization:'Bearer '+issueAccessToken({usertype:role,transid:id})},body:body&&JSON.stringify(body)});}
const claim={productorderid:'qa-order',orderoutofdeliveryby:'spoofed',luu:'spoofed'};
test('partner board exposes paid packed unassigned groceries but no unrelated assigned orders',async()=>{reset();rows.push({...rows[0],productorderid:'other',mappedpartnerid:'other-driver'});for(const role of ['PARTNER','DELIVERYPARTNER']){const res=await call(role,'driver','/partner/current');assert.equal(res.status,200,res.status===200?undefined:await res.text());assert.deepEqual((await res.json()).Response.map(r=>r.productorderid),['qa-order']);}for(const patch of [{paymentstatus:'Pending'},{orderstatus:'Confirmed'},{isdailymilkuser:1},{ordercancelled:1},{orderoutofdeliveryby:'other-driver'}]){reset(patch);const res=await call('PARTNER','driver','/partner/current');assert.deepEqual((await res.json()).Response,[]);}assert.equal((await call('USER','customer','/partner/current')).status,403);});
test('claim binds authenticated identity, and only that driver can finish',async()=>{reset();let res=await call('PARTNER','driver','/outfordelivery',claim);assert.equal(res.status,200,await res.text());assert.equal(rows[0].mappedpartnerid,'driver');assert.equal(rows[0].orderoutofdeliveryby,'driver');res=await call('PARTNER','other','/deliver',{productorderid:'qa-order',orderdeliveredby:'driver',luu:'driver'});assert.equal(res.status,409);assert.equal(writes,1);res=await call('PARTNER','driver','/deliver',{productorderid:'qa-order',orderdeliveredby:'spoofed',luu:'spoofed'});assert.equal(res.status,200);assert.equal(rows[0].orderdeliveredby,'driver');assert.equal((await call('PARTNER','driver','/deliver',{productorderid:'qa-order'})).status,409);assert.equal(writes,2);});
test('two simultaneous claims have one winner and the second driver cannot steal the order',async()=>{reset();const results=await Promise.all([call('PARTNER','one','/outfordelivery',claim),call('PARTNER','two','/outfordelivery',claim)]);assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);assert.equal(writes,1);assert(['one','two'].includes(rows[0].mappedpartnerid));const loser=rows[0].mappedpartnerid==='one'?'two':'one';assert.equal((await call('PARTNER',loser,'/partner/current').then(r=>r.json())).Response.length,0);});
test('unpaid, cancelled, unprepared, completed and differently mapped orders cannot be claimed',async()=>{for(const patch of [{paymentstatus:'Pending'},{paymentstatus:'Refunded'},{orderstatus:'Confirmed'},{ordercancelled:1},{orderdelivered:1},{mappedpartnerid:'other'},{orderoutofdeliveryby:'other'},{isdailymilkuser:1}]){reset(patch);assert.equal((await call('PARTNER','driver','/outfordelivery',claim)).status,409,JSON.stringify(patch));assert.equal(writes,0);}reset({paymentmode:'COD',paymentstatus:'Pending'});assert.equal((await call('DELIVERYPARTNER','driver','/outfordelivery',claim)).status,200);});
test('customer and kitchen cannot claim; driver cannot pack; admin cannot self-claim fast groceries',async()=>{reset();for(const role of ['USER','KITCHENPARTNER'])assert.equal((await call(role,'customer','/outfordelivery',claim)).status,403);for(const path of ['/confirm','/pack'])assert.equal((await call('PARTNER','driver',path,{productorderid:'qa-order'})).status,403);assert.equal((await call('ADMIN','admin','/outfordelivery',claim)).status,409);assert.equal(writes,0);});

test('local order handoff: admin confirms and packs, one driver claims and completes, boards clear',async()=>{
  reset({orderstatus:'Order Placed'});
  let res=await call('ADMIN','admin','/confirm',{productorderid:'qa-order',orderconfirmedby:'admin',luu:'admin'});
  assert.equal(res.status,200,await res.text());assert.equal(rows[0].orderstatus,'Confirmed');
  assert.equal((await call('PARTNER','driver','/partner/current').then(r=>r.json())).Response.length,0);
  res=await call('ADMIN','admin','/pack',{productorderid:'qa-order',orderpackedby:'admin',luu:'admin'});
  assert.equal(res.status,200,await res.text());assert.equal(rows[0].orderstatus,'Packed');
  assert.equal((await call('PARTNER','driver','/partner/current').then(r=>r.json())).Response.length,1);
  assert.equal((await call('PARTNER','driver','/outfordelivery',claim)).status,200);
  assert.equal((await call('PARTNER','other','/partner/current').then(r=>r.json())).Response.length,0);
  assert.equal((await call('PARTNER','driver','/partner/current').then(r=>r.json())).Response.length,1);
  assert.equal((await call('PARTNER','driver','/deliver',{productorderid:'qa-order'})).status,200);
  assert.equal((await call('PARTNER','driver','/partner/current').then(r=>r.json())).Response.length,0);
  assert.equal(rows[0].orderstatus,'Delivered');assert.equal(writes,4);
});
