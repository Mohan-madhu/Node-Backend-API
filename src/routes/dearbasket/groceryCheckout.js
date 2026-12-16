// Cart quantity is inventory. Only orderquantity is the customer's request.
const key = value => String(value || '').trim().toLowerCase();
const paise = value => value == null || String(value).trim() === '' ? NaN : Math.round(Number(value) * 100);
const changed = 'Prices or stock changed. Refresh your cart and review the total before paying.';
const incomplete = 'Order items are incomplete or changed. Check My Orders before retrying.';

function cartLines(data) {
  let items = data;
  if (typeof data === 'string') {
    try { items = JSON.parse(data); } catch { return null; }
  }
  if (!Array.isArray(items) || !items.length || items.length > 2000) return null;
  const lines = new Map();
  for (const item of items) {
    const id = key(item?.variantid);
    const count = Number(item?.orderquantity);
    const price = paise(item?.price);
    if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id) ||
        !Number.isSafeInteger(count) || count <= 0 || !Number.isSafeInteger(price) || price < 0) return null;
    const previous = lines.get(id);
    if (previous && previous.price !== price) return null;
    lines.set(id, { count: count + (previous?.count || 0), price });
  }
  return lines;
}

function reconcile(lines, variants, order, details) {
  const stock = new Map(variants.map(v => [key(v.variantid), v]));
  const saved = order && cartLines(details);
  if (order && saved?.size !== lines.size) return { error: incomplete };
  let total = 0;
  for (const [id, line] of lines) {
    const variant = stock.get(id);
    if (!variant || Number(variant.isactive) !== 1 ||
        !(Number(variant.stockquantity) >= line.count) ||
        (Number(variant.maxorderquantity) > 0 && line.count > Number(variant.maxorderquantity)) ||
        paise(variant.sellingprice) !== line.price) return { error: changed };
    if (order && (saved.get(id)?.count !== line.count || saved.get(id)?.price !== line.price)) {
      return { error: incomplete };
    }
    total += line.price * line.count;
  }
  if (!Number.isSafeInteger(total) || (order &&
      (paise(order.itemtotal) !== total || paise(order.computeditemtotal) !== total))) return { error: incomplete };
  return { itemTotal: total / 100 };
}

async function checkGrocery(pool, sql, data, order) {
  const lines = cartLines(data);
  if (!lines) return { error: incomplete };
  const request = pool.request();
  const params = Array.from(lines.keys(), (id, index) => {
    request.input('id' + index, sql.UniqueIdentifier, id);
    return '@id' + index;
  });
  const variants = await request.query(
    'SELECT variantid, sellingprice, stockquantity, maxorderquantity, isactive FROM dbo.tbl_productvariants WHERE variantid IN (' + params.join(',') + ')');
  const details = order && await pool.request()
    .input('orderid', sql.VarChar(sql.MAX), order.productorderid)
    .query('SELECT variantid, orderquantity, price FROM dbo.tbl_product_order_details WHERE productorderid = @orderid');
  return reconcile(lines, variants.recordset, order, details?.recordset);
}

module.exports = { cartLines, reconcile, checkGrocery };
