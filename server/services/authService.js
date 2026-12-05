const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { getAuthConfig } = require('../utils/authConfig');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const createHttpError = (statusCode, message) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

const normalizeEmail = (email) =>
  typeof email === 'string' ? email.trim().toLowerCase() : '';

const validatePasswordPolicy = (password) => {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    throw createHttpError(400, 'Password must be between 8 and 128 characters');
  }
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) {
    throw createHttpError(
      400,
      'Password must include at least one uppercase letter, one lowercase letter, and one number'
    );
  }
};

const sanitizeUser = (user) => ({
  id: String(user._id),
  name: user.name,
  email: user.email,
  role: user.role,
  status: user.status,
  createdAt: user.createdAt,
});

const signAuthToken = (user) => {
  const { jwtSecret, jwtExpiresIn, jwtIssuer } = getAuthConfig();
  return jwt.sign(
    {
      sub: String(user._id),
      role: user.role,
    },
    jwtSecret,
    {
      expiresIn: jwtExpiresIn,
      issuer: jwtIssuer,
    }
  );
};

const registerPlayer = async ({ name, email, password }) => {
  const cleanName = typeof name === 'string' ? name.trim() : '';
  const normalizedEmail = normalizeEmail(email);

  if (!cleanName || cleanName.length < 2 || cleanName.length > 100) {
    throw createHttpError(400, 'Name must be between 2 and 100 characters');
  }

  if (!normalizedEmail || !EMAIL_REGEX.test(normalizedEmail)) {
    throw createHttpError(400, 'Please provide a valid email address');
  }

  validatePasswordPolicy(password);

  const existingUser = await User.findOne({ email: normalizedEmail }).select('_id');
  if (existingUser) {
    throw createHttpError(409, 'An account with this email already exists');
  }

  const { bcryptSaltRounds } = getAuthConfig();
  const passwordHash = await bcrypt.hash(password, bcryptSaltRounds);

  // Role is always forced to PLAYER; client-supplied role/passwordHash are ignored.
  const user = await User.create({
    name: cleanName,
    email: normalizedEmail,
    passwordHash,
    role: 'PLAYER',
    status: 'ACTIVE',
  });

  const token = signAuthToken(user);
  return {
    user: sanitizeUser(user),
    token,
  };
};

const loginUser = async ({ email, password }) => {
  const normalizedEmail = normalizeEmail(email);

  if (!normalizedEmail || !EMAIL_REGEX.test(normalizedEmail) || typeof password !== 'string' || !password) {
    throw createHttpError(400, 'Email and password are required');
  }

  const user = await User.findOne({ email: normalizedEmail }).select('+passwordHash');
  if (!user) {
    throw createHttpError(401, 'Invalid email or password');
  }

  const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
  if (!isPasswordValid) {
    throw createHttpError(401, 'Invalid email or password');
  }

  if (user.status !== 'ACTIVE') {
    throw createHttpError(403, 'Account is not active');
  }

  const token = signAuthToken(user);
  return {
    user: sanitizeUser(user),
    token,
  };
};

module.exports = {
  EMAIL_REGEX,
  normalizeEmail,
  validatePasswordPolicy,
  sanitizeUser,
  signAuthToken,
  registerPlayer,
  loginUser,
};
