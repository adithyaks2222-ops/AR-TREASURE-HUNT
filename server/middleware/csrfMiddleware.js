const crypto = require('crypto');
const { getAuthConfig } = require('../utils/authConfig');
const { parseCookies } = require('../utils/cookieParser');

const generateCsrfToken = () => crypto.randomBytes(24).toString('hex');

const timingSafeTokenEquals = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) {
    return false;
  }
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
};

/**
 * Double-submit cookie + Origin validation for cookie-authenticated state-changing requests.
 */
const verifyCsrf = (req, res, next) => {
  const safeMethods = ['GET', 'HEAD', 'OPTIONS'];
  if (safeMethods.includes(req.method)) {
    return next();
  }

  const { cookieName, csrfCookieName } = getAuthConfig();
  const cookies = parseCookies(req.headers.cookie);

  // Only enforce CSRF when cookie-based auth is used
  if (!cookies[cookieName]) {
    return next();
  }

  const allowedOrigins = (process.env.CLIENT_URL || 'http://localhost:5173')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  const origin = req.headers.origin;
  if (origin && !allowedOrigins.includes(origin)) {
    return res.status(403).json({
      success: false,
      message: 'Forbidden: origin mismatch',
    });
  }

  const csrfCookie = cookies[csrfCookieName];
  const csrfHeader = req.headers['x-csrf-token'];

  if (!timingSafeTokenEquals(csrfCookie, csrfHeader)) {
    return res.status(403).json({
      success: false,
      message: 'Forbidden: invalid or missing CSRF token',
    });
  }

  return next();
};

module.exports = {
  generateCsrfToken,
  verifyCsrf,
};
