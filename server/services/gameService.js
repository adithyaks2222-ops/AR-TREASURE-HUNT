const crypto = require('crypto');
const mongoose = require('mongoose');
const Game = require('../models/Game');
const Team = require('../models/Team');
const User = require('../models/User');
const Question = require('../models/Question');
const RouteAllocation = require('../models/RouteAllocation');
const ActivityLog = require('../models/ActivityLog');
const { acquireGameLock, releaseGameLock } = require('../utils/gameLock');
const { emitGameEvent } = require('../utils/socketRegistry');

const GAME_STATUSES = [
  'DRAFT',
  'REGISTRATION',
  'READY',
  'ACTIVE',
  'PAUSED',
  'COMPLETED',
  'CANCELLED',
];

const CREATABLE_STATUSES = ['DRAFT', 'REGISTRATION'];

const ALLOWED_TRANSITIONS = {
  DRAFT: ['REGISTRATION', 'CANCELLED'],
  REGISTRATION: ['READY', 'CANCELLED'],
  READY: ['ACTIVE', 'CANCELLED'],
  ACTIVE: ['PAUSED', 'COMPLETED'],
  PAUSED: ['ACTIVE', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const START_TIME_REGEX = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

const createHttpError = (statusCode, message) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

const assertValidObjectId = (id, label = 'game ID') => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw createHttpError(400, `Invalid ${label}`);
  }
};

const parsePositiveInt = (value, fieldName) => {
  const num = Number(value);
  if (!Number.isInteger(num) || num < 1) {
    throw createHttpError(400, `${fieldName} must be a positive integer`);
  }
  return num;
};

const parseValidDate = (value, fieldName) => {
  if (!value) {
    throw createHttpError(400, `${fieldName} is required`);
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw createHttpError(400, `${fieldName} must be a valid date`);
  }
  return date;
};

const validateStartTime = (value) => {
  if (typeof value !== 'string' || !START_TIME_REGEX.test(value.trim())) {
    throw createHttpError(400, 'startTime must be a valid 24-hour time (HH:MM)');
  }
  return value.trim();
};

const validateDescription = (value) => {
  if (typeof value !== 'string') {
    throw createHttpError(400, 'Description must be a string');
  }
  const trimmed = value.trim();
  if (trimmed.length > 2000) {
    throw createHttpError(400, 'Description cannot exceed 2000 characters');
  }
  return trimmed;
};

const serializeGame = (game) => ({
  id: String(game._id),
  gameId: game.gameId || null,
  name: game.name,
  description: game.description,
  roomCode: game.roomCode,
  status: game.status,
  gameDate: game.gameDate,
  startTime: game.startTime,
  registrationDeadline: game.registrationDeadline,
  maxTeams: game.configuration?.maxTeams ?? 10,
  maxPlayersPerTeam: game.configuration?.maxTeamSize ?? 5,
  questionsPerTeam: game.configuration?.questionsPerTeam ?? 5,
  duration: game.configuration?.timeLimitMinutes ?? 60,
  requireArCapture: game.configuration?.requireArCapture !== false,
  admin: game.admin,
  startedAt: game.startedAt,
  pausedAt: game.pausedAt,
  resumedAt: game.resumedAt,
  completedAt: game.completedAt,
  cancelledAt: game.cancelledAt,
  endedAt: game.endedAt,
  createdAt: game.createdAt,
  updatedAt: game.updatedAt,
});

const generateRandomToken = (length) => {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += ROOM_CODE_ALPHABET[crypto.randomInt(0, ROOM_CODE_ALPHABET.length)];
  }
  return out;
};

const generateCandidateRoomCode = () => `ROOM-${generateRandomToken(6)}`;

const generateCandidateGameId = async (attempt = 0) => {
  const year = new Date().getUTCFullYear();
  const prefix = `GAME-${year}-`;
  const latest = await Game.findOne({ gameId: new RegExp(`^${prefix}\\d+$`) })
    .sort({ gameId: -1 })
    .select('gameId')
    .lean();

  let nextNumber = 1;
  if (latest?.gameId) {
    const numericPart = Number.parseInt(latest.gameId.slice(prefix.length), 10);
    if (!Number.isNaN(numericPart)) {
      nextNumber = numericPart + 1;
    }
  }

  if (attempt < 5) {
    return `${prefix}${String(nextNumber + attempt).padStart(3, '0')}`;
  }

  // Fallback with cryptographic randomness to avoid lockstep collisions under concurrency
  return `${prefix}${String(nextNumber).padStart(3, '0')}-${generateRandomToken(4)}`;
};

const createGame = async (payload, adminId) => {
  const cleanName = typeof payload.name === 'string' ? payload.name.trim() : '';
  if (!cleanName || cleanName.length > 150) {
    throw createHttpError(400, 'Game name is required and cannot exceed 150 characters');
  }

  const cleanDescription =
    payload.description !== undefined ? validateDescription(payload.description) : '';

  const gameDate = parseValidDate(payload.gameDate, 'gameDate');
  const registrationDeadline = parseValidDate(
    payload.registrationDeadline,
    'registrationDeadline'
  );

  if (registrationDeadline.getTime() > gameDate.getTime()) {
    throw createHttpError(
      400,
      'registrationDeadline cannot be later than the scheduled gameDate'
    );
  }

  const startTime = validateStartTime(payload.startTime);
  const maxTeams = parsePositiveInt(payload.maxTeams, 'maxTeams');
  const maxPlayersPerTeam = parsePositiveInt(
    payload.maxPlayersPerTeam,
    'maxPlayersPerTeam'
  );
  const questionsPerTeam = parsePositiveInt(payload.questionsPerTeam, 'questionsPerTeam');
  const duration = parsePositiveInt(payload.duration, 'duration');

  const initialStatus = payload.status ? String(payload.status).trim().toUpperCase() : 'DRAFT';
  if (!GAME_STATUSES.includes(initialStatus)) {
    throw createHttpError(400, 'Invalid game status');
  }
  if (!CREATABLE_STATUSES.includes(initialStatus)) {
    throw createHttpError(
      400,
      'New games can only be created in DRAFT or REGISTRATION status'
    );
  }

  const maxAttempts = 12;
  let createdGame = null;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const gameId = await generateCandidateGameId(attempt);
    const roomCode = generateCandidateRoomCode();

    try {
      createdGame = await Game.create({
        gameId,
        name: cleanName,
        description: cleanDescription,
        roomCode,
        status: initialStatus,
        gameDate,
        startTime,
        registrationDeadline,
        configuration: {
          maxTeams,
          maxTeamSize: maxPlayersPerTeam,
          questionsPerTeam,
          timeLimitMinutes: duration,
          requireArCapture:
            typeof payload.requireArCapture === 'boolean' ? payload.requireArCapture : true,
        },
        admin: adminId,
      });
      break;
    } catch (err) {
      if (err && err.code === 11000 && attempt < maxAttempts - 1) {
        continue;
      }
      if (err && err.code === 11000) {
        throw createHttpError(
          503,
          'Unable to allocate unique game identifiers after multiple attempts; please retry'
        );
      }
      throw err;
    }
  }

  await ActivityLog.appendLog({
    game: createdGame._id,
    player: adminId,
    eventType: 'GAME_CREATED',
    details: {
      adminId: String(adminId),
      gameId: createdGame.gameId,
      roomCode: createdGame.roomCode,
      status: createdGame.status,
    },
  });

  return serializeGame(createdGame);
};

const listGames = async ({ search = '', status = '', page = 1, limit = 10 } = {}) => {
  const safePage = Math.max(Number.parseInt(page, 10) || 1, 1);
  const safeLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 10, 1), 50);

  const filter = {};
  if (status && status !== 'ALL') {
    const normalizedStatus = String(status).trim().toUpperCase();
    if (!GAME_STATUSES.includes(normalizedStatus)) {
      throw createHttpError(400, 'Invalid status filter');
    }
    filter.status = normalizedStatus;
  }

  const trimmedSearch = typeof search === 'string' ? search.trim() : '';
  if (trimmedSearch) {
    const escaped = trimmedSearch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    filter.$or = [{ name: regex }, { gameId: regex }, { roomCode: regex }];
  }

  const [games, total] = await Promise.all([
    Game.find(filter)
      .sort({ createdAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .populate('admin', 'name email')
      .lean(),
    Game.countDocuments(filter),
  ]);

  return {
    games: games.map(serializeGame),
    pagination: {
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.max(Math.ceil(total / safeLimit), 1),
    },
  };
};

const getGameById = async (id) => {
  assertValidObjectId(id);
  const game = await Game.findById(id).populate('admin', 'name email').lean();
  if (!game) {
    throw createHttpError(404, 'Game not found');
  }
  return serializeGame(game);
};

const updateGame = async (id, payload, adminId) => {
  assertValidObjectId(id);

  const touchesAllocationConfig =
    payload.maxTeams !== undefined || payload.questionsPerTeam !== undefined;
  const lock = touchesAllocationConfig
    ? await acquireGameLock(id, 'UPDATE_GAME_CONFIG')
    : null;

  try {
    const game = await Game.findById(id);
    if (!game) {
      throw createHttpError(404, 'Game not found');
    }

    if (payload.status !== undefined && payload.status !== game.status) {
      throw createHttpError(
        400,
        'Status cannot be changed via update; use dedicated lifecycle endpoints'
      );
    }

    if (['COMPLETED', 'CANCELLED'].includes(game.status)) {
      throw createHttpError(400, `Games in ${game.status} status are read-only`);
    }

    if (['READY', 'ACTIVE', 'PAUSED'].includes(game.status)) {
      throw createHttpError(
        400,
        `Game configuration is locked while status is ${game.status}`
      );
    }

  if (game.status === 'REGISTRATION') {
    const restrictedFields = ['maxPlayersPerTeam', 'questionsPerTeam', 'gameDate', 'startTime'];
    for (const field of restrictedFields) {
      if (payload[field] !== undefined) {
        throw createHttpError(
          400,
          `Cannot modify ${field} while game is in REGISTRATION status`
        );
      }
    }
  }

  const updatedFields = [];

  if (payload.name !== undefined) {
    const cleanName = typeof payload.name === 'string' ? payload.name.trim() : '';
    if (!cleanName || cleanName.length > 150) {
      throw createHttpError(400, 'Game name must be between 1 and 150 characters');
    }
    game.name = cleanName;
    updatedFields.push('name');
  }

  if (payload.description !== undefined) {
    game.description = validateDescription(payload.description);
    updatedFields.push('description');
  }

  const nextGameDate =
    payload.gameDate !== undefined ? parseValidDate(payload.gameDate, 'gameDate') : game.gameDate;
  const nextDeadline =
    payload.registrationDeadline !== undefined
      ? parseValidDate(payload.registrationDeadline, 'registrationDeadline')
      : game.registrationDeadline;

  if (nextGameDate && nextDeadline && nextDeadline.getTime() > nextGameDate.getTime()) {
    throw createHttpError(
      400,
      'registrationDeadline cannot be later than the scheduled gameDate'
    );
  }

  if (payload.gameDate !== undefined) {
    game.gameDate = nextGameDate;
    updatedFields.push('gameDate');
  }

  if (payload.registrationDeadline !== undefined) {
    game.registrationDeadline = nextDeadline;
    updatedFields.push('registrationDeadline');
  }

  if (payload.startTime !== undefined) {
    game.startTime = validateStartTime(payload.startTime);
    updatedFields.push('startTime');
  }

  if (payload.maxTeams !== undefined) {
    const nextMaxTeams = parsePositiveInt(payload.maxTeams, 'maxTeams');
    if (game.status === 'REGISTRATION') {
      const registeredTeams = await Team.countDocuments({ game: game._id });
      if (nextMaxTeams < registeredTeams) {
        throw createHttpError(
          400,
          `maxTeams (${nextMaxTeams}) cannot be less than registered teams (${registeredTeams})`
        );
      }
    }
    game.configuration.maxTeams = nextMaxTeams;
    updatedFields.push('maxTeams');
  }

  if (payload.maxPlayersPerTeam !== undefined) {
    game.configuration.maxTeamSize = parsePositiveInt(
      payload.maxPlayersPerTeam,
      'maxPlayersPerTeam'
    );
    updatedFields.push('maxPlayersPerTeam');
  }

  if (payload.questionsPerTeam !== undefined) {
    game.configuration.questionsPerTeam = parsePositiveInt(
      payload.questionsPerTeam,
      'questionsPerTeam'
    );
    updatedFields.push('questionsPerTeam');
  }

    if (payload.duration !== undefined) {
      game.configuration.timeLimitMinutes = parsePositiveInt(payload.duration, 'duration');
      updatedFields.push('duration');
    }

    if (lock) {
      await lock.assertLockActive();
    }

    await game.save();

    await ActivityLog.appendLog({
      game: game._id,
      player: adminId,
      eventType: 'GAME_UPDATED',
      details: {
        adminId: String(adminId),
        gameId: game.gameId,
        updatedFields,
      },
    });

    return serializeGame(game);
  } finally {
    if (lock) {
      await releaseGameLock(id, lock).catch(() => {});
    }
  }
};

const transitionGameStatus = async (id, targetStatus, eventType, adminId) => {
  assertValidObjectId(id);

  const requiresAllocationLock =
    (targetStatus === 'ACTIVE' && eventType === 'GAME_STARTED') ||
    ['PAUSED', 'COMPLETED', 'CANCELLED'].includes(targetStatus);
  const lock = requiresAllocationLock
    ? await acquireGameLock(id, `TRANSITION_${targetStatus}`)
    : null;

  try {
    const existing = await Game.findById(id)
      .select(
        'status gameId configuration startedAt pausedAt resumedAt completedAt cancelledAt endedAt'
      )
      .lean();
    if (!existing) {
      throw createHttpError(404, 'Game not found');
    }

    const allowedTargets = ALLOWED_TRANSITIONS[existing.status] || [];
    if (!allowedTargets.includes(targetStatus)) {
      throw createHttpError(
        400,
        `Invalid status transition from ${existing.status} to ${targetStatus}`
      );
    }

    const previousStatus = existing.status;
    const now = new Date();
    const updateFields = { status: targetStatus };
    const rollbackFields = { status: previousStatus };
    let approvedAllocationId = null;

    if (targetStatus === 'ACTIVE' && previousStatus === 'READY') {
      const approvedAlloc = await RouteAllocation.findOne({
        game: id,
        status: 'APPROVED',
      }).lean();

      if (approvedAlloc) {
        if (
          approvedAlloc.numberOfRoutes !== existing.configuration?.maxTeams ||
          approvedAlloc.questionsPerRoute !== existing.configuration?.questionsPerTeam
        ) {
          throw createHttpError(
            409,
            'Approved route allocation does not match current game configuration; regenerate and approve before starting'
          );
        }
        approvedAllocationId = approvedAlloc._id;
      }

      updateFields.startedAt = now;
      rollbackFields.startedAt = existing.startedAt ?? null;
    } else if (targetStatus === 'PAUSED') {
      updateFields.pausedAt = now;
      rollbackFields.pausedAt = existing.pausedAt ?? null;
    } else if (targetStatus === 'ACTIVE' && previousStatus === 'PAUSED') {
      updateFields.resumedAt = now;
      rollbackFields.resumedAt = existing.resumedAt ?? null;
    } else if (targetStatus === 'COMPLETED') {
      updateFields.completedAt = now;
      updateFields.endedAt = now;
      rollbackFields.completedAt = existing.completedAt ?? null;
      rollbackFields.endedAt = existing.endedAt ?? null;
    } else if (targetStatus === 'CANCELLED') {
      updateFields.cancelledAt = now;
      updateFields.endedAt = now;
      rollbackFields.cancelledAt = existing.cancelledAt ?? null;
      rollbackFields.endedAt = existing.endedAt ?? null;
    }

    const filter = { _id: id, status: previousStatus };
    if (lock) {
      await lock.assertLockActive();
      filter['allocationLock.token'] = lock.token;
      filter['allocationLock.fenceVersion'] = lock.fenceVersion;
    }

    // Atomic conditional update prevents concurrent transitions and enforces fencing
    const updatedGame = await Game.findOneAndUpdate(
      filter,
      { $set: updateFields },
      { returnDocument: 'after' }
    );

    if (!updatedGame) {
      throw createHttpError(
        409,
        'Conflict: game status or lock ownership was modified by a concurrent request'
      );
    }

    if (approvedAllocationId) {
      await RouteAllocation.updateOne(
        { _id: approvedAllocationId, game: updatedGame._id, status: 'APPROVED' },
        { $set: { status: 'LOCKED' } }
      );
    }

    try {
      await ActivityLog.appendLog({
        game: updatedGame._id,
        player: adminId,
        eventType,
        details: {
          adminId: String(adminId),
          gameId: updatedGame.gameId,
          fromStatus: previousStatus,
          toStatus: targetStatus,
        },
      });
    } catch (logError) {
      await Game.updateOne({ _id: id, status: targetStatus }, { $set: rollbackFields }).catch(
        (rbErr) => console.error('[gameService] Game status rollback failed:', rbErr.message)
      );
      if (approvedAllocationId) {
        await RouteAllocation.updateOne(
          { _id: approvedAllocationId, status: 'LOCKED' },
          { $set: { status: 'APPROVED' } }
        ).catch((rbErr) =>
          console.error('[gameService] RouteAllocation rollback failed:', rbErr.message)
        );
      }
      throw logError;
    }

    emitGameEvent(updatedGame._id, 'GAME_STATUS_CHANGED', {
      gameId: String(updatedGame._id),
      status: targetStatus,
      previousStatus,
      timestamp: now.toISOString(),
    });

    return serializeGame(updatedGame);
  } finally {
    if (lock) {
      await releaseGameLock(id, lock).catch(() => {});
    }
  }
};

const getDashboardStats = async () => {
  const [
    totalGames,
    activeGames,
    totalTeams,
    activeTeams,
    completedTeams,
    totalPlayers,
    questionBankCount,
  ] = await Promise.all([
    Game.countDocuments(),
    Game.countDocuments({ status: 'ACTIVE' }),
    Team.countDocuments(),
    Team.countDocuments({ status: 'ACTIVE' }),
    Team.countDocuments({ status: 'COMPLETED' }),
    User.countDocuments({ role: 'PLAYER', status: 'ACTIVE' }),
    Question.countDocuments(),
  ]);

  return {
    totalGames,
    activeGames,
    totalTeams,
    totalPlayers,
    questionBankCount,
    completedTeams,
    activeTeams,
  };
};

const getGameActivity = async (id, { limit = 25 } = {}) => {
  assertValidObjectId(id);
  const gameExists = await Game.exists({ _id: id });
  if (!gameExists) {
    throw createHttpError(404, 'Game not found');
  }

  const safeLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 25, 1), 100);
  const logs = await ActivityLog.find({ game: id })
    .sort({ sequenceNumber: -1 })
    .limit(safeLimit)
    .populate('player', 'name email role')
    .lean();

  return logs.map((log) => ({
    id: String(log._id),
    eventType: log.eventType,
    sequenceNumber: log.sequenceNumber,
    timestamp: log.timestamp,
    details: log.details,
    actor: log.player
      ? {
          id: String(log.player._id),
          name: log.player.name,
          email: log.player.email,
        }
      : null,
  }));
};

module.exports = {
  GAME_STATUSES,
  ALLOWED_TRANSITIONS,
  createGame,
  listGames,
  getGameById,
  updateGame,
  transitionGameStatus,
  getDashboardStats,
  getGameActivity,
};
