const { registerPlayer, loginUser } = require('../services/authService');
const {
  getAuthConfig,
  getAuthCookieOptions,
  getCsrfCookieOptions,
} = require('../utils/authConfig');
const { generateCsrfToken } = require('../middleware/csrfMiddleware');

const attachAuthCookies = (res, token) => {
  const { cookieName, csrfCookieName } = getAuthConfig();
  res.cookie(cookieName, token, getAuthCookieOptions());
  res.cookie(csrfCookieName, generateCsrfToken(), getCsrfCookieOptions());
};

const clearAuthCookies = (res) => {
  const { cookieName, csrfCookieName } = getAuthConfig();
  const authCookieOpts = getAuthCookieOptions();
  const csrfCookieOpts = getCsrfCookieOptions();

  res.clearCookie(cookieName, {
    httpOnly: authCookieOpts.httpOnly,
    secure: authCookieOpts.secure,
    sameSite: authCookieOpts.sameSite,
    path: authCookieOpts.path,
  });

  res.clearCookie(csrfCookieName, {
    httpOnly: csrfCookieOpts.httpOnly,
    secure: csrfCookieOpts.secure,
    sameSite: csrfCookieOpts.sameSite,
    path: csrfCookieOpts.path,
  });
};

const register = async (req, res, next) => {
  try {
    const { name, email, password } = req.body || {};
    const { user, token } = await registerPlayer({ name, email, password });
    attachAuthCookies(res, token);

    return res.status(201).json({
      success: true,
      user,
    });
  } catch (error) {
    return next(error);
  }
};

const login = async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    const { user, token } = await loginUser({ email, password });
    attachAuthCookies(res, token);

    return res.status(200).json({
      success: true,
      user,
    });
  } catch (error) {
    return next(error);
  }
};

const logout = (req, res) => {
  clearAuthCookies(res);
  return res.status(200).json({
    success: true,
    message: 'Logged out successfully',
  });
};

const getProfile = (req, res) => {
  return res.status(200).json({
    success: true,
    user: req.user,
  });
};

module.exports = {
  register,
  login,
  logout,
  getProfile,
};
