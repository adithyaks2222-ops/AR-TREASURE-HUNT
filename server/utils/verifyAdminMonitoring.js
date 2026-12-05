require('dotenv').config();

const assert = require('assert');
const http = require('http');
const path = require('path');
const mongoose = require('mongoose');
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

const requestRaw = async (baseUrl, reqPath, { method = 'GET', body, headers = {} } = {}) => {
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
    json = null;
  }

  return {
    status: res.status,
    text,
    json,
    contentType: res.headers.get('content-type') || '',
    contentDisposition: res.headers.get('content-disposition') || '',
    setCookies:
      typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [],
  };
};

const registerAndGetAuth = async (baseUrl, name, email, cookieName, csrfCookieName) => {
  const res = await requestRaw(baseUrl, '/api/auth/register', {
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

const connectClient = (baseUrl, token, cookieName) =>
  new Promise((resolve, reject) => {
    const socket = ioClient(baseUrl, {
      transports: ['websocket'],
      reconnection: false,
      timeout: 3000,
      extraHeaders: { cookie: `${cookieName}=${token}` },
    });
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', (err) => {
      socket.close();
      reject(err);
    });
  });

const emitWithAck = (socket, event, payload) =>
  new Promise((resolve) => socket.emit(event, payload, (ack) => resolve(ack)));

const waitForEvent = (socket, eventName, timeoutMs = 2000) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(eventName, handler);
      reject(new Error(`Timed out waiting for ${eventName}`));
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
  console.log('--- Phase 10: Admin Monitoring, Leaderboard & Reports Verification ---');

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

  const { cookieName, csrfCookieName } = getAuthConfig();
  const httpServer = http.createServer(app);
  const io = new Server(httpServer, { cors: { origin: true, credentials: true } });
  registerSocketServer(io);

  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const openSockets = [];

  try {
    await seedAnimals();
    await createInitialAdmin({
      name: 'Phase10 Admin',
      email: 'p10admin@hunt.test',
      password: 'AdminPassword123',
    });

    const adminLogin = await requestRaw(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'p10admin@hunt.test', password: 'AdminPassword123' },
    });
    const adminCookies = extractCookieMap(adminLogin.setCookies);
    const adminToken = adminCookies[cookieName];
    const adminHeaders = {
      Cookie: `${cookieName}=${adminToken}; ${csrfCookieName}=${adminCookies[csrfCookieName]}`,
      'X-CSRF-Token': adminCookies[csrfCookieName],
    };

    const p1 = await registerAndGetAuth(
      baseUrl,
      'P10 Alpha',
      'p10a@hunt.test',
      cookieName,
      csrfCookieName
    );
    const p2 = await registerAndGetAuth(
      baseUrl,
      'P10 Beta',
      'p10b@hunt.test',
      cookieName,
      csrfCookieName
    );
    const p3 = await registerAndGetAuth(
      baseUrl,
      'P10 Gamma',
      'p10g@hunt.test',
      cookieName,
      csrfCookieName
    );

    const emptyGame = (
      await requestRaw(baseUrl, '/api/games', {
        method: 'POST',
        headers: adminHeaders,
        body: {
          name: 'Empty Monitoring Game',
          gameDate: '2026-12-30',
          registrationDeadline: '2026-12-28',
          startTime: '09:00',
          maxTeams: 2,
          maxPlayersPerTeam: 4,
          questionsPerTeam: 1,
          duration: 60,
        },
      })
    ).json.game;

    const game = (
      await requestRaw(baseUrl, '/api/games', {
        method: 'POST',
        headers: adminHeaders,
        body: {
          name: 'Phase 10 Arena',
          gameDate: '2026-12-30',
          registrationDeadline: '2026-12-28',
          startTime: '10:00',
          maxTeams: 3,
          maxPlayersPerTeam: 4,
          questionsPerTeam: 2,
          duration: 60,
        },
      })
    ).json.game;

    // 1. Authorization & Empty Game Handling
    assert.strictEqual(
      (await requestRaw(baseUrl, `/api/games/${game.id}/monitoring/stats`)).status,
      401
    );
    assert.strictEqual(
      (await requestRaw(baseUrl, `/api/games/${game.id}/monitoring/stats`, { headers: p1.headers }))
        .status,
      403
    );
    assert.strictEqual(
      (
        await requestRaw(baseUrl, `/api/games/${game.id}/monitoring/reports/teams.csv`, {
          headers: p1.headers,
        })
      ).status,
      403
    );
    assert.strictEqual(
      (
        await requestRaw(
          baseUrl,
          `/api/games/${new mongoose.Types.ObjectId()}/monitoring/stats`,
          { headers: adminHeaders }
        )
      ).status,
      404
    );

    const emptyStats = await requestRaw(
      baseUrl,
      `/api/games/${emptyGame.id}/monitoring/stats`,
      { headers: adminHeaders }
    );
    assert.strictEqual(emptyStats.status, 200);
    assert.strictEqual(emptyStats.json.stats.totalRegisteredTeams, 0);
    assert.strictEqual(emptyStats.json.stats.overallCompletionPercentage, 0);

    const emptyCsv = await requestRaw(
      baseUrl,
      `/api/games/${emptyGame.id}/monitoring/reports/captures.csv`,
      { headers: adminHeaders }
    );
    assert.strictEqual(emptyCsv.status, 200);
    assert.ok(emptyCsv.contentType.includes('text/csv'));
    assert.ok(emptyCsv.text.includes('Team Name'));
    console.log('[PASS] Authorization, cross-game rejection, and empty game stats/CSV verified.');

    // Seed 6 questions (3 chains of 2) and approve allocation
    const loc = await Location.create({
      name: 'Monitor Plaza',
      latitude: 12.9716,
      longitude: 77.5946,
      allowedRadiusMeters: 25,
      maximumAccuracyMeters: 30,
      status: 'ACTIVE',
    });
    const markers = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        Marker.create({
          name: `P10 Marker ${i + 1}`,
          identifier: `MK_P10_${i + 1}`,
          referenceImagePath: `/uploads/p10m${i + 1}.jpg`,
          mindTargetPath: `/uploads/p10m${i + 1}.mind`,
          location: loc._id,
        })
      )
    );
    const qIds = [];
    for (let i = 0; i < 6; i += 1) {
      const qRes = await requestRaw(baseUrl, `/api/games/${game.id}/questions`, {
        method: 'POST',
        headers: adminHeaders,
        body: {
          title: `Monitor Clue ${i + 1}`,
          questionText: `Find clue ${i + 1}`,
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
      [4, 5],
    ]) {
      await requestRaw(baseUrl, `/api/games/${game.id}/questions/${qIds[f]}`, {
        method: 'PUT',
        headers: adminHeaders,
        body: { nextQuestion: qIds[t] },
      });
    }
    const alloc = (
      await requestRaw(baseUrl, `/api/games/${game.id}/allocations/generate`, {
        method: 'POST',
        headers: adminHeaders,
        body: {},
      })
    ).json.allocation;
    await requestRaw(baseUrl, `/api/games/${game.id}/allocations/${alloc.id}/approve`, {
      method: 'POST',
      headers: adminHeaders,
    });
    await requestRaw(baseUrl, `/api/games/${game.id}/open-registration`, {
      method: 'POST',
      headers: adminHeaders,
    });

    // Create 3 teams (one with formula-injection-style name '=CMD|calc!' to verify CSV escaping)
    const t1 = (
      await requestRaw(baseUrl, '/api/teams', {
        method: 'POST',
        headers: p1.headers,
        body: { roomCode: game.roomCode, teamName: '=CMD|calc!' },
      })
    ).json.team;
    const t2 = (
      await requestRaw(baseUrl, '/api/teams', {
        method: 'POST',
        headers: p2.headers,
        body: { roomCode: game.roomCode, teamName: 'Beta Blazers' },
      })
    ).json.team;
    const t3 = (
      await requestRaw(baseUrl, '/api/teams', {
        method: 'POST',
        headers: p3.headers,
        body: { roomCode: game.roomCode, teamName: 'Gamma Rangers' },
      })
    ).json.team;

    for (const [team, hdrs] of [
      [t1, p1.headers],
      [t2, p2.headers],
      [t3, p3.headers],
    ]) {
      await requestRaw(baseUrl, `/api/teams/${team.id}/animal`, {
        method: 'POST',
        headers: hdrs,
        body: { autoAssign: true },
      });
      await requestRaw(baseUrl, `/api/teams/${team.id}/complete`, {
        method: 'POST',
        headers: hdrs,
      });
    }

    await requestRaw(baseUrl, `/api/games/${game.id}/ready`, {
      method: 'POST',
      headers: adminHeaders,
    });
    await requestRaw(baseUrl, `/api/games/${game.id}/start`, {
      method: 'POST',
      headers: adminHeaders,
    });

    // Setup Socket.IO clients: authorized admin + Team 3 player (must NOT see Team 1 admin/team events)
    const adminSocket = await connectClient(baseUrl, adminToken, cookieName);
    const p3Socket = await connectClient(baseUrl, p3.token, cookieName);
    openSockets.push(adminSocket, p3Socket);

    assert.strictEqual((await emitWithAck(adminSocket, 'join_game', game.id)).ok, true);
    assert.strictEqual((await emitWithAck(adminSocket, 'join_admin_room', game.id)).ok, true);
    assert.strictEqual((await emitWithAck(p3Socket, 'join_game', game.id)).ok, true);
    assert.strictEqual(
      (await emitWithAck(p3Socket, 'join_team', { gameId: game.id, teamId: t3.id })).ok,
      true
    );
    assert.strictEqual((await emitWithAck(p3Socket, 'join_admin_room', game.id)).ok, false);

    // Helper to capture current clue for a player
    const captureCurrentClue = async (hdrs, reqId) => {
      const gps = await requestRaw(baseUrl, `/api/gps/${game.id}/validate`, {
        method: 'POST',
        headers: hdrs,
        body: { latitude: loc.latitude, longitude: loc.longitude, accuracy: 8 },
      });
      assert.strictEqual(gps.status, 200, `GPS failed: ${JSON.stringify(gps.json)}`);
      if (gps.json.encounter.status === 'GPS_VALIDATED') {
        assert.ok(gps.json.encounter?.markerAuthToken, `Missing token: ${JSON.stringify(gps.json)}`);
        const rec = await requestRaw(baseUrl, `/api/ar/${game.id}/recognize`, {
          method: 'POST',
          headers: hdrs,
          body: {
            markerAuthToken: gps.json.encounter.markerAuthToken,
            encounterId: gps.json.encounter.id,
          },
        });
        assert.strictEqual(rec.status, 200, `Recog failed: ${JSON.stringify(rec.json)}`);
      }
      const cap = await requestRaw(baseUrl, `/api/capture/${game.id}`, {
        method: 'POST',
        headers: hdrs,
        body: { encounterId: gps.json.encounter.id, captureRequestId: reqId },
      });
      assert.strictEqual(cap.status, 200);
      return cap.json;
    };

    // Failed capture emits zero admin events
    const gpsT1Fail = await requestRaw(baseUrl, `/api/gps/${game.id}/validate`, {
      method: 'POST',
      headers: p1.headers,
      body: { latitude: loc.latitude, longitude: loc.longitude, accuracy: 8 },
    });
    await requestRaw(baseUrl, `/api/ar/${game.id}/recognize`, {
      method: 'POST',
      headers: p1.headers,
      body: {
        markerAuthToken: gpsT1Fail.json.encounter.markerAuthToken,
        encounterId: gpsT1Fail.json.encounter.id,
      },
    });
    const origAppendLog = ActivityLog.appendLog;
    try {
      ActivityLog.appendLog = async () => {
        throw new Error('Simulated log error');
      };
      const noAdminCap = ensureNoEvent(adminSocket, 'ADMIN_ANIMAL_CAPTURED');
      const noAdminProg = ensureNoEvent(adminSocket, 'ADMIN_TEAM_PROGRESS_UPDATED');
      const failCap = await requestRaw(baseUrl, `/api/capture/${game.id}`, {
        method: 'POST',
        headers: p1.headers,
        body: { encounterId: gpsT1Fail.json.encounter.id, captureRequestId: 'p10-fail' },
      });
      assert.strictEqual(failCap.status, 500);
      await Promise.all([noAdminCap, noAdminProg]);
    } finally {
      ActivityLog.appendLog = origAppendLog;
    }

    // Complete Team 2 first (earlier completedAt), then complete Team 1 (later completedAt), and advance Team 3 by 1 clue
    const adminCapEv = waitForEvent(adminSocket, 'ADMIN_ANIMAL_CAPTURED');
    const adminProgEv = waitForEvent(adminSocket, 'ADMIN_TEAM_PROGRESS_UPDATED');
    const p3NoAdminCap = ensureNoEvent(p3Socket, 'ADMIN_ANIMAL_CAPTURED');
    const p3NoTeamOnly = ensureNoEvent(p3Socket, 'TEAM_PROGRESS_UPDATED');

    await captureCurrentClue(p2.headers, 'p10-t2-q1');
    await Promise.all([adminCapEv, adminProgEv, p3NoAdminCap, p3NoTeamOnly]);

    const adminDoneEv = waitForEvent(adminSocket, 'TEAM_COMPLETED');
    await captureCurrentClue(p2.headers, 'p10-t2-q2');
    assert.strictEqual((await adminDoneEv).teamId, t2.id);

    await new Promise((r) => setTimeout(r, 25));
    await captureCurrentClue(p1.headers, 'p10-t1-q1');
    await captureCurrentClue(p1.headers, 'p10-t1-q2');

    await captureCurrentClue(p3.headers, 'p10-t3-q1');
    console.log('[PASS] Live Socket.IO admin monitoring, isolation, and failure suppression verified.');

    // Verify Stats
    const statsRes = await requestRaw(baseUrl, `/api/games/${game.id}/monitoring/stats`, {
      headers: adminHeaders,
    });
    assert.strictEqual(statsRes.status, 200);
    assert.strictEqual(statsRes.json.stats.totalRegisteredTeams, 3);
    assert.strictEqual(statsRes.json.stats.totalRegisteredPlayers, 3);
    assert.strictEqual(statsRes.json.stats.teamsCompleted, 2);
    assert.strictEqual(statsRes.json.stats.teamsPlaying, 1);
    assert.strictEqual(statsRes.json.stats.teamsNotStarted, 0);
    assert.strictEqual(statsRes.json.stats.totalSuccessfulCaptures, 5);
    assert.strictEqual(statsRes.json.stats.totalCompletedQuestions, 5);
    assert.strictEqual(statsRes.json.stats.overallCompletionPercentage, 83);
    console.log('[PASS] Backend statistics verified.');

    // Verify Team Monitoring Table (search, filter, sort, pagination, no hashes)
    const teamsSearch = await requestRaw(
      baseUrl,
      `/api/games/${game.id}/monitoring/teams?search=Beta&status=COMPLETED&page=1&limit=5`,
      { headers: adminHeaders }
    );
    assert.strictEqual(teamsSearch.status, 200);
    assert.strictEqual(teamsSearch.json.teams.length, 1);
    assert.strictEqual(teamsSearch.json.teams[0].name, 'Beta Blazers');
    assert.strictEqual(teamsSearch.json.teams[0].joinCodeHash, undefined);
    console.log('[PASS] Team monitoring search, status filter, pagination, and sanitization verified.');

    // Verify Leaderboard ranking: Beta Blazers (#1, earlier completedAt) -> =CMD|calc! (#2) -> Gamma Rangers (#3, incomplete)
    const lbRes = await requestRaw(baseUrl, `/api/games/${game.id}/monitoring/leaderboard`, {
      headers: adminHeaders,
    });
    assert.strictEqual(lbRes.status, 200);
    const lb = lbRes.json.leaderboard;
    assert.strictEqual(lb.length, 3);
    assert.strictEqual(lb[0].teamId, t2.id);
    assert.strictEqual(lb[0].rank, 1);
    assert.strictEqual(lb[1].teamId, t1.id);
    assert.strictEqual(lb[1].rank, 2);
    assert.strictEqual(lb[2].teamId, t3.id);
    assert.strictEqual(lb[2].rank, 3);
    console.log('[PASS] Leaderboard ranking & deterministic ordering verified.');

    // Verify Activity Logs (filtering, pagination, newest-first, cross-game team rejected)
    const logsRes = await requestRaw(
      baseUrl,
      `/api/games/${game.id}/monitoring/logs?teamId=${t2.id}&eventType=FINAL_TREASURE_COMPLETED&page=1&limit=5`,
      { headers: adminHeaders }
    );
    assert.strictEqual(logsRes.status, 200);
    assert.strictEqual(logsRes.json.logs.length, 1);
    assert.strictEqual(logsRes.json.logs[0].details.passwordHash, undefined);

    const crossGameLogs = await requestRaw(
      baseUrl,
      `/api/games/${emptyGame.id}/monitoring/logs?teamId=${t2.id}`,
      { headers: adminHeaders }
    );
    assert.strictEqual(crossGameLogs.status, 404);
    console.log('[PASS] Activity logs filtering, pagination, and cross-game scoping verified.');

    // Verify CSV Reports & Formula Injection Prevention
    const teamsCsv = await requestRaw(
      baseUrl,
      `/api/games/${game.id}/monitoring/reports/teams.csv`,
      { headers: adminHeaders }
    );
    assert.strictEqual(teamsCsv.status, 200);
    assert.ok(teamsCsv.contentDisposition.includes('team-performance.csv'));
    assert.ok(teamsCsv.text.includes(`"'=CMD|calc!"`), 'CSV formula injection must be neutralized');

    const capturesCsv = await requestRaw(
      baseUrl,
      `/api/games/${game.id}/monitoring/reports/captures.csv`,
      { headers: adminHeaders }
    );
    assert.strictEqual(capturesCsv.status, 200);
    assert.ok(capturesCsv.text.includes('VALIDATED'));

    const summaryCsv = await requestRaw(
      baseUrl,
      `/api/games/${game.id}/monitoring/reports/summary.csv`,
      { headers: adminHeaders }
    );
    assert.strictEqual(summaryCsv.status, 200);
    assert.ok(summaryCsv.text.includes('83%'));
    console.log('[PASS] CSV exports & formula-injection neutralization verified.');

    console.log('--- All Phase 10 Admin Monitoring, Leaderboard & Reports tests passed! ---');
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
  console.error('Admin monitoring verification failed:', err);
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase().catch(() => {});
    await mongoose.disconnect().catch(() => {});
  }
  process.exit(1);
});
