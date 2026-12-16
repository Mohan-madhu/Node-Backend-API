const { cartLines, checkGrocery } = require('./groceryCheckout');
module.exports = (pool, sql) => async (req, res, next) => {
  try {
    const role = String(req.auth?.role || '').toUpperCase();
    const admin = role === 'ADMIN', user = String(req.auth?.userId || '');
    const parts = req.path.split('/').filter(Boolean);
    const loadOrder = async id => (await pool.request().input('lineOrder', sql.VarChar, id)
      .query('SELECT * FROM tbl_product_orders WHERE productorderid = @lineOrder')).recordset[0];
    if (req.method === 'GET') {
      if (admin) return next();
      if (!['USER','PARTNER','DELIVERYPARTNER'].includes(role)) return res.status(403).json({ message: 'Order detail access denied.' });
      let order;
      if (['order','summary'].includes(parts[0]) && parts.length === 2) order = await loadOrder(parts[1]);
      else if (parts.length === 1) {
        const detail = (await pool.request().input('lineId', sql.VarChar, parts[0])
          .query('SELECT productorderid FROM tbl_product_order_details WHERE productorderdetailsid = @lineId')).recordset[0];
        if (detail) order = await loadOrder(detail.productorderid);
      }
      const permitted = order && (role === 'USER' ? String(order.userid) === user :
        String(order.mappedpartnerid || '') === user);
      return permitted ? next() : res.status(403).json({ message: 'Order detail access denied.' });
    }
    if (req.method === 'PUT' || req.method === 'DELETE') {
      if (!admin) return res.status(403).json({ message: 'Admin authorization required.' });
      const q = req.body.orderquantity;
      if (q !== undefined && (!Number.isSafeInteger(Number(q)) || Number(q) <= 0)) {
        return res.status(400).json({ message: 'Ordered quantity must be a positive whole number.' });
      }
      for (const field of ['price','baseprice','discount']) if (req.body[field] !== undefined &&
          (req.body[field] == null || String(req.body[field]).trim() === '' ||
           !Number.isFinite(Number(req.body[field])) || Number(req.body[field]) < 0 ||
           (field === 'discount' && Number(req.body[field]) > 100))) {
        return res.status(400).json({ message: 'Invalid price or discount.' });
      }
      // Saved line values form the payment amount and delivery audit record.
      const financial = ['productorderid','productid','variantid','price','baseprice','discount','quantity','orderquantity'];
      if (req.method === 'DELETE' || financial.some(f => req.body[f] !== undefined)) {
        return res.status(409).json({ message: 'Saved order amounts and items cannot be edited. Cancel the unpaid order and place the corrected order.' });
      }
      return next();
    }
    if (req.method !== 'POST') return next();
    if (!admin && role !== 'USER') return res.status(403).json({ message: 'Customer authorization required.' });
    const lines = req.path === '/bulk' ? req.body.orderDetails : [req.body];
    if (!Array.isArray(lines) || !lines.length) return res.status(400).json({ message: 'Order items are required.' });
    const orders = new Map();
    for (const line of lines) {
      if (!Number.isSafeInteger(Number(line.orderquantity)) || Number(line.orderquantity) <= 0) {
        return res.status(400).json({ message: 'Ordered quantity must be a positive whole number.' });
      }
      if (!orders.has(line.productorderid)) orders.set(line.productorderid, await loadOrder(line.productorderid));
      const order = orders.get(line.productorderid);
      if (!order || (!admin && String(order.userid) !== user)) return res.status(403).json({ message: 'Order access denied.' });
      if (String(order.paymentstatus || '').trim().toLowerCase() === 'paid' ||
          Number(order.ordercancelled) === 1 || order.razorpay_order_id ||
          !/^(pending|order placed.*)$/i.test(order.orderstatus || '')) {
        return res.status(409).json({ message: 'This order is no longer editable.' });
      }
      const snapshot = cartLines(order.orderdata)?.get(String(line.variantid || '').toLowerCase());
      if (!snapshot || snapshot.count !== Number(line.orderquantity) ||
          snapshot.price !== Math.round(Number(line.price) * 100)) {
        return res.status(409).json({ message: 'Order items changed. Review your cart before paying.' });
      }
    }
    for (const order of orders.values()) {
      const checked = await checkGrocery(pool, sql, order.orderdata);
      if (checked.error) return res.status(409).json({ message: checked.error });
    }
    next();
  } catch (error) { next(error); }
};
