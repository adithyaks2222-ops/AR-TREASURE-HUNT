const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { getAuthConfig } = require('../utils/authConfig');
const { parseCookies } = require('../utils/cookieParser');
const { sanitizeUser } = require('../services/authService');

/**
 * Authenticate requests using the HTTP-only JWT cookie (or Bearer header fallback).
 * Always loads the user record from MongoDB and never trusts client-supplied roles or IDs.
 */
const protect = async (req, res, next) => {
  try {
    const { jwtSecret, jwtIssuer, cookieName } = getAuthConfig();
    const cookies = parseCookies(req.headers.cookie);

    let token = cookies[cookieName];
    if (!token && req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
      token = req.headers.authorization.slice(7).trim();
    }

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required',
      });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, jwtSecret, {
        issuer: jwtIssuer,
        algorithms: ['HS256'],
      });
    } catch (err) {
      const message =
        err.name === 'TokenExpiredError'
          ? 'Authentication token expired'
          : 'Invalid authentication token';
      return res.status(401).json({
        success: false,
        message,
      });
    }

    const user = await User.findById(decoded.sub);
    if (!user || user.status !== 'ACTIVE') {
      return res.status(401).json({
        success: false,
        message: 'Authentication failed: account unavailable',
      });
    }

    req.user = sanitizeUser(user);
    return next();
  } catch (error) {
    return next(error);
  }
};

/**
 * Restrict route access to authenticated users with one of the permitted roles.
 */
const authorizeRoles = (...allowedRoles) => (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required',
    });
  }

  if (!allowedRoles.includes(req.user.role)) {
    return res.status(403).json({
      success: false,
      message: 'Forbidden: insufficient permissions',
    });
  }

  return next();
};

module.exports = {
  protect,
  authorizeRoles,
};
