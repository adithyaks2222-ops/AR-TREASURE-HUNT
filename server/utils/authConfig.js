const getJwtSecret = () => {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.trim().length < 16) {
    throw new Error('JWT_SECRET must be configured and at least 16 characters long');
  }
  return secret;
};

const getAuthConfig = () => ({
  jwtSecret: getJwtSecret(),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1d',
  jwtIssuer: process.env.JWT_ISSUER || 'ar-treasure-hunt',
  cookieName: process.env.COOKIE_NAME || 'ar_hunt_token',
  csrfCookieName: 'ar_hunt_csrf',
  cookieSecure: process.env.COOKIE_SECURE === 'true' || process.env.NODE_ENV === 'production',
  cookieSameSite: process.env.COOKIE_SAME_SITE || 'lax',
  bcryptSaltRounds: Number(process.env.BCRYPT_SALT_ROUNDS) || 12,
});

const getAuthCookieOptions = () => {
  const { cookieSecure, cookieSameSite } = getAuthConfig();
  return {
    httpOnly: true,
    secure: cookieSecure,
    sameSite: cookieSameSite,
    path: '/',
    maxAge: 24 * 60 * 60 * 1000,
  };
};

const getCsrfCookieOptions = () => {
  const { cookieSecure, cookieSameSite } = getAuthConfig();
  return {
    httpOnly: false,
    secure: cookieSecure,
    sameSite: cookieSameSite,
    path: '/',
    maxAge: 24 * 60 * 60 * 1000,
  };
};

module.exports = {
  getAuthConfig,
  getAuthCookieOptions,
  getCsrfCookieOptions,
};
