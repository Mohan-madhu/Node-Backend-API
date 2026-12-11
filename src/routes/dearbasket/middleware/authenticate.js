const { verifyAccessToken } = require("../auth/jwt");

const authenticate = (req, res, next) => {
  const header = String(req.headers.authorization || "");
  const [scheme, token] = header.split(/\s+/);

  if (scheme?.toLowerCase() !== "bearer" || !token) {
    return res.status(401).json({ message: "Authentication required." });
  }

  try {
    const claims = verifyAccessToken(token);
    req.auth = {
      userId: claims.sub,
      role: claims.role,
      username: claims.username || null,
      name: claims.name || null,
      claims,
    };
    return next();
  } catch (error) {
    const expired = error?.name === "TokenExpiredError";
    return res.status(401).json({
      message: expired ? "Session expired. Please login again." : "Invalid authentication token.",
    });
  }
};

module.exports = authenticate;
