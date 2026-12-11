const jwt = require("jsonwebtoken");

const getConfig = () => ({
  secret: process.env.JWT_SECRET,
  issuer: process.env.JWT_ISSUER || "dear-basket-api",
  audience: process.env.JWT_AUDIENCE || "dear-basket-mobile",
  expiresIn: process.env.JWT_ACCESS_EXPIRES_IN || "8h",
});

const normalizeRole = (value) => String(value || "").trim().toUpperCase();

const requireSecret = () => {
  const config = getConfig();
  if (!config.secret || config.secret.length < 32) {
    const error = new Error("JWT_SECRET must be configured with at least 32 characters.");
    error.status = 500;
    throw error;
  }
  return config;
};

const issueAccessToken = (account) => {
  const config = requireSecret();
  const userId = account?.transid || account?.userid || account?.loginid;
  const role = normalizeRole(account?.usertype || account?.role);

  if (!userId || !role) {
    const error = new Error("Login account is missing an identity or role.");
    error.status = 500;
    throw error;
  }

  return jwt.sign(
    {
      role,
      username: account.username || null,
      name: account.name || null,
    },
    config.secret,
    {
      subject: String(userId),
      issuer: config.issuer,
      audience: config.audience,
      expiresIn: config.expiresIn,
    }
  );
};

const verifyAccessToken = (token) => {
  const config = requireSecret();
  return jwt.verify(token, config.secret, {
    issuer: config.issuer,
    audience: config.audience,
  });
};

module.exports = {
  issueAccessToken,
  verifyAccessToken,
  normalizeRole,
};
