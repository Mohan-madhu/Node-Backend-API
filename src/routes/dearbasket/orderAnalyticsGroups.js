// All subtotals come from the same order rows as the drilldown.
const key = id => String(id ?? '').trim().toUpperCase();
const paise = value => Math.round(Number(value || 0) * 100);

function buildOrderPartners(orders, seeds = []) {
  const names = new Map(seeds.map(p => [key(p.mappedpartnerid), p.partnername]));
  const groups = new Map();
  for (const row of orders) {
    const id = key(row.mappedpartnerid);
    if (!groups.has(id)) groups.set(id, {
      mappedpartnerid: id ? String(row.mappedpartnerid).trim() : null,
      partnername: names.get(id) || row.partnername || null,
      totalorders: 0, totalusers: 0, totalamount: 0, users: [], userMap: new Map(), amount: 0
    });
    const partner = groups.get(id);
    const uid = key(row.userid);
    if (!partner.userMap.has(uid)) {
      const user = { userid: row.userid, username: row.username, isdailymilkuser: row.isdailymilkuser,
        userordercount: 0, usergrandtotal: 0, usersummary: {}, orders: [], amount: 0 };
      partner.userMap.set(uid, user);
      partner.users.push(user);
    }
    const user = partner.userMap.get(uid);
    user.orders.push({ ...row });
    user.userordercount++;
    user.amount += paise(row.ordergrandtotal);
    partner.totalorders++;
    partner.amount += paise(row.ordergrandtotal);
  }
  return [...groups.values()].map(({ userMap, amount, ...partner }) => ({
    ...partner,
    totalusers: [...userMap.keys()].filter(Boolean).length,
    totalamount: amount / 100,
    users: partner.users.map(({ amount, ...user }) => ({
      ...user, usergrandtotal: amount / 100,
      usersummary: { totalorders: user.userordercount, totalamount: amount / 100 }
    }))
  }));
}
module.exports = { buildOrderPartners };
