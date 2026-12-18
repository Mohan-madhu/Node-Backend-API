const { normalizeRole } = require("../auth/jwt");

const ADMIN = new Set(["ADMIN"]);
const ADMIN_OR_PARTNER = new Set(["ADMIN", "PARTNER"]);
const ADMIN_OR_KITCHEN = new Set(["ADMIN", "KITCHENPARTNER"]);
const ADMIN_OR_DELIVERY = new Set(["ADMIN", "PARTNER", "DELIVERYPARTNER"]);

const isMutation = (method) => !["GET", "HEAD", "OPTIONS"].includes(method);

const roleAllowed = (req, roles) => roles.has(normalizeRole(req.auth?.role));

const authorizeRequest = (req, res, next) => {
  const path = String(req.path || "").replace(/\/+$/, "") || "/";
  const method = String(req.method || "").toUpperCase();

  // Account administration must never trust adminid/usertype from the body.
  if (path === "/User/admin/accounts") {
    return roleAllowed(req, ADMIN)
      ? next()
      : res.status(403).json({ message: "Admin authorization required." });
  }

  // The collection endpoint returns every customer record and is therefore
  // administrative data. A customer may only read their own record through
  // /User/:id (handled below), never the unscoped collection.
  if (path === "/User" && method === "GET") {
    return roleAllowed(req, ADMIN)
      ? next()
      : res.status(403).json({ message: "Admin authorization required." });
  }

  // Prevent IDOR access to another customer's profile. Admins retain the
  // collection/detail access needed by the admin application.
  if (/^\/User\/[^/]+$/i.test(path) && method === "GET") {
    const requestedUserId = path.split("/")[2];
    return roleAllowed(req, ADMIN) || String(req.auth?.userId || "") === requestedUserId
      ? next()
      : res.status(403).json({ message: "You can only access your own account." });
  }

  // The unscoped order and order-detail collections expose all customers'
  // data. Customers use the explicit owner-scoped order-history endpoints;
  // admin screens use these collections.
  if ((path === "/ProductOrder" || path === "/ProductOrderDetails") && method === "GET") {
    return roleAllowed(req, ADMIN)
      ? next()
      : res.status(403).json({ message: "Admin authorization required." });
  }

  if (path === "/ProductOrder/pending_orders_with_dailymilk" && method === "GET") {
    return roleAllowed(req, ADMIN)
      ? next()
      : res.status(403).json({ message: "Admin authorization required." });
  }

  // A partner's default order board is server-scoped to the authenticated
  // partner. Do not expose the unscoped pending-order collection to clients.
  if (path === "/ProductOrder/partner/current" && method === "GET") {
    return roleAllowed(req, ADMIN_OR_PARTNER)
      ? next()
      : res.status(403).json({ message: "Partner authorization required." });
  }

  // Customer order-history routes must be scoped to the authenticated user.
  // QR delivery lookup is also used by delivery partners; the order handler
  // applies the partner mapping filter, but only let a partner request their
  // own authenticated partner id.
  if (
    (/^\/ProductOrder\/(?:user|user_orders_history)\/[^/]+$/i.test(path) ||
      /^\/ProductOrder\/all-combined\/user\/[^/]+$/i.test(path)) &&
    method === "GET"
  ) {
    const requestedUserId = path.split("/").pop();
    const requestedPartnerId = String(req.query?.partnerid || "").trim();
    const isOwnPartnerQrLookup =
      /^\/ProductOrder\/user\/[^/]+$/i.test(path) &&
      roleAllowed(req, ADMIN_OR_PARTNER) &&
      normalizeRole(req.auth?.role) === "PARTNER" &&
      requestedPartnerId !== "" &&
      String(req.auth?.userId || "") === requestedPartnerId;

    return roleAllowed(req, ADMIN) ||
      String(req.auth?.userId || "") === requestedUserId ||
      isOwnPartnerQrLookup
      ? next()
      : res.status(403).json({ message: "You can only access your own order history." });
  }

  // Operational order searches/dashboards are not customer endpoints.
  if (
    method === "GET" &&
    [
      "/ProductOrder/all-combined",
      "/ProductOrder/status",
      "/ProductOrder/search",
      "/ProductOrder/daterange",
      "/ProductOrder/GroceryOrdersDashboard",
      "/ProductOrder/PayoutOrdersDashboard",
    ].some((prefix) => path === prefix || path.startsWith(`${prefix}/`))
  ) {
    return roleAllowed(req, ADMIN_OR_PARTNER)
      ? next()
      : res.status(403).json({ message: "Operational order access required." });
  }

  // User records and login identities are administrative data. Do not allow a
  // normal authenticated customer or partner to create/update/delete accounts.
  if (path === "/User" && isMutation(method)) {
    return roleAllowed(req, ADMIN)
      ? next()
      : res.status(403).json({ message: "Admin authorization required." });
  }

  if ((path === "/ProductOrder" || path === "/ProductOrderDetails") && method === "PUT") {
    return roleAllowed(req, ADMIN)
      ? next()
      : res.status(403).json({ message: "Admin authorization required." });
  }

  if (path === "/ProductOrderDetails/bulk" && method === "POST") {
    return roleAllowed(req, ADMIN)
      ? next()
      : res.status(403).json({ message: "Admin authorization required." });
  }

  if (path === "/ProductOrder/demo-daily-milk" && method === "POST") {
    return roleAllowed(req, ADMIN)
      ? next()
      : res.status(403).json({ message: "Admin authorization required." });
  }

  if (path === "/ProductOrder/status" && method === "PUT") {
    return roleAllowed(req, ADMIN)
      ? next()
      : res.status(403).json({ message: "Admin authorization required." });
  }

  if (
    ["/ProductOrder/confirm", "/ProductOrder/pack", "/ProductOrder/outfordelivery", "/ProductOrder/deliver"]
      .includes(path) && method === "PUT"
  ) {
    return roleAllowed(req, ADMIN_OR_PARTNER)
      ? next()
      : res.status(403).json({ message: "Order operations authorization required." });
  }

  // Platform configuration is administrative data. Feature settings are only
  // consumed by the Admin application, so reads must not expose configuration
  // metadata to customer or partner tokens either.
  if (path.startsWith("/AdminSettings")) {
    return roleAllowed(req, ADMIN)
      ? next()
      : res.status(403).json({ message: "Admin authorization required." });
  }

  // The root Daily Milk booking endpoints return unscoped booking collections
  // (including customer, payment and delivery data). Keep those operational
  // views available to the roles that use them, but never expose them to a
  // customer token. Customer booking history uses /UserBookings/:id below.
  if (
    method === "GET" &&
    [
      "/DailyMilkBooking",
      "/DailyMilkBooking/with-delivery-type",
      "/DailyMilkBooking/active-bookings",
    ].includes(path)
  ) {
    const allowedRoles = path === "/DailyMilkBooking"
      ? ADMIN
      : path === "/DailyMilkBooking/with-delivery-type" ? ADMIN_OR_DELIVERY : ADMIN_OR_PARTNER;
    return roleAllowed(req, allowedRoles)
      ? next()
      : res.status(403).json({ message: "Daily Milk operational access required." });
  }

  // Platform configuration and catalog mutations are Admin operations.
  if (
    (path.startsWith("/Menu") && isMutation(method)) ||
    (path.startsWith("/Section") && isMutation(method)) ||
    (path.startsWith("/Category") && isMutation(method)) ||
    (path.startsWith("/Type") && isMutation(method)) ||
    (/^\/Product(?:\/|$)/i.test(path) && isMutation(method)) ||
    (path.startsWith("/Products_new") && isMutation(method)) ||
    (path.startsWith("/ProductVariant") && isMutation(method)) ||
    (path.startsWith("/ProductImages") && isMutation(method)) ||
    (path.startsWith("/ProductAttributes") && isMutation(method)) ||
    (path.startsWith("/Offers") && isMutation(method)) ||
    (path.startsWith("/ProductOffers") && isMutation(method))
  ) {
    return roleAllowed(req, ADMIN)
      ? next()
      : res.status(403).json({ message: "Admin authorization required." });
  }

  if (path.startsWith("/PartnerApplication") && method === "PUT") {
    return roleAllowed(req, ADMIN)
      ? next()
      : res.status(403).json({ message: "Admin authorization required." });
  }

  // The partner-application inbox contains applicant PII.  The route used to
  // authenticate a caller but then accepted an arbitrary adminid query
  // parameter, allowing any signed-in user who knew an admin id to read it.
  if (path === "/PartnerApplication" && method === "GET") {
    return roleAllowed(req, ADMIN)
      ? next()
      : res.status(403).json({ message: "Admin authorization required." });
  }

  // Complaint conversations are likewise an admin inbox.  Keep this explicit
  // rather than relying on the route's legacy adminid parameter check.
  if (path.startsWith("/DailyMilkComplaint/admin")) {
    return roleAllowed(req, ADMIN)
      ? next()
      : res.status(403).json({ message: "Admin authorization required." });
  }

  if (path.startsWith("/PartnerPayoutApplication")) {
    const isPartnerRead = method === "GET" && /\/partner\//i.test(path);
    const isPartnerPayoutAction =
      method === "POST" ||
      (method === "PUT" && (/\/verify$/i.test(path) || /\/cancel$/i.test(path)));
    if (isPartnerRead || isPartnerPayoutAction) {
      return roleAllowed(req, ADMIN_OR_PARTNER)
        ? next()
        : res.status(403).json({ message: "Partner authorization required." });
    }
    return roleAllowed(req, ADMIN)
      ? next()
      : res.status(403).json({ message: "Admin authorization required." });
  }

  if (path.startsWith("/ProductReturn/admin")) {
    return roleAllowed(req, ADMIN)
      ? next()
      : res.status(403).json({ message: "Admin authorization required." });
  }

  if (path.startsWith("/ProductReturn/partner")) {
    return roleAllowed(req, ADMIN_OR_PARTNER)
      ? next()
      : res.status(403).json({ message: "Partner authorization required." });
  }

  if (
    path === "/DailyMilkRegistration/cancellation-requests" ||
    /^\/DailyMilkRegistration\/cancellation-requests\//i.test(path) ||
    (path === "/DailyMilkRegistration" && method === "GET")
  ) {
    return roleAllowed(req, ADMIN)
      ? next()
      : res.status(403).json({ message: "Admin authorization required." });
  }

  if (path === "/DailyMilkBooking/DailyMilkMarkPaid") {
    return roleAllowed(req, ADMIN)
      ? next()
      : res.status(403).json({ message: "Admin authorization required." });
  }

  if (path.startsWith("/DailyMilkBooking") && method === "PUT") {
    return roleAllowed(req, ADMIN)
      ? next()
      : res.status(403).json({ message: "Admin authorization required." });
  }

  if (/^\/DailyMilkStatus\/Dashboard$/i.test(path)) {
    return method === "GET" && roleAllowed(req, ADMIN_OR_DELIVERY)
      ? next()
      : res.status(403).json({ message: "Admin or delivery partner authorization required." });
  }

  if (
    path === "/DailyMilkBooking/DailyMilkApproval" ||
    path === "/DailyMilkStatus/DailyMilkAccountsDashboard"
  ) {
    return roleAllowed(req, ADMIN)
      ? next()
      : res.status(403).json({ message: "Admin authorization required." });
  }

  // Checkout validates ownership and prices before inserting the order and lines.
  if (/^\/DearKitchen\/Orders\/checkout$/i.test(path) && method === "POST") {
    return normalizeRole(req.auth?.role) === "USER"
      ? next()
      : res.status(403).json({ message: "Customer authorization required." });
  }

  if (path.startsWith("/DearKitchen/Orders") && isMutation(method)) {
    const customerCancellation = method === "PUT" && path === "/DearKitchen/Orders" &&
      normalizeRole(req.auth?.role) === "USER" && req.body?.orderstatus === "Cancelled";
    return customerCancellation || roleAllowed(req, ADMIN_OR_KITCHEN) || roleAllowed(req, ADMIN_OR_DELIVERY)
      ? next()
      : res.status(403).json({ message: "Kitchen or delivery authorization required." });
  }

  // Any remaining endpoint is authenticated by authenticate.js. Ownership and
  // fine-grained state transitions are migrated in the route-specific phase.
  return next();
};

module.exports = authorizeRequest;
