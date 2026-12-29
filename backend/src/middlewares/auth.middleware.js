const jwt = require("jsonwebtoken");
const userModel = require("../models/user.model");

async function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization;
  const bearerToken =
    authHeader && authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : null;

  const candidates = [bearerToken, req.cookies?.token].filter(Boolean);
  if (candidates.length === 0) {
    return res.status(401).json({
      message: "User unAuthorised please loged in",
    });
  }

  let decoded = null;
  for (const candidate of candidates) {
    try {
      decoded = jwt.verify(candidate, process.env.JWT_SECRET);
      if (decoded?.id) break;
    } catch {
      // Try next token candidate (e.g. if cookie is stale but Bearer token is valid)
    }
  }

  if (!decoded?.id) {
    return res.status(401).json({
      message: "invalid token",
    });
  }

  try {
    const user = await userModel
      .findById(decoded.id)
      .select("-password")
      .lean();

    if (!user) {
      return res.status(401).json({
        message: "User not found please log in again",
      });
    }

    req.user = user;
    req.userId = decoded.id;
    next();
  } catch (error) {
    return res.status(500).json({
      message: `Auth verification error: ${error.message}`,
    });
  }
}

module.exports = authMiddleware;
