const crypto = require('crypto');
const Game = require('../models/Game');

const DEFAULT_LOCK_TTL_MS = 30000;

const createLockError = (statusCode, message) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

/**
 * Acquire an atomic per-game operation lock with a monotonically increasing fenceVersion
 * and an automatic heartbeat renewal timer.
 */
const acquireGameLock = async (
  gameId,
  operation,
  { ttlMs = DEFAULT_LOCK_TTL_MS, heartbeatMs = Math.max(Math.floor(ttlMs / 3), 10) } = {}
) => {
  const token = crypto.randomBytes(12).toString('hex');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlMs);

  const lockedGame = await Game.findOneAndUpdate(
    {
      _id: gameId,
      $or: [
        { 'allocationLock.token': null },
        { 'allocationLock.token': { $exists: false } },
        { 'allocationLock.expiresAt': { $lte: now } },
      ],
    },
    {
      $set: {
        'allocationLock.token': token,
        'allocationLock.operation': operation,
        'allocationLock.expiresAt': expiresAt,
      },
      $inc: {
        'allocationLock.fenceVersion': 1,
      },
    },
    { returnDocument: 'after', select: '_id status configuration allocationLock' }
  );

  if (!lockedGame) {
    const exists = await Game.exists({ _id: gameId });
    if (!exists) {
      throw createLockError(404, 'Game not found');
    }
    throw createLockError(
      409,
      'Another allocation or progression operation is currently in progress for this game; please retry'
    );
  }

  const fenceVersion = lockedGame.allocationLock?.fenceVersion || 1;
  let renewalFailed = false;
  let stopped = false;

  const timer = setInterval(async () => {
    if (stopped) return;
    try {
      const renewed = await Game.findOneAndUpdate(
        {
          _id: gameId,
          'allocationLock.token': token,
          'allocationLock.fenceVersion': fenceVersion,
          'allocationLock.expiresAt': { $gt: new Date() },
        },
        {
          $set: {
            'allocationLock.expiresAt': new Date(Date.now() + ttlMs),
          },
        },
        { returnDocument: 'after', select: '_id' }
      );

      if (!renewed) {
        renewalFailed = true;
        stopped = true;
        clearInterval(timer);
      }
    } catch {
      renewalFailed = true;
      stopped = true;
      clearInterval(timer);
    }
  }, heartbeatMs);

  if (typeof timer.unref === 'function') {
    timer.unref();
  }

  const stopHeartbeat = () => {
    stopped = true;
    clearInterval(timer);
  };

  const assertLockActive = async () => {
    if (renewalFailed) {
      throw createLockError(409, 'Lock renewal failed; stale operation aborted');
    }

    const stillHeld = await Game.exists({
      _id: gameId,
      'allocationLock.token': token,
      'allocationLock.fenceVersion': fenceVersion,
      'allocationLock.expiresAt': { $gt: new Date() },
    });

    if (!stillHeld) {
      throw createLockError(409, 'Lock ownership lost or expired; stale operation aborted');
    }
  };

  return {
    token,
    fenceVersion,
    game: lockedGame,
    assertLockActive,
    stopHeartbeat,
    hasRenewalFailed: () => renewalFailed,
  };
};

/**
 * Stop heartbeat renewal and release the lock only if the caller still owns the active token.
 * Preserves fenceVersion so fencing numbers remain strictly monotonically increasing.
 */
const releaseGameLock = async (gameId, lockOrToken) => {
  if (!lockOrToken) return;

  const token = typeof lockOrToken === 'string' ? lockOrToken : lockOrToken.token;
  if (typeof lockOrToken === 'object' && typeof lockOrToken.stopHeartbeat === 'function') {
    lockOrToken.stopHeartbeat();
  }

  if (!token) return;

  await Game.updateOne(
    { _id: gameId, 'allocationLock.token': token },
    {
      $set: {
        'allocationLock.token': null,
        'allocationLock.operation': null,
        'allocationLock.expiresAt': null,
      },
    }
  );
};

module.exports = {
  acquireGameLock,
  releaseGameLock,
};
