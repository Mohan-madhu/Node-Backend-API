const { normalizeRole } = require("../auth/jwt");

const requireRoles = (...allowedRoles) => {
  const allowed = new Set(allowedRoles.map(normalizeRole));

  return (req, res, next) => {
    const role = normalizeRole(req.auth?.role);
    if (!role || !allowed.has(role)) {
      return res.status(403).json({ message: "You are not authorized to perform this action." });
    }
    return next();
  };
};

module.exports = { requireRoles };
