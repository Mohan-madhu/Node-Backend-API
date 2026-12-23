const text = value => String(value || '').trim().toLowerCase();
const isDeliveryRole = role => ['partner', 'deliverypartner'].includes(text(role));
const payable = row => text(row.paymentstatus) === 'paid' ||
  ['cod', 'cash on delivery'].includes(text(row.paymentmode));
const terminal = row => ['cancelled', 'rejected', 'delivered'].includes(text(row.orderstatus)) ||
  Number(row.ordercancelled) === 1 || Number(row.orderdelivered) === 1;

function isOpenGroceryPickup(row) {
  return row && Number(row.isdailymilkuser) === 0 && row.isdailymilkuser != null &&
    text(row.orderstatus) === 'packed' && !terminal(row) && payable(row) &&
    !text(row.mappedpartnerid) && !text(row.orderoutofdeliveryby);
}

function visibleDeliveryOrder(row, partnerId) {
  const partner = text(partnerId);
  return !!partner && row && !terminal(row) &&
    (text(row.mappedpartnerid) === partner || isOpenGroceryPickup(row));
}

function mergeDeliveryBoard(rows, openRows, partnerId) {
  const result = new Map();
  for (const row of [...rows, ...openRows]) {
    if (!visibleDeliveryOrder(row, partnerId)) continue;
    const id = text(row.productorderid || row.orderid);
    // Daily milk status rows may share a booking id across delivery dates.
    const key = id ? `${Number(row.isdailymilkuser)}:${id}:${row.date || ''}` : Symbol();
    result.set(key, { ...result.get(key), ...row });
  }
  return [...result.values()];
}

const PAID_OR_COD_SQL = "(UPPER(LTRIM(RTRIM(ISNULL(paymentstatus, '')))) = 'PAID' OR UPPER(LTRIM(RTRIM(ISNULL(paymentmode, '')))) IN ('COD','CASH ON DELIVERY'))";
const OPEN_GROCERY_SQL = `isdailymilkuser = 0 AND LOWER(LTRIM(RTRIM(orderstatus))) = 'packed'
  AND ISNULL(ordercancelled, 0) <> 1 AND ISNULL(orderdelivered, 0) <> 1
  AND NULLIF(LTRIM(RTRIM(mappedpartnerid)), '') IS NULL
  AND NULLIF(LTRIM(RTRIM(orderoutofdeliveryby)), '') IS NULL
  AND ${PAID_OR_COD_SQL}`;

module.exports = { isDeliveryRole, isOpenGroceryPickup, visibleDeliveryOrder, mergeDeliveryBoard, PAID_OR_COD_SQL, OPEN_GROCERY_SQL };
