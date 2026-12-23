const test=require('node:test'),assert=require('node:assert/strict');
const {normalizeMilkDashboardRow:normalize}=require('../src/routes/dearbasket/milkDashboardRows');
const row={quantity:1,regular_quantity:1,extra_quantity:0.5,pregnancy_quantity:0.25,cancelled:0,cancelled_quantity:0,
  milkdeliverytype:'Morning',mappedpartnerid:'stale',booking_deliverytype:'Evening',booking_partnerid:'assigned',booking_price:50,status_adjustedquantity:0.5};
test('canonical booking shift, owner and adjusted quantity override legacy dashboard fields',()=>{
  const result=normalize(row); assert.equal(result.milkdeliverytype,'Evening'); assert.equal(result.mappedpartnerid,'assigned');
  assert.equal(result.regular_quantity,0.5); assert.equal(result.total_quantity,1.25); assert.equal(result.unitPrice,50);
  assert.equal('booking_price' in result,false);
});
test('zero adjustments are preserved and cancellations have no scheduled litres',()=>{
  assert.equal(normalize({...row,status_adjustedquantity:0,extra_quantity:0,pregnancy_quantity:0}).total_quantity,0);
  const result=normalize({...row,cancelled:'customer cancelled'});
  assert.equal(result.total_quantity,0); assert.equal(result.cancelled_quantity,1.25);
  const zeroed=normalize({...row,status_adjustedquantity:null,quantity:1,regular_quantity:0,extra_quantity:0,pregnancy_quantity:0,cancelled:'1',cancelled_quantity:1});
  assert.equal(zeroed.total_quantity,0); assert.equal(zeroed.cancelled_quantity,1);
});
test('missing shift is Other and invalid adjustment fails instead of inventing counts',()=>{
  assert.equal(normalize({...row,booking_deliverytype:null,milkdeliverytype:'Morning'}).milkdeliverytype,'Other');
  assert.throws(()=>normalize({...row,status_adjustedquantity:-1}),/Invalid/);
  assert.throws(()=>normalize({...row,status_adjustedquantity:'broken'}),/Invalid/);
});
