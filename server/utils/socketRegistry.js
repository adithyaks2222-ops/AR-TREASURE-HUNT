const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../models/User');
const Team = require('../models/Team');
const TeamMember = require('../models/TeamMember');
const { getAuthConfig } = require('./authConfig');
const { parseCookies } = require('./cookieParser');
const { sanitizeUser } = require('../services/authService');

let ioInstance = null;

const registerSocketServer = (io) => {
  ioInstance = io;

  io.use(async (socket, next) => {
    try {
      const { jwtSecret, jwtIssuer, cookieName } = getAuthConfig();
      const cookies = parseCookies(socket.handshake.headers?.cookie);
      const token = cookies[cookieName] || socket.handshake.auth?.token;

      if (!token) {
        return next(new Error('Authentication required'));
      }

      const decoded = jwt.verify(token, jwtSecret, {
        issuer: jwtIssuer,
        algorithms: ['HS256'],
      });

      const user = await User.findById(decoded.sub);
      if (!user || user.status !== 'ACTIVE') {
        return next(new Error('Authentication failed: account unavailable'));
      }

      socket.user = sanitizeUser(user);
      return next();
    } catch {
      return next(new Error('Invalid or expired authentication token'));
    }
  });

  io.on('connection', (socket) => {
    socket.join(`user:${socket.user.id}`);

    socket.on('join_game', async (gameId, ack) => {
      try {
        if (!mongoose.Types.ObjectId.isValid(gameId)) {
          if (typeof ack === 'function') ack({ ok: false, message: 'Invalid game ID' });
          return;
        }

        if (socket.user.role === 'ADMIN') {
          await socket.join(`game:${gameId}`);
          await socket.join(`game:${gameId}:admin`);
          await socket.join(`game:${gameId}:admins`);
          if (typeof ack === 'function') ack({ ok: true });
          return;
        }

        const isMember = await TeamMember.exists({
          game: gameId,
          user: socket.user.id,
          status: 'ACTIVE',
        });

        if (!isMember) {
          if (typeof ack === 'function') {
            ack({ ok: false, message: 'Not an active participant in this game' });
          }
          return;
        }

        await socket.join(`game:${gameId}`);
        if (typeof ack === 'function') ack({ ok: true });
      } catch {
        if (typeof ack === 'function') ack({ ok: false, message: 'Failed to join game room' });
      }
    });

    socket.on('join_team', async (payload, ack) => {
      try {
        const teamId =
          typeof payload === 'object' && payload !== null ? payload.teamId : payload;
        const requestedGameId =
          typeof payload === 'object' && payload !== null ? payload.gameId : null;

        if (!mongoose.Types.ObjectId.isValid(teamId)) {
          if (typeof ack === 'function') ack({ ok: false, message: 'Invalid team ID' });
          return;
        }
        if (requestedGameId && !mongoose.Types.ObjectId.isValid(requestedGameId)) {
          if (typeof ack === 'function') ack({ ok: false, message: 'Invalid game ID' });
          return;
        }

        const teamDoc = await Team.findById(teamId).select('_id game').lean();
        if (!teamDoc) {
          if (typeof ack === 'function') ack({ ok: false, message: 'Team not found' });
          return;
        }
        if (requestedGameId && String(teamDoc.game) !== String(requestedGameId)) {
          if (typeof ack === 'function') {
            ack({ ok: false, message: 'Team does not belong to the requested game' });
          }
          return;
        }

        const gameIdStr = String(teamDoc.game);
        const teamIdStr = String(teamDoc._id);

        if (socket.user.role === 'ADMIN') {
          await socket.join(`team:${teamIdStr}`);
          await socket.join(`game:${gameIdStr}:team:${teamIdStr}`);
          if (typeof ack === 'function') ack({ ok: true });
          return;
        }

        const isMember = await TeamMember.exists({
          team: teamDoc._id,
          game: teamDoc.game,
          user: socket.user.id,
          status: 'ACTIVE',
        });

        if (!isMember) {
          if (typeof ack === 'function') {
            ack({ ok: false, message: 'Forbidden: not an active member of this team' });
          }
          return;
        }

        await socket.join(`team:${teamIdStr}`);
        await socket.join(`game:${gameIdStr}:team:${teamIdStr}`);
        if (typeof ack === 'function') ack({ ok: true });
      } catch {
        if (typeof ack === 'function') ack({ ok: false, message: 'Failed to join team room' });
      }
    });

    socket.on('join_admin_room', async (gameId, ack) => {
      try {
        if (!mongoose.Types.ObjectId.isValid(gameId)) {
          if (typeof ack === 'function') ack({ ok: false, message: 'Invalid game ID' });
          return;
        }
        if (socket.user.role !== 'ADMIN') {
          if (typeof ack === 'function') {
            ack({ ok: false, message: 'Forbidden: admin privileges required' });
          }
          return;
        }

        await socket.join(`game:${gameId}:admin`);
        await socket.join(`game:${gameId}:admins`);
        if (typeof ack === 'function') ack({ ok: true });
      } catch {
        if (typeof ack === 'function') ack({ ok: false, message: 'Failed to join admin room' });
      }
    });
  });
};

const emitGameEvent = (gameId, eventName, payload) => {
  if (!ioInstance) return;
  ioInstance.to(`game:${String(gameId)}`).emit(eventName, payload);
};

const emitTeamEvent = (teamId, gameId, eventName, payload) => {
  if (!ioInstance) return;
  const tStr = String(teamId);
  const gStr = String(gameId);
  ioInstance
    .to(`team:${tStr}`)
    .to(`game:${gStr}:team:${tStr}`)
    .to(`game:${gStr}:admin`)
    .to(`game:${gStr}:admins`)
    .emit(eventName, payload);
};

const emitTeamOnlyEvent = (teamId, gameId, eventName, payload) => {
  if (!ioInstance) return;
  const tStr = String(teamId);
  const gStr = String(gameId);
  ioInstance
    .to(`team:${tStr}`)
    .to(`game:${gStr}:team:${tStr}`)
    .emit(eventName, payload);
};

const emitAdminEvent = (gameId, eventName, payload) => {
  if (!ioInstance) return;
  const gStr = String(gameId);
  ioInstance
    .to(`game:${gStr}:admin`)
    .to(`game:${gStr}:admins`)
    .emit(eventName, payload);
};

const revokeUserGameAccess = async (userId, gameId, teamId) => {
  if (!ioInstance || !userId || !gameId || !teamId) return;
  const uStr = String(userId);
  const gStr = String(gameId);
  const tStr = String(teamId);

  const hasOtherActiveMembershipInGame = Boolean(
    await TeamMember.exists({
      game: gameId,
      user: userId,
      status: 'ACTIVE',
    })
  );

  const userSockets = await ioInstance.in(`user:${uStr}`).fetchSockets();
  for (const s of userSockets) {
    if (s.user?.role === 'ADMIN') {
      continue;
    }
    s.leave(`team:${tStr}`);
    s.leave(`game:${gStr}:team:${tStr}`);
    if (!hasOtherActiveMembershipInGame) {
      s.leave(`game:${gStr}`);
    }
  }
};

module.exports = {
  registerSocketServer,
  emitGameEvent,
  emitTeamEvent,
  emitTeamOnlyEvent,
  emitAdminEvent,
  revokeUserGameAccess,
};
