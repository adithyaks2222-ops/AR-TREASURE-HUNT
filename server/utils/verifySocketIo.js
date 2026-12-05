require('dotenv').config();

const assert = require('assert');
const http = require('http');
const path = require('path');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');

const { io: ioClient } = require(
  path.resolve(__dirname, '../../client/node_modules/socket.io-client')
);

const { app } = require('../index');
const User = require('../models/User');
const Game = require('../models/Game');
const Team = require('../models/Team');
const TeamMember = require('../models/TeamMember');
const { createInitialAdmin } = require('./createAdmin');
const { getAuthConfig } = require('./authConfig');
const {
  registerSocketServer,
  emitGameEvent,
  emitTeamEvent,
} = require('./socketRegistry');

const TEST_MONGO_URI = 'mongodb://127.0.0.1:27017/ar_treasure_hunt_test';

const connectClient = (baseUrl, options = {}) =>
  new Promise((resolve, reject) => {
    const socket = ioClient(baseUrl, {
      transports: ['websocket'],
      reconnection: false,
      timeout: 3000,
      ...options,
    });

    const onConnect = () => {
      cleanup();
      resolve(socket);
    };

    const onError = (err) => {
      cleanup();
      socket.close();
      reject(err);
    };

    const cleanup = () => {
      socket.off('connect', onConnect);
      socket.off('connect_error', onError);
    };

    socket.on('connect', onConnect);
    socket.on('connect_error', onError);
  });

const emitWithAck = (socket, event, payload) =>
  new Promise((resolve) => {
    socket.emit(event, payload, (ack) => resolve(ack));
  });

const waitForEvent = (socket, eventName, timeoutMs = 1500) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(eventName, handler);
      reject(new Error(`Timed out waiting for event: ${eventName}`));
    }, timeoutMs);

    const handler = (data) => {
      clearTimeout(timer);
      socket.off(eventName, handler);
      resolve(data);
    };

    socket.on(eventName, handler);
  });

const ensureNoEvent = (socket, eventName, waitMs = 300) =>
  new Promise((resolve, reject) => {
    const handler = (data) => {
      clearTimeout(timer);
      socket.off(eventName, handler);
      reject(new Error(`Unexpected event ${eventName} received: ${JSON.stringify(data)}`));
    };

    const timer = setTimeout(() => {
      socket.off(eventName, handler);
      resolve();
    }, waitMs);

    socket.on(eventName, handler);
  });

const run = async () => {
  await mongoose.connect(TEST_MONGO_URI);
  await mongoose.connection.dropDatabase();

  const { jwtSecret, jwtIssuer, cookieName } = getAuthConfig();
  const httpServer = http.createServer(app);
  const io = new Server(httpServer, {
    cors: { origin: true, credentials: true },
  });
  registerSocketServer(io);

  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const openSockets = [];
  const track = (s) => {
    openSockets.push(s);
    return s;
  };

  try {
    await createInitialAdmin({
      name: 'Socket Admin',
      email: 'sockadmin@hunt.test',
      password: 'AdminPassword123',
    });
    const admin = await User.findOne({ role: 'ADMIN' }).lean();
    assert.ok(admin, 'Admin user should exist');

    const p1 = await User.create({
      name: 'Socket Player One',
      email: 'sp1@hunt.test',
      passwordHash: 'hashed-password-placeholder-1',
      role: 'PLAYER',
      status: 'ACTIVE',
    });
    const p2 = await User.create({
      name: 'Socket Player Two',
      email: 'sp2@hunt.test',
      passwordHash: 'hashed-password-placeholder-2',
      role: 'PLAYER',
      status: 'ACTIVE',
    });
    const inactiveUser = await User.create({
      name: 'Inactive Player',
      email: 'inactive@hunt.test',
      passwordHash: 'hashed-password-placeholder-3',
      role: 'PLAYER',
      status: 'INACTIVE',
    });

    const game = await Game.create({
      name: 'Socket Arena',
      roomCode: 'SOCK01',
      gameDate: new Date('2026-12-30'),
      registrationDeadline: new Date('2026-12-28'),
      startTime: '10:00',
      status: 'REGISTRATION',
      admin: admin._id,
      configuration: {
        maxTeams: 4,
        maxPlayersPerTeam: 4,
        questionsPerTeam: 2,
        duration: 60,
      },
    });

    const team1 = await Team.create({
      name: 'Socket Lions',
      teamCode: 'SLION1',
      game: game._id,
      leader: p1._id,
      status: 'WAITING',
      registrationStatus: 'DRAFT',
    });
    await TeamMember.create({
      team: team1._id,
      user: p1._id,
      game: game._id,
      role: 'LEADER',
      status: 'ACTIVE',
    });

    const team2 = await Team.create({
      name: 'Socket Tigers',
      teamCode: 'STIGR2',
      game: game._id,
      leader: p2._id,
      status: 'WAITING',
      registrationStatus: 'DRAFT',
    });
    await TeamMember.create({
      team: team2._id,
      user: p2._id,
      game: game._id,
      role: 'LEADER',
      status: 'ACTIVE',
    });

    const adminToken = jwt.sign({ sub: String(admin._id), role: 'ADMIN' }, jwtSecret, {
      expiresIn: '1h',
      issuer: jwtIssuer,
    });
    const p1Token = jwt.sign({ sub: String(p1._id), role: 'PLAYER' }, jwtSecret, {
      expiresIn: '1h',
      issuer: jwtIssuer,
    });
    const p2Token = jwt.sign({ sub: String(p2._id), role: 'PLAYER' }, jwtSecret, {
      expiresIn: '1h',
      issuer: jwtIssuer,
    });
    const inactiveToken = jwt.sign({ sub: String(inactiveUser._id), role: 'PLAYER' }, jwtSecret, {
      expiresIn: '1h',
      issuer: jwtIssuer,
    });
    const expiredToken = jwt.sign({ sub: String(p1._id), role: 'PLAYER' }, jwtSecret, {
      expiresIn: -10,
      issuer: jwtIssuer,
    });

    // 1. Unauthenticated connection rejected
    let unauthFailed = false;
    try {
      await connectClient(baseUrl);
    } catch (err) {
      unauthFailed = /Authentication required/i.test(err.message);
    }
    assert.ok(unauthFailed, 'Unauthenticated socket should be rejected');
    console.log('[PASS] 1. Unauthenticated Socket.IO connection rejected.');

    // 2. Invalid token rejected
    let invalidFailed = false;
    try {
      await connectClient(baseUrl, { auth: { token: 'not.a.valid.jwt' } });
    } catch (err) {
      invalidFailed = /Invalid or expired authentication token/i.test(err.message);
    }
    assert.ok(invalidFailed, 'Invalid JWT should be rejected');
    console.log('[PASS] 2. Invalid JWT Socket.IO connection rejected.');

    // 3. Expired token rejected
    let expiredFailed = false;
    try {
      await connectClient(baseUrl, { auth: { token: expiredToken } });
    } catch (err) {
      expiredFailed = /Invalid or expired authentication token/i.test(err.message);
    }
    assert.ok(expiredFailed, 'Expired JWT should be rejected');
    console.log('[PASS] 3. Expired JWT Socket.IO connection rejected.');

    // 4. Inactive user rejected
    let inactiveFailed = false;
    try {
      await connectClient(baseUrl, { auth: { token: inactiveToken } });
    } catch (err) {
      inactiveFailed = /account unavailable/i.test(err.message);
    }
    assert.ok(inactiveFailed, 'Inactive user should be rejected');
    console.log('[PASS] 4. Inactive user Socket.IO connection rejected.');

    // 5. Valid auth via token and via cookie
    const adminSocket = track(await connectClient(baseUrl, { auth: { token: adminToken } }));
    const p1Socket = track(
      await connectClient(baseUrl, {
        extraHeaders: { cookie: `${cookieName}=${p1Token}` },
      })
    );
    const p2Socket = track(await connectClient(baseUrl, { auth: { token: p2Token } }));
    assert.ok(adminSocket.connected && p1Socket.connected && p2Socket.connected);
    console.log('[PASS] 5. Authenticated Socket.IO connections (token & cookie) succeeded.');

    // 6. join_game and emitGameEvent delivery
    const joinGameAdmin = await emitWithAck(adminSocket, 'join_game', String(game._id));
    const joinGameP1 = await emitWithAck(p1Socket, 'join_game', String(game._id));
    const joinGameP2 = await emitWithAck(p2Socket, 'join_game', String(game._id));
    assert.strictEqual(joinGameAdmin.ok, true);
    assert.strictEqual(joinGameP1.ok, true);
    assert.strictEqual(joinGameP2.ok, true);

    const p1GameEventPromise = waitForEvent(p1Socket, 'TEAM_CREATED');
    emitGameEvent(game._id, 'TEAM_CREATED', { teamId: String(team1._id), name: team1.name });
    const receivedGameEv = await p1GameEventPromise;
    assert.strictEqual(receivedGameEv.name, team1.name);
    console.log('[PASS] 6. join_game room subscription and emitGameEvent verified.');

    // 7. join_team authorization (member + admin allowed, non-member rejected)
    const p1JoinOwn = await emitWithAck(p1Socket, 'join_team', String(team1._id));
    assert.strictEqual(p1JoinOwn.ok, true);

    const p2JoinOther = await emitWithAck(p2Socket, 'join_team', String(team1._id));
    assert.strictEqual(p2JoinOther.ok, false);
    assert.ok(p2JoinOther.message && p2JoinOther.message.length > 0);

    const adminJoinTeam1 = await emitWithAck(adminSocket, 'join_team', String(team1._id));
    assert.strictEqual(adminJoinTeam1.ok, true);
    console.log('[PASS] 7. join_team authorization enforced for member, admin, and non-member.');

    // 8. Event isolation across teams
    const p1TeamEvPromise = waitForEvent(p1Socket, 'PLAYER_JOINED');
    const adminTeamEvPromise = waitForEvent(adminSocket, 'PLAYER_JOINED');
    const p2NoEvPromise = ensureNoEvent(p2Socket, 'PLAYER_JOINED');

    emitTeamEvent(team1._id, game._id, 'PLAYER_JOINED', {
      teamId: String(team1._id),
      userId: String(p1._id),
      memberCount: 1,
    });

    const [p1TeamEv, adminTeamEv] = await Promise.all([
      p1TeamEvPromise,
      adminTeamEvPromise,
      p2NoEvPromise,
    ]);
    assert.strictEqual(p1TeamEv.teamId, String(team1._id));
    assert.strictEqual(adminTeamEv.teamId, String(team1._id));
    console.log('[PASS] 8. Team event isolation verified (team1 + admin receive; team2 does not).');

    // 9. Invalid gameId / teamId ack errors
    const badGameAck = await emitWithAck(p1Socket, 'join_game', 'not-an-id');
    const badTeamAck = await emitWithAck(p1Socket, 'join_team', 'not-an-id');
    assert.strictEqual(badGameAck.ok, false);
    assert.strictEqual(badTeamAck.ok, false);
    console.log('[PASS] 9. Invalid join_game / join_team IDs return clean error acks.');

    // 10. Disconnect cleanup
    const p1SocketId = p1Socket.id;
    const gameRoomName = `game:${String(game._id)}`;
    assert.ok(io.sockets.adapter.rooms.get(gameRoomName)?.has(p1SocketId));

    await new Promise((resolve) => {
      p1Socket.once('disconnect', resolve);
      p1Socket.disconnect();
    });
    await new Promise((r) => setTimeout(r, 50));
    assert.ok(!io.sockets.adapter.rooms.get(gameRoomName)?.has(p1SocketId));
    console.log('[PASS] 10. Disconnect removes socket from rooms cleanly.');

    console.log('--- All Socket.IO verification tests passed! ---');
  } finally {
    for (const s of openSockets) {
      try {
        s.close();
      } catch {
        // ignore
      }
    }
    await new Promise((resolve) => io.close(resolve));
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
};

run().catch(async (err) => {
  console.error('Socket.IO verification failed:', err);
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase().catch(() => {});
    await mongoose.disconnect().catch(() => {});
  }
  process.exit(1);
});
