const number = value => {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n) || n < 0) throw new Error('Invalid milk dashboard quantity or price');
  return n;
};
const isCancelled = value => value != null && !['', '0', 'false', 'null'].includes(String(value).trim().toLowerCase());
function normalizeMilkDashboardRow(row) {
  const { booking_deliverytype, booking_partnerid, booking_price, status_adjustedquantity, ...rest } = row;
  const adjusted = status_adjustedquantity == null ? null : number(status_adjustedquantity);
  const regular = adjusted ?? number(row.regular_quantity ?? row.quantity);
  const extra = number(row.extra_quantity ?? row.extra);
  const pregnancy = number(row.pregnancy_quantity);
  const cancelled = isCancelled(row.cancelled) || number(row.cancelled_quantity) > 0;
  const shift = String((Object.hasOwn(row, 'booking_deliverytype') ? booking_deliverytype : row.milkdeliverytype) ?? '').trim().toLowerCase();
  return { ...rest,
    milkdeliverytype: shift === 'morning' ? 'Morning' : shift === 'evening' ? 'Evening' : 'Other',
    mappedpartnerid: Object.hasOwn(row, 'booking_partnerid') ? booking_partnerid : row.mappedpartnerid,
    productprice: number(booking_price ?? row.productprice), unitPrice: number(booking_price ?? row.productprice),
    adjustedquantity: adjusted, regular_quantity: regular, extra_quantity: extra, pregnancy_quantity: pregnancy,
    cancelled_quantity: cancelled ? (adjusted !== null ? regular + extra + pregnancy
      : number(row.cancelled_quantity) || number(row.quantity ?? regular) + extra + pregnancy) : 0,
    total_quantity: cancelled ? 0 : regular + extra + pregnancy,
  };
}
module.exports = { normalizeMilkDashboardRow };
