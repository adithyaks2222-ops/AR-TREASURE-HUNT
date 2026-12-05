require('dotenv').config();

const readline = require('readline');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { connectDB } = require('../config/db');
const User = require('../models/User');
const {
  EMAIL_REGEX,
  normalizeEmail,
  validatePasswordPolicy,
} = require('../services/authService');
const { getAuthConfig } = require('../utils/authConfig');

const promptValue = (question) =>
  new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
  });

const createInitialAdmin = async ({ name, email, password }) => {
  const cleanName = typeof name === 'string' ? name.trim() : '';
  const normalizedEmail = normalizeEmail(email);

  if (!cleanName || cleanName.length < 2 || cleanName.length > 100) {
    throw new Error('ADMIN_NAME is required (2–100 characters)');
  }
  if (!normalizedEmail || !EMAIL_REGEX.test(normalizedEmail)) {
    throw new Error('A valid ADMIN_EMAIL is required');
  }
  validatePasswordPolicy(password);

  const existingAdmin = await User.findOne({ role: 'ADMIN' }).select('_id email');
  if (existingAdmin) {
    throw new Error('An administrator account already exists; duplicate creation is blocked');
  }

  const existingEmail = await User.findOne({ email: normalizedEmail }).select('_id');
  if (existingEmail) {
    throw new Error('An account with this email already exists');
  }

  const { bcryptSaltRounds } = getAuthConfig();
  const passwordHash = await bcrypt.hash(password, bcryptSaltRounds);

  const admin = await User.create({
    name: cleanName,
    email: normalizedEmail,
    passwordHash,
    role: 'ADMIN',
    status: 'ACTIVE',
  });

  return {
    id: String(admin._id),
    name: admin.name,
    email: admin.email,
    role: admin.role,
    status: admin.status,
  };
};

const run = async () => {
  let name = process.env.ADMIN_NAME;
  let email = process.env.ADMIN_EMAIL;
  let password = process.env.ADMIN_PASSWORD;

  if (process.stdin.isTTY) {
    if (!name) name = await promptValue('Admin Name: ');
    if (!email) email = await promptValue('Admin Email: ');
    if (!password) password = await promptValue('Admin Password: ');
  }

  if (!name || !email || !password) {
    console.error(
      'Refusing to create admin: ADMIN_NAME, ADMIN_EMAIL, and ADMIN_PASSWORD must be provided.'
    );
    process.exit(1);
  }

  await connectDB();
  try {
    const admin = await createInitialAdmin({ name, email, password });
    console.log('Initial administrator created:', {
      id: admin.id,
      email: admin.email,
      role: admin.role,
    });
  } finally {
    await mongoose.disconnect();
  }
};

if (require.main === module) {
  run().catch((err) => {
    console.error('Admin creation failed:', err.message);
    process.exit(1);
  });
}

module.exports = { createInitialAdmin };
