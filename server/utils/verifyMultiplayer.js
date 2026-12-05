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
const Animal = require('../models/Animal');
const Marker = require('../models/Marker');
const Location = require('../models/Location');
const Question = require('../models/Question');
const Route = require('../models/Route');
const RouteAllocation = require('../models/RouteAllocation');
const TeamAssignment = require('../models/TeamAssignment');
const Encounter = require('../models/Encounter');
const Capture = require('../models/Capture');
const ActivityLog = require('../models/ActivityLog');
const { seedAnimals } = require('./seedAnimals');
const { createInitialAdmin } = require('./createAdmin');
const { getAuthConfig } = require('./authConfig');
const { registerSocketServer } = require('./socketRegistry');

const TEST_MONGO_URI = 'mongodb://127.0.0.1:27017/ar_treasure_hunt_test';

const extractCookieMap = (setCookieHeaders = []) => {
  const map = {};
  for (const header of setCookieHeaders) {
    const [pair] = header.split(';');
    const idx = pair.indexOf('=');
    if (idx > 0) {
      map[pair.slice(0, idx).trim()] = pair.slice(idx + 1).trim();
    }
  }
  return map;
};

const requestJson = async (baseUrl, reqPath, { method = 'GET', body, headers = {} } = {}) => {
  const res = await fetch(`${baseUrl}${reqPath}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }

  return {
    status: res.status,
    json,
    setCookies:
      typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [],
  };
};

const registerAndGetAuth = async (baseUrl, name, email, cookieName, csrfCookieName) => {
  const res = await requestJson(baseUrl, '/api/auth/register', {
    method: 'POST',
    body: { name, email, password: 'PlayerPassword123' },
  });
  assert.strictEqual(res.status, 201);
  const cookies = extractCookieMap(res.setCookies);
  return {
    user: res.json.user,
    token: cookies[cookieName],
    headers: {
      Cookie: `${cookieName}=${cookies[cookieName]}; ${csrfCookieName}=${cookies[csrfCookieName]}`,
      'X-CSRF-Token': cookies[csrfCookieName],
    },
  };
};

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

const waitForEvent = (socket, eventName, timeoutMs = 2000) =>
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

const ensureNoEvent = (socket, eventName, waitMs = 250) =>
  new Promise((resolve, reject) => {
    const handler = (data) => {
      clearTimeout(timer);
      socket.off(eventName, handler);
      reject(new Error(`Unexpected event ${eventName}: ${JSON.stringify(data)}`));
    };
    const timer = setTimeout(() => {
      socket.off(eventName, handler);
      resolve();
    }, waitMs);
    socket.on(eventName, handler);
  });

const run = async () => {
  console.log('--- Phase 9: Real-Time Multiplayer Synchronization Verification ---');

  await mongoose.connect(TEST_MONGO_URI, { serverSelectionTimeoutMS: 5000 });
  assert.strictEqual(mongoose.connection.name, 'ar_treasure_hunt_test');
  await mongoose.connection.dropDatabase();
  await Promise.all([
    User.syncIndexes(),
    Game.syncIndexes(),
    Team.syncIndexes(),
    TeamMember.syncIndexes(),
    Animal.syncIndexes(),
    Marker.syncIndexes(),
    Location.syncIndexes(),
    Question.syncIndexes(),
    Route.syncIndexes(),
    RouteAllocation.syncIndexes(),
    TeamAssignment.syncIndexes(),
    Encounter.syncIndexes(),
    Capture.syncIndexes(),
    ActivityLog.syncIndexes(),
  ]);

  const { jwtSecret, jwtIssuer, cookieName, csrfCookieName } = getAuthConfig();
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
    await seedAnimals();
    await createInitialAdmin({
      name: 'Phase9 Admin',
      email: 'p9admin@hunt.test',
      password: 'AdminPassword123',
    });

    const adminLogin = await requestJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'p9admin@hunt.test', password: 'AdminPassword123' },
    });
    const adminCookies = extractCookieMap(adminLogin.setCookies);
    const adminToken = adminCookies[cookieName];
    const adminHeaders = {
      Cookie: `${cookieName}=${adminToken}; ${csrfCookieName}=${adminCookies[csrfCookieName]}`,
      'X-CSRF-Token': adminCookies[csrfCookieName],
    };

    const p1 = await registerAndGetAuth(
      baseUrl,
      'P9 Alpha One',
      'p9a1@hunt.test',
      cookieName,
      csrfCookieName
    );
    const p2 = await registerAndGetAuth(
      baseUrl,
      'P9 Alpha Two',
      'p9a2@hunt.test',
      cookieName,
      csrfCookieName
    );
    const p3 = await registerAndGetAuth(
      baseUrl,
      'P9 Beta One',
      'p9b1@hunt.test',
      cookieName,
      csrfCookieName
    );
    const inactive = await User.create({
      name: 'Inactive P9',
      email: 'p9inactive@hunt.test',
      passwordHash: 'hashed-pw',
      role: 'PLAYER',
      status: 'INACTIVE',
    });

    // 1-4. Handshake authentication tests
    let unauthRejected = false;
    try {
      await connectClient(baseUrl);
    } catch {
      unauthRejected = true;
    }
    assert.ok(unauthRejected, 'Unauthenticated socket must be rejected');

    const expiredToken = jwt.sign({ sub: String(p1.user.id), role: 'PLAYER' }, jwtSecret, {
      expiresIn: -10,
      issuer: jwtIssuer,
    });
    let expiredRejected = false;
    try {
      await connectClient(baseUrl, { auth: { token: expiredToken } });
    } catch {
      expiredRejected = true;
    }
    assert.ok(expiredRejected, 'Expired JWT must be rejected');

    const inactiveToken = jwt.sign({ sub: String(inactive._id), role: 'PLAYER' }, jwtSecret, {
      expiresIn: '1h',
      issuer: jwtIssuer,
    });
    let inactiveRejected = false;
    try {
      await connectClient(baseUrl, { auth: { token: inactiveToken } });
    } catch {
      inactiveRejected = true;
    }
    assert.ok(inactiveRejected, 'Inactive user must be rejected');

    const adminSocket = track(
      await connectClient(baseUrl, {
        extraHeaders: { cookie: `${cookieName}=${adminToken}` },
      })
    );
    const p1Socket = track(
      await connectClient(baseUrl, {
        extraHeaders: { cookie: `${cookieName}=${p1.token}` },
      })
    );
    const p2Socket = track(
      await connectClient(baseUrl, {
        extraHeaders: { cookie: `${cookieName}=${p2.token}` },
      })
    );
    const p3Socket = track(
      await connectClient(baseUrl, {
        extraHeaders: { cookie: `${cookieName}=${p3.token}` },
      })
    );
    assert.ok(p1Socket.connected && p2Socket.connected && p3Socket.connected);
    console.log('[PASS] 1-4. Handshake auth, expired JWT, and inactive user checks verified.');

    // Setup Game 1 (2 teams, 2 questions/team) and Game 2 (for cross-game room rejection)
    const game = (
      await requestJson(baseUrl, '/api/games', {
        method: 'POST',
        headers: adminHeaders,
        body: {
          name: 'Phase 9 Live Arena',
          gameDate: '2026-12-30',
          registrationDeadline: '2026-12-28',
          startTime: '10:00',
          maxTeams: 2,
          maxPlayersPerTeam: 4,
          questionsPerTeam: 2,
          duration: 60,
        },
      })
    ).json.game;

    const otherGame = (
      await requestJson(baseUrl, '/api/games', {
        method: 'POST',
        headers: adminHeaders,
        body: {
          name: 'Other Arena',
          gameDate: '2026-12-30',
          registrationDeadline: '2026-12-28',
          startTime: '11:00',
          maxTeams: 2,
          maxPlayersPerTeam: 4,
          questionsPerTeam: 1,
          duration: 60,
        },
      })
    ).json.game;

    const loc = await Location.create({
      name: 'Central Hub',
      latitude: 12.9716,
      longitude: 77.5946,
      allowedRadiusMeters: 25,
      maximumAccuracyMeters: 30,
      status: 'ACTIVE',
    });

    const markers = await Promise.all(
      Array.from({ length: 4 }, (_, i) =>
        Marker.create({
          name: `P9 Marker ${i + 1}`,
          identifier: `MK_P9_${i + 1}`,
          referenceImagePath: `/uploads/p9m${i + 1}.jpg`,
          mindTargetPath: `/uploads/p9m${i + 1}.mind`,
          location: loc._id,
        })
      )
    );

    const qIds = [];
    for (let i = 0; i < 4; i += 1) {
      const qRes = await requestJson(baseUrl, `/api/games/${game.id}/questions`, {
        method: 'POST',
        headers: adminHeaders,
        body: {
          title: `Live Clue ${i + 1}`,
          questionText: `Find live marker ${i + 1}`,
          correctAnswer: `Ans${i + 1}`,
          difficulty: 'EASY',
          markerId: markers[i]._id,
          locationId: loc._id,
        },
      });
      qIds.push(qRes.json.question.id);
    }
    for (const [f, t] of [
      [0, 1],
      [2, 3],
    ]) {
      await requestJson(baseUrl, `/api/games/${game.id}/questions/${qIds[f]}`, {
        method: 'PUT',
        headers: adminHeaders,
        body: { nextQuestion: qIds[t] },
      });
    }

    const alloc = (
      await requestJson(baseUrl, `/api/games/${game.id}/allocations/generate`, {
        method: 'POST',
        headers: adminHeaders,
        body: {},
      })
    ).json.allocation;
    await requestJson(baseUrl, `/api/games/${game.id}/allocations/${alloc.id}/approve`, {
      method: 'POST',
      headers: adminHeaders,
    });
    await requestJson(baseUrl, `/api/games/${game.id}/open-registration`, {
      method: 'POST',
      headers: adminHeaders,
    });

    // Create Team Alpha (p1), Team Beta (p3)
    const tAlphaCreate = await requestJson(baseUrl, '/api/teams', {
      method: 'POST',
      headers: p1.headers,
      body: { roomCode: game.roomCode, teamName: 'Alpha Sync' },
    });
    const tAlpha = tAlphaCreate.json.team;

    const tBetaCreate = await requestJson(baseUrl, '/api/teams', {
      method: 'POST',
      headers: p3.headers,
      body: { roomCode: game.roomCode, teamName: 'Beta Sync' },
    });
    const tBeta = tBetaCreate.json.team;

    // 5-9. Room authorization checks
    assert.strictEqual((await emitWithAck(p1Socket, 'join_game', game.id)).ok, true);
    assert.strictEqual((await emitWithAck(p1Socket, 'join_team', { gameId: game.id, teamId: tAlpha.id })).ok, true);
    assert.strictEqual((await emitWithAck(p3Socket, 'join_game', game.id)).ok, true);
    assert.strictEqual((await emitWithAck(p3Socket, 'join_team', { gameId: game.id, teamId: tBeta.id })).ok, true);

    // Cross-team, cross-game, and admin room rejections for players
    assert.strictEqual((await emitWithAck(p1Socket, 'join_team', { gameId: game.id, teamId: tBeta.id })).ok, false);
    assert.strictEqual((await emitWithAck(p1Socket, 'join_game', otherGame.id)).ok, false);
    assert.strictEqual((await emitWithAck(p1Socket, 'join_team', { gameId: otherGame.id, teamId: tAlpha.id })).ok, false);
    assert.strictEqual((await emitWithAck(p1Socket, 'join_admin_room', game.id)).ok, false);
    assert.strictEqual((await emitWithAck(adminSocket, 'join_admin_room', game.id)).ok, true);
    assert.strictEqual((await emitWithAck(adminSocket, 'join_game', game.id)).ok, true);
    console.log('[PASS] 5-9. Room authorization (team, cross-team, cross-game, admin) verified.');

    // 19. TEAM_MEMBER_CHANGED on p2 joining Team Alpha (isolated from p3)
    const p1MemberEv = waitForEvent(p1Socket, 'TEAM_MEMBER_CHANGED');
    const p3NoMemberEv = ensureNoEvent(p3Socket, 'TEAM_MEMBER_CHANGED');
    assert.strictEqual(
      (
        await requestJson(baseUrl, '/api/teams/join', {
          method: 'POST',
          headers: p2.headers,
          body: { teamCode: tAlpha.teamCode, joinCode: tAlphaCreate.json.joinCode },
        })
      ).status,
      200
    );
    const [memberPayload] = await Promise.all([p1MemberEv, p3NoMemberEv]);
    assert.strictEqual(memberPayload.action, 'JOINED');
    assert.strictEqual(memberPayload.memberCount, 2);
    assert.strictEqual(memberPayload.email, undefined);

    // Join p2 to Alpha room (and test repeated join_team does not duplicate event delivery)
    assert.strictEqual((await emitWithAck(p2Socket, 'join_game', game.id)).ok, true);
    assert.strictEqual((await emitWithAck(p2Socket, 'join_team', { gameId: game.id, teamId: tAlpha.id })).ok, true);
    assert.strictEqual((await emitWithAck(p2Socket, 'join_team', { gameId: game.id, teamId: tAlpha.id })).ok, true);

    // Complete registrations & start game
    await requestJson(baseUrl, `/api/teams/${tAlpha.id}/animal`, {
      method: 'POST',
      headers: p1.headers,
      body: { autoAssign: true },
    });
    await requestJson(baseUrl, `/api/teams/${tAlpha.id}/complete`, {
      method: 'POST',
      headers: p1.headers,
    });
    await requestJson(baseUrl, `/api/teams/${tBeta.id}/animal`, {
      method: 'POST',
      headers: p3.headers,
      body: { autoAssign: true },
    });
    await requestJson(baseUrl, `/api/teams/${tBeta.id}/complete`, {
      method: 'POST',
      headers: p3.headers,
    });
    await requestJson(baseUrl, `/api/games/${game.id}/ready`, {
      method: 'POST',
      headers: adminHeaders,
    });

    // 18. GAME_STATUS_CHANGED on start & pause
    const p1StartEv = waitForEvent(p1Socket, 'GAME_STATUS_CHANGED');
    const p2StartEv = waitForEvent(p2Socket, 'GAME_STATUS_CHANGED');
    await requestJson(baseUrl, `/api/games/${game.id}/start`, {
      method: 'POST',
      headers: adminHeaders,
    });
    const [s1, s2] = await Promise.all([p1StartEv, p2StartEv]);
    assert.strictEqual(s1.status, 'ACTIVE');
    assert.strictEqual(s2.status, 'ACTIVE');

    // 11. Failed capture (ActivityLog error) emits NO ANIMAL_CAPTURED or TEAM_PROGRESS_UPDATED
    const gpsQ1 = await requestJson(baseUrl, `/api/gps/${game.id}/validate`, {
      method: 'POST',
      headers: p1.headers,
      body: { latitude: loc.latitude, longitude: loc.longitude, accuracy: 8 },
    });
    await requestJson(baseUrl, `/api/ar/${game.id}/recognize`, {
      method: 'POST',
      headers: p1.headers,
      body: {
        markerAuthToken: gpsQ1.json.encounter.markerAuthToken,
        encounterId: gpsQ1.json.encounter.id,
      },
    });

    const origAppendLog = ActivityLog.appendLog;
    try {
      ActivityLog.appendLog = async () => {
        throw new Error('Simulated log error');
      };
      const noCapEv = ensureNoEvent(p2Socket, 'ANIMAL_CAPTURED');
      const noProgEv = ensureNoEvent(p2Socket, 'TEAM_PROGRESS_UPDATED');
      const failCap = await requestJson(baseUrl, `/api/capture/${game.id}`, {
        method: 'POST',
        headers: p1.headers,
        body: { encounterId: gpsQ1.json.encounter.id, captureRequestId: 'p9-fail-cap' },
      });
      assert.strictEqual(failCap.status, 500);
      await Promise.all([noCapEv, noProgEv]);
    } finally {
      ActivityLog.appendLog = origAppendLog;
    }
    console.log('[PASS] 11. Failed capture emits zero success events.');

    // 10, 12, 14, 16, 20. Successful capture emits ANIMAL_CAPTURED & TEAM_PROGRESS_UPDATED to p1 & p2, NOT p3
    let p2ProgressCount = 0;
    const p2CountListener = () => {
      p2ProgressCount += 1;
    };
    p2Socket.on('TEAM_PROGRESS_UPDATED', p2CountListener);

    const p1CapEv = waitForEvent(p1Socket, 'ANIMAL_CAPTURED');
    const p2CapEv = waitForEvent(p2Socket, 'ANIMAL_CAPTURED');
    const p1ProgEv = waitForEvent(p1Socket, 'TEAM_PROGRESS_UPDATED');
    const p2ProgEv = waitForEvent(p2Socket, 'TEAM_PROGRESS_UPDATED');
    const p3NoCap = ensureNoEvent(p3Socket, 'ANIMAL_CAPTURED');
    const p3NoProg = ensureNoEvent(p3Socket, 'TEAM_PROGRESS_UPDATED');

    const cap1Res = await requestJson(baseUrl, `/api/capture/${game.id}`, {
      method: 'POST',
      headers: p1.headers,
      body: { encounterId: gpsQ1.json.encounter.id, captureRequestId: 'p9-cap-1' },
    });
    assert.strictEqual(cap1Res.status, 200);

    const [c1, c2, pr1, pr2] = await Promise.all([
      p1CapEv,
      p2CapEv,
      p1ProgEv,
      p2ProgEv,
      p3NoCap,
      p3NoProg,
    ]);
    p2Socket.off('TEAM_PROGRESS_UPDATED', p2CountListener);
    assert.strictEqual(c1.teamId, tAlpha.id);
    assert.strictEqual(c2.teamId, tAlpha.id);
    assert.strictEqual(pr1.progress.completedCount, 1);
    assert.strictEqual(pr2.progress.completedCount, 1);
    assert.strictEqual(p2ProgressCount, 1, 'Repeated room joins must not duplicate event delivery');
    console.log('[PASS] 10, 12, 14, 16, 19, 20. Real-time capture, progress, isolation, and dedup verified.');

    // 15 & 17. Disconnect p2Socket, complete Q2 via p1, verify TEAM_COMPLETED & reconnection recovery
    p2Socket.disconnect();
    await new Promise((r) => setTimeout(r, 50));

    const gpsQ2 = await requestJson(baseUrl, `/api/gps/${game.id}/validate`, {
      method: 'POST',
      headers: p1.headers,
      body: { latitude: loc.latitude, longitude: loc.longitude, accuracy: 6 },
    });
    await requestJson(baseUrl, `/api/ar/${game.id}/recognize`, {
      method: 'POST',
      headers: p1.headers,
      body: {
        markerAuthToken: gpsQ2.json.encounter.markerAuthToken,
        encounterId: gpsQ2.json.encounter.id,
      },
    });

    const p1DoneEv = waitForEvent(p1Socket, 'TEAM_COMPLETED');
    const adminDoneEv = waitForEvent(adminSocket, 'TEAM_COMPLETED');
    const p3NoDone = ensureNoEvent(p3Socket, 'TEAM_COMPLETED');

    const cap2Res = await requestJson(baseUrl, `/api/capture/${game.id}`, {
      method: 'POST',
      headers: p1.headers,
      body: { encounterId: gpsQ2.json.encounter.id, captureRequestId: 'p9-cap-2' },
    });
    assert.strictEqual(cap2Res.status, 200);
    assert.strictEqual(cap2Res.json.completed, true);

    const [d1, da] = await Promise.all([p1DoneEv, adminDoneEv, p3NoDone]);
    assert.strictEqual(d1.teamStatus, 'COMPLETED');
    assert.strictEqual(da.teamId, tAlpha.id);

    // Reconnect p2 and verify REST state recovery matches authoritative COMPLETED state
    const p2Reconnected = track(
      await connectClient(baseUrl, {
        extraHeaders: { cookie: `${cookieName}=${p2.token}` },
      })
    );
    assert.strictEqual((await emitWithAck(p2Reconnected, 'join_game', game.id)).ok, true);
    assert.strictEqual(
      (await emitWithAck(p2Reconnected, 'join_team', { gameId: game.id, teamId: tAlpha.id })).ok,
      true
    );
    const recoveredState = await requestJson(baseUrl, `/api/gameplay/${game.id}/state`, {
      headers: p2.headers,
    });
    assert.strictEqual(recoveredState.status, 200);
    assert.strictEqual(recoveredState.json.state.team.status, 'COMPLETED');
    assert.strictEqual(recoveredState.json.state.progress.completedCount, 2);

    // Pause notification test
    const p1PauseEv = waitForEvent(p1Socket, 'GAME_STATUS_CHANGED');
    await requestJson(baseUrl, `/api/games/${game.id}/pause`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.strictEqual((await p1PauseEv).status, 'PAUSED');
    console.log('[PASS] 13, 15, 17, 18. Team completion, disconnect, reconnect recovery, and game pause notifications verified.');

    // =========================================================================
    // PHASE 9 REMEDIATION — ACTIVE SOCKET EVICTION & MULTI-TAB TESTS (1-15)
    // =========================================================================
    const { emitTeamOnlyEvent, emitGameEvent } = require('./socketRegistry');

    const evictGame = (
      await requestJson(baseUrl, '/api/games', {
        method: 'POST',
        headers: adminHeaders,
        body: {
          name: 'Eviction Arena',
          gameDate: '2026-12-30',
          registrationDeadline: '2026-12-28',
          startTime: '14:00',
          maxTeams: 2,
          maxPlayersPerTeam: 4,
          questionsPerTeam: 1,
          duration: 60,
        },
      })
    ).json.game;
    await requestJson(baseUrl, `/api/games/${evictGame.id}/open-registration`, {
      method: 'POST',
      headers: adminHeaders,
    });
    await requestJson(baseUrl, `/api/games/${otherGame.id}/open-registration`, {
      method: 'POST',
      headers: adminHeaders,
    });

    // p1 & p2 in evictTeam (evictGame); p2 also in otherTeam (otherGame) for unrelated-game isolation
    const evictTeamCreate = await requestJson(baseUrl, '/api/teams', {
      method: 'POST',
      headers: p1.headers,
      body: { roomCode: evictGame.roomCode, teamName: 'Evict Squad' },
    });
    assert.strictEqual(evictTeamCreate.status, 201);
    const evictTeam = evictTeamCreate.json.team;
    assert.strictEqual(
      (
        await requestJson(baseUrl, '/api/teams/join', {
          method: 'POST',
          headers: p2.headers,
          body: { teamCode: evictTeam.teamCode, joinCode: evictTeamCreate.json.joinCode },
        })
      ).status,
      200
    );

    const otherTeamCreate = await requestJson(baseUrl, '/api/teams', {
      method: 'POST',
      headers: p2.headers,
      body: { roomCode: otherGame.roomCode, teamName: 'Other Arena Team' },
    });
    assert.strictEqual(otherTeamCreate.status, 201);
    const otherTeam = otherTeamCreate.json.team;

    // 1 & 2. p2 connects from TWO browser-like socket clients (multi-tab) and joins rooms
    const tab1 = track(
      await connectClient(baseUrl, {
        extraHeaders: { cookie: `${cookieName}=${p2.token}` },
      })
    );
    const tab2 = track(
      await connectClient(baseUrl, {
        extraHeaders: { cookie: `${cookieName}=${p2.token}` },
      })
    );
    assert.strictEqual((await emitWithAck(p1Socket, 'join_game', evictGame.id)).ok, true);
    assert.strictEqual((await emitWithAck(p1Socket, 'join_team', { gameId: evictGame.id, teamId: evictTeam.id })).ok, true);

    assert.strictEqual((await emitWithAck(tab1, 'join_game', evictGame.id)).ok, true);
    assert.strictEqual((await emitWithAck(tab1, 'join_team', { gameId: evictGame.id, teamId: evictTeam.id })).ok, true);
    assert.strictEqual((await emitWithAck(tab1, 'join_game', otherGame.id)).ok, true);
    assert.strictEqual((await emitWithAck(tab1, 'join_team', { gameId: otherGame.id, teamId: otherTeam.id })).ok, true);

    assert.strictEqual((await emitWithAck(tab2, 'join_game', evictGame.id)).ok, true);
    assert.strictEqual((await emitWithAck(tab2, 'join_team', { gameId: evictGame.id, teamId: evictTeam.id })).ok, true);

    // 10 & 11. Failed removal (404 non-member) & ActivityLog failure (500) must NOT evict sockets
    assert.strictEqual(
      (
        await requestJson(
          baseUrl,
          `/api/games/${evictGame.id}/teams/${evictTeam.id}/members/${p3.user.id}`,
          { method: 'DELETE', headers: adminHeaders }
        )
      ).status,
      404
    );
    const origAppendLogEvict = ActivityLog.appendLog;
    try {
      ActivityLog.appendLog = async () => {
        throw new Error('Simulated ActivityLog failure on adminRemovePlayer');
      };
      const failRemove = await requestJson(
        baseUrl,
        `/api/games/${evictGame.id}/teams/${evictTeam.id}/members/${p2.user.id}`,
        { method: 'DELETE', headers: adminHeaders }
      );
      assert.strictEqual(failRemove.status, 500);
    } finally {
      ActivityLog.appendLog = origAppendLogEvict;
    }

    // Verify tab1 & tab2 still receive team events after failed removal
    const tab1StillIn = waitForEvent(tab1, 'TEAM_PROGRESS_UPDATED');
    const tab2StillIn = waitForEvent(tab2, 'TEAM_PROGRESS_UPDATED');
    emitTeamOnlyEvent(evictTeam.id, evictGame.id, 'TEAM_PROGRESS_UPDATED', {
      teamId: evictTeam.id,
      probe: 'pre-evict',
    });
    await Promise.all([tab1StillIn, tab2StillIn]);

    // 3, 4, 5, 6, 7, 9, 13, 15. Admin removes p2 -> both tabs evicted from evictTeam & evictGame, otherGame unaffected
    const rmRes = await requestJson(
      baseUrl,
      `/api/games/${evictGame.id}/teams/${evictTeam.id}/members/${p2.user.id}`,
      { method: 'DELETE', headers: adminHeaders }
    );
    assert.strictEqual(rmRes.status, 200);
    assert.ok(tab1.connected && tab2.connected, 'Sockets must remain connected after room eviction');

    const p1ReceivesAfterEvict = waitForEvent(p1Socket, 'TEAM_PROGRESS_UPDATED');
    const tab1NoTeamEv = ensureNoEvent(tab1, 'TEAM_PROGRESS_UPDATED');
    const tab2NoTeamEv = ensureNoEvent(tab2, 'TEAM_PROGRESS_UPDATED');
    const tab1NoGameEv = ensureNoEvent(tab1, 'GAME_STATUS_CHANGED');
    const tab2NoGameEv = ensureNoEvent(tab2, 'GAME_STATUS_CHANGED');

    emitTeamOnlyEvent(evictTeam.id, evictGame.id, 'TEAM_PROGRESS_UPDATED', {
      teamId: evictTeam.id,
      probe: 'post-evict',
    });
    emitGameEvent(evictGame.id, 'GAME_STATUS_CHANGED', {
      gameId: evictGame.id,
      status: 'PAUSED',
    });

    const [p1Got] = await Promise.all([
      p1ReceivesAfterEvict,
      tab1NoTeamEv,
      tab2NoTeamEv,
      tab1NoGameEv,
      tab2NoGameEv,
    ]);
    assert.strictEqual(p1Got.probe, 'post-evict');

    // Removed player cannot rejoin evictTeam or evictGame
    assert.strictEqual(
      (await emitWithAck(tab1, 'join_team', { gameId: evictGame.id, teamId: evictTeam.id })).ok,
      false
    );
    assert.strictEqual((await emitWithAck(tab2, 'join_game', evictGame.id)).ok, false);

    // 15. Unrelated game (otherGame) membership remains unaffected
    const tab1OtherGameEv = waitForEvent(tab1, 'GAME_STATUS_CHANGED');
    emitGameEvent(otherGame.id, 'GAME_STATUS_CHANGED', {
      gameId: otherGame.id,
      status: 'ACTIVE',
    });
    assert.strictEqual((await tab1OtherGameEv).gameId, otherGame.id);

    // 14. Re-adding p2 allows fresh authorized room access
    const reAddRes = await requestJson(
      baseUrl,
      `/api/games/${evictGame.id}/teams/${evictTeam.id}/members`,
      {
        method: 'POST',
        headers: adminHeaders,
        body: { userId: p2.user.id },
      }
    );
    assert.strictEqual(reAddRes.status, 200);
    assert.strictEqual((await emitWithAck(tab1, 'join_game', evictGame.id)).ok, true);
    assert.strictEqual(
      (await emitWithAck(tab1, 'join_team', { gameId: evictGame.id, teamId: evictTeam.id })).ok,
      true
    );
    assert.strictEqual(
      (await emitWithAck(tab2, 'join_team', { gameId: evictGame.id, teamId: evictTeam.id })).ok,
      true
    );

    // 12. Voluntary leaveTeam immediately evicts both tabs
    const leaveRes = await requestJson(baseUrl, `/api/teams/${evictTeam.id}/leave`, {
      method: 'POST',
      headers: p2.headers,
    });
    assert.strictEqual(leaveRes.status, 200);

    const p1AfterLeave = waitForEvent(p1Socket, 'ANIMAL_CAPTURED');
    const tab1NoLeaveEv = ensureNoEvent(tab1, 'ANIMAL_CAPTURED');
    const tab2NoLeaveEv = ensureNoEvent(tab2, 'ANIMAL_CAPTURED');
    emitTeamOnlyEvent(evictTeam.id, evictGame.id, 'ANIMAL_CAPTURED', {
      teamId: evictTeam.id,
      probe: 'after-voluntary-leave',
    });
    const [p1CapGot] = await Promise.all([p1AfterLeave, tab1NoLeaveEv, tab2NoLeaveEv]);
    assert.strictEqual(p1CapGot.probe, 'after-voluntary-leave');
    console.log('[PASS] Active socket eviction & multi-tab revocation (1-15) verified.');

    console.log('--- All Phase 9 Multiplayer Synchronization tests passed! ---');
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
  console.error('Multiplayer verification failed:', err);
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase().catch(() => {});
    await mongoose.disconnect().catch(() => {});
  }
  process.exit(1);
});
