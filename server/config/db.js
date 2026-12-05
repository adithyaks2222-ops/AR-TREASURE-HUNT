const mongoose = require('mongoose');

const READY_STATE_LABELS = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

/**
 * Connect to MongoDB using the MONGO_URI environment variable.
 * Fails fast if MONGO_URI is missing or the database is unreachable.
 */
const connectDB = async () => {
  const mongoUri = process.env.MONGO_URI;

  if (!mongoUri) {
    throw new Error('MONGO_URI environment variable is not defined');
  }

  mongoose.connection.on('error', (err) => {
    console.error('MongoDB runtime connection error:', err.message);
  });

  mongoose.connection.on('disconnected', () => {
    console.warn('MongoDB disconnected');
  });

  const conn = await mongoose.connect(mongoUri, {
    serverSelectionTimeoutMS: 5000,
  });

  console.log(`MongoDB connected: ${conn.connection.host}/${conn.connection.name}`);
  return conn;
};

/**
 * Return the current Mongoose connection state as a readable status object.
 */
const getDbStatus = () => {
  const state = mongoose.connection.readyState;
  return {
    connected: state === 1,
    state: READY_STATE_LABELS[state] || 'unknown',
  };
};

module.exports = {
  connectDB,
  getDbStatus,
};
