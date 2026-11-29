import jwt from "jsonwebtoken";

function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  const token = header && header.startsWith("Bearer ") ? header.slice(7) : null;

  if (!token) {
    return res.status(401).json({ error: "Missing or invalid authorization header" });
  }

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    // Scoped tokens (e.g. the Android app's "sms" token) only work on the
    // routes made for them, never on the rest of the API.
    if (payload.scope) return res.status(401).json({ error: "Invalid or expired token" });
    req.userId = payload.userId;
    next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
}

export default requireAuth;
