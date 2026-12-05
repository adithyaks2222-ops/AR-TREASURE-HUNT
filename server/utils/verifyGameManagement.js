require('dotenv').config();

const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');

const { app } = require('../index');
const User = require('../models/User');
const Game = require('../models/Game');
const ActivityLog = require('../models/ActivityLog');
const { createInitialAdmin } = require('./createAdmin');
const { getAuthConfig } = require('./authConfig');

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

const requestJson = async (baseUrl, path, { method = 'GET', body, headers = {} } = {}) => {
  const res = await fetch(`${baseUrl}${path}`, {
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

  const setCookies =
    typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];

  return { status: res.status, json, setCookies };
};

const startServer = (expressApp) =>
  new Promise((resolve) => {
    const srv = http.createServer(expressApp);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      resolve({ server: srv, baseUrl: `http://127.0.0.1:${port}` });
    });
  });

const closeServer = (srv) =>
  new Promise((resolve) => {
    srv.close(() => resolve());
  });

const run = async () => {
  console.log('--- Phase 4: Admin Dashboard & Game Management Verification ---');

  await mongoose.connect(TEST_MONGO_URI, { serverSelectionTimeoutMS: 5000 });
  assert.strictEqual(mongoose.connection.name, 'ar_treasure_hunt_test');
  await mongoose.connection.dropDatabase();
  await Promise.all([User.syncIndexes(), Game.syncIndexes(), ActivityLog.syncIndexes()]);

  const { cookieName, csrfCookieName } = getAuthConfig();
  const { server, baseUrl } = await startServer(app);

  try {
    // Setup admin & player accounts
    await createInitialAdmin({
      name: 'Game Admin',
      email: 'admin@hunt.test',
      password: 'AdminPassword123',
    });

    const adminLogin = await requestJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@hunt.test', password: 'AdminPassword123' },
    });
    assert.strictEqual(adminLogin.status, 200);
    const adminCookies = extractCookieMap(adminLogin.setCookies);
    const adminHeaders = {
      Cookie: `${cookieName}=${adminCookies[cookieName]}; ${csrfCookieName}=${adminCookies[csrfCookieName]}`,
      'X-CSRF-Token': adminCookies[csrfCookieName],
    };

    const playerReg = await requestJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Normal Player',
        email: 'player@hunt.test',
        password: 'PlayerPassword123',
      },
    });
    assert.strictEqual(playerReg.status, 201);
    const playerCookies = extractCookieMap(playerReg.setCookies);
    const playerHeaders = {
      Cookie: `${cookieName}=${playerCookies[cookieName]}; ${csrfCookieName}=${playerCookies[csrfCookieName]}`,
      'X-CSRF-Token': playerCookies[csrfCookieName],
    };

    // 16 & 17. Unauthenticated & PLAYER access blocked
    const unauthRes = await requestJson(baseUrl, '/api/games');
    assert.strictEqual(unauthRes.status, 401);

    const playerListRes = await requestJson(baseUrl, '/api/games', { headers: playerHeaders });
    assert.strictEqual(playerListRes.status, 403);

    const playerCreateRes = await requestJson(baseUrl, '/api/games', {
      method: 'POST',
      headers: playerHeaders,
      body: { name: 'Blocked' },
    });
    assert.strictEqual(playerCreateRes.status, 403);

    const playerStatsRes = await requestJson(baseUrl, '/api/games/stats', {
      headers: playerHeaders,
    });
    assert.strictEqual(playerStatsRes.status, 403);
    console.log('[PASS] 16,17. Unauthenticated (401) and PLAYER (403) requests rejected.');

    // 13. Invalid game data rejected
    const badDataRes = await requestJson(baseUrl, '/api/games', {
      method: 'POST',
      headers: adminHeaders,
      body: {
        name: 'Invalid Deadline Game',
        gameDate: '2026-12-10',
        registrationDeadline: '2026-12-20',
        startTime: '09:30',
        maxTeams: 10,
        maxPlayersPerTeam: 4,
        questionsPerTeam: 5,
        duration: 60,
      },
    });
    assert.strictEqual(badDataRes.status, 400);

    const badStatusCreate = await requestJson(baseUrl, '/api/games', {
      method: 'POST',
      headers: adminHeaders,
      body: {
        name: 'Force Active',
        gameDate: '2026-12-20',
        registrationDeadline: '2026-12-10',
        startTime: '09:30',
        maxTeams: 10,
        maxPlayersPerTeam: 4,
        questionsPerTeam: 5,
        duration: 60,
        status: 'ACTIVE',
      },
    });
    assert.strictEqual(badStatusCreate.status, 400);

    const nonStringDescCreate = await requestJson(baseUrl, '/api/games', {
      method: 'POST',
      headers: adminHeaders,
      body: {
        name: 'Bad Description Type',
        description: { bad: true },
        gameDate: '2026-12-20',
        registrationDeadline: '2026-12-10',
        startTime: '09:30',
        maxTeams: 10,
        maxPlayersPerTeam: 4,
        questionsPerTeam: 5,
        duration: 60,
      },
    });
    assert.strictEqual(nonStringDescCreate.status, 400);
    console.log('[PASS] 13. Invalid game data, non-string description, and ACTIVE status rejected.');

    // 1, 2, 3. Create game + server-generated unique gameId & roomCode (ignoring client-supplied)
    const createRes1 = await requestJson(baseUrl, '/api/games', {
      method: 'POST',
      headers: adminHeaders,
      body: {
        gameId: 'FAKE-CLIENT-ID',
        roomCode: 'FAKE-CODE',
        name: 'Winter Expedition',
        description: 'Campus-wide AR hunt',
        gameDate: '2026-12-25',
        startTime: '10:00',
        registrationDeadline: '2026-12-20',
        maxTeams: 12,
        maxPlayersPerTeam: 4,
        questionsPerTeam: 6,
        duration: 90,
      },
    });
    assert.strictEqual(createRes1.status, 201);
    const game1 = createRes1.json.game;
    assert.ok(/^GAME-\d{4}-\d{3,}$/.test(game1.gameId), `Unexpected gameId: ${game1.gameId}`);
    assert.ok(/^ROOM-[A-Z0-9]{6}$/.test(game1.roomCode), `Unexpected roomCode: ${game1.roomCode}`);
    assert.notStrictEqual(game1.gameId, 'FAKE-CLIENT-ID');
    assert.notStrictEqual(game1.roomCode, 'FAKE-CODE');
    assert.strictEqual(game1.status, 'DRAFT');

    // 12. Second game receives distinct identifiers & duplicate DB insert rejected
    const createRes2 = await requestJson(baseUrl, '/api/games', {
      method: 'POST',
      headers: adminHeaders,
      body: {
        name: 'Second Expedition',
        gameDate: '2026-12-28',
        startTime: '14:00',
        registrationDeadline: '2026-12-22',
        maxTeams: 8,
        maxPlayersPerTeam: 3,
        questionsPerTeam: 4,
        duration: 60,
      },
    });
    assert.strictEqual(createRes2.status, 201);
    const game2 = createRes2.json.game;
    assert.notStrictEqual(game1.gameId, game2.gameId);
    assert.notStrictEqual(game1.roomCode, game2.roomCode);

    let dupRoomRejected = false;
    try {
      await Game.create({
        gameId: game1.gameId,
        name: 'Dup',
        roomCode: game1.roomCode,
        admin: new mongoose.Types.ObjectId(),
      });
    } catch (err) {
      dupRoomRejected = err.code === 11000;
    }
    assert.strictEqual(dupRoomRejected, true);
    console.log('[PASS] 1,2,3,12. Games created with unique server-generated IDs & room codes.');

    // 4 & 5. List games (with search/filter) & get game details + 14. Invalid ObjectId
    const listRes = await requestJson(baseUrl, '/api/games?search=Winter&status=DRAFT', {
      headers: adminHeaders,
    });
    assert.strictEqual(listRes.status, 200);
    assert.strictEqual(listRes.json.games.length, 1);
    assert.strictEqual(listRes.json.games[0].id, game1.id);

    const detailRes = await requestJson(baseUrl, `/api/games/${game1.id}`, {
      headers: adminHeaders,
    });
    assert.strictEqual(detailRes.status, 200);
    assert.strictEqual(detailRes.json.game.name, 'Winter Expedition');

    const badIdRes = await requestJson(baseUrl, '/api/games/not-a-valid-object-id', {
      headers: adminHeaders,
    });
    assert.strictEqual(badIdRes.status, 400);

    const missingId = new mongoose.Types.ObjectId();
    const notFoundGetRes = await requestJson(baseUrl, `/api/games/${missingId}`, {
      headers: adminHeaders,
    });
    assert.strictEqual(notFoundGetRes.status, 404);
    console.log('[PASS] 4,5,14. Listing, filtering, details, 404, and invalid ObjectId handling passed.');

    // 6. Update editable DRAFT game & reject status bypass via PUT
    const updateRes = await requestJson(baseUrl, `/api/games/${game1.id}`, {
      method: 'PUT',
      headers: adminHeaders,
      body: { name: 'Winter Expedition Updated', maxTeams: 16 },
    });
    assert.strictEqual(updateRes.status, 200);
    assert.strictEqual(updateRes.json.game.name, 'Winter Expedition Updated');
    assert.strictEqual(updateRes.json.game.maxTeams, 16);

    const bypassStatusPut = await requestJson(baseUrl, `/api/games/${game1.id}`, {
      method: 'PUT',
      headers: adminHeaders,
      body: { status: 'ACTIVE' },
    });
    assert.strictEqual(bypassStatusPut.status, 400);
    console.log('[PASS] 6. DRAFT game updated and generic PUT status bypass rejected.');

    // 15. Invalid status transition rejected (DRAFT -> start)
    const invalidStart = await requestJson(baseUrl, `/api/games/${game1.id}/start`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.strictEqual(invalidStart.status, 400);
    console.log('[PASS] 15. Invalid status transition (DRAFT -> ACTIVE) rejected.');

    // 7, 8, 9, 10, 18, 19. Lifecycle: DRAFT -> REGISTRATION -> READY -> ACTIVE -> PAUSED -> ACTIVE -> COMPLETED
    const openReg = await requestJson(baseUrl, `/api/games/${game1.id}/open-registration`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.strictEqual(openReg.status, 200);
    assert.strictEqual(openReg.json.game.status, 'REGISTRATION');

    // REGISTRATION partial-edit rules: name/maxTeams allowed, maxPlayersPerTeam/gameDate/non-string description rejected
    const regAllowedEdit = await requestJson(baseUrl, `/api/games/${game1.id}`, {
      method: 'PUT',
      headers: adminHeaders,
      body: { name: 'Winter Expedition Reg', maxTeams: 18 },
    });
    assert.strictEqual(regAllowedEdit.status, 200);
    assert.strictEqual(regAllowedEdit.json.game.maxTeams, 18);

    const regLockedEdit = await requestJson(baseUrl, `/api/games/${game1.id}`, {
      method: 'PUT',
      headers: adminHeaders,
      body: { maxPlayersPerTeam: 8 },
    });
    assert.strictEqual(regLockedEdit.status, 400);

    const regBadDescEdit = await requestJson(baseUrl, `/api/games/${game1.id}`, {
      method: 'PUT',
      headers: adminHeaders,
      body: { description: 12345 },
    });
    assert.strictEqual(regBadDescEdit.status, 400);

    const readyRes = await requestJson(baseUrl, `/api/games/${game1.id}/ready`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.strictEqual(readyRes.status, 200);
    assert.strictEqual(readyRes.json.game.status, 'READY');

    // READY edit lock
    const editReadyRes = await requestJson(baseUrl, `/api/games/${game1.id}`, {
      method: 'PUT',
      headers: adminHeaders,
      body: { name: 'Locked In Ready' },
    });
    assert.strictEqual(editReadyRes.status, 400);

    const startRes = await requestJson(baseUrl, `/api/games/${game1.id}/start`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.strictEqual(startRes.status, 200);
    assert.strictEqual(startRes.json.game.status, 'ACTIVE');
    assert.ok(startRes.json.game.startedAt);

    // 18. ACTIVE game cannot have core configuration modified
    const editActiveRes = await requestJson(baseUrl, `/api/games/${game1.id}`, {
      method: 'PUT',
      headers: adminHeaders,
      body: { maxTeams: 99 },
    });
    assert.strictEqual(editActiveRes.status, 400);

    const pauseRes = await requestJson(baseUrl, `/api/games/${game1.id}/pause`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.strictEqual(pauseRes.status, 200);
    assert.strictEqual(pauseRes.json.game.status, 'PAUSED');

    // PAUSED edit lock
    const editPausedRes = await requestJson(baseUrl, `/api/games/${game1.id}`, {
      method: 'PUT',
      headers: adminHeaders,
      body: { description: 'Locked In Paused' },
    });
    assert.strictEqual(editPausedRes.status, 400);

    const resumeRes = await requestJson(baseUrl, `/api/games/${game1.id}/resume`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.strictEqual(resumeRes.status, 200);
    assert.strictEqual(resumeRes.json.game.status, 'ACTIVE');

    const completeRes = await requestJson(baseUrl, `/api/games/${game1.id}/complete`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.strictEqual(completeRes.status, 200);
    assert.strictEqual(completeRes.json.game.status, 'COMPLETED');

    // 19. COMPLETED game cannot be modified
    const editCompletedRes = await requestJson(baseUrl, `/api/games/${game1.id}`, {
      method: 'PUT',
      headers: adminHeaders,
      body: { name: 'Should Fail' },
    });
    assert.strictEqual(editCompletedRes.status, 400);
    console.log('[PASS] 7,8,9,10,18,19. Full lifecycle & editing locks verified.');

    // 11. Cancel eligible game (game2)
    const cancelRes = await requestJson(baseUrl, `/api/games/${game2.id}/cancel`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.strictEqual(cancelRes.status, 200);
    assert.strictEqual(cancelRes.json.game.status, 'CANCELLED');
    console.log('[PASS] 11. Eligible game cancelled.');

    // 20. Activity logs generated for administrative operations
    const activityRes1 = await requestJson(baseUrl, `/api/games/${game1.id}/activity`, {
      headers: adminHeaders,
    });
    assert.strictEqual(activityRes1.status, 200);
    const eventTypes1 = activityRes1.json.logs.map((l) => l.eventType);
    for (const expected of [
      'GAME_CREATED',
      'GAME_UPDATED',
      'GAME_STARTED',
      'GAME_PAUSED',
      'GAME_RESUMED',
      'GAME_COMPLETED',
    ]) {
      assert.ok(eventTypes1.includes(expected), `Missing ActivityLog event: ${expected}`);
    }

    const activityRes2 = await requestJson(baseUrl, `/api/games/${game2.id}/activity`, {
      headers: adminHeaders,
    });
    assert.ok(activityRes2.json.logs.some((l) => l.eventType === 'GAME_CANCELLED'));

    // Dashboard stats endpoint
    const statsRes = await requestJson(baseUrl, '/api/games/stats', { headers: adminHeaders });
    assert.strictEqual(statsRes.status, 200);
    assert.strictEqual(statsRes.json.stats.totalGames, 2);
    assert.strictEqual(statsRes.json.stats.totalPlayers, 1);
    console.log('[PASS] 20. Activity logs & dashboard stats verified.');

    // 21. Concurrent game creation & pagination
    const concurrentCreates = await Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        requestJson(baseUrl, '/api/games', {
          method: 'POST',
          headers: adminHeaders,
          body: {
            name: `Concurrent Hunt ${idx + 1}`,
            gameDate: '2026-12-30',
            registrationDeadline: '2026-12-24',
            startTime: '11:00',
            maxTeams: 6,
            maxPlayersPerTeam: 4,
            questionsPerTeam: 5,
            duration: 60,
          },
        })
      )
    );
    for (const r of concurrentCreates) {
      assert.strictEqual(r.status, 201, `Concurrent create failed: ${JSON.stringify(r.json)}`);
    }
    const createdIds = concurrentCreates.map((r) => r.json.game.gameId);
    const createdCodes = concurrentCreates.map((r) => r.json.game.roomCode);
    assert.strictEqual(new Set(createdIds).size, 5);
    assert.strictEqual(new Set(createdCodes).size, 5);

    const page1 = await requestJson(baseUrl, '/api/games?page=1&limit=2', {
      headers: adminHeaders,
    });
    const page2 = await requestJson(baseUrl, '/api/games?page=2&limit=2', {
      headers: adminHeaders,
    });
    assert.strictEqual(page1.status, 200);
    assert.strictEqual(page2.status, 200);
    assert.strictEqual(page1.json.games.length, 2);
    assert.strictEqual(page2.json.games.length, 2);
    assert.strictEqual(page1.json.pagination.total, 7);
    assert.strictEqual(page1.json.pagination.totalPages, 4);
    assert.notStrictEqual(page1.json.games[0].id, page2.json.games[0].id);
    console.log('[PASS] 21. Concurrent game creation (5x) & pagination verified.');

    // 22. Concurrent lifecycle transitions on an ACTIVE game (pause vs complete)
    const raceGame = concurrentCreates[0].json.game;
    await requestJson(baseUrl, `/api/games/${raceGame.id}/open-registration`, {
      method: 'POST',
      headers: adminHeaders,
    });
    await requestJson(baseUrl, `/api/games/${raceGame.id}/ready`, {
      method: 'POST',
      headers: adminHeaders,
    });
    await requestJson(baseUrl, `/api/games/${raceGame.id}/start`, {
      method: 'POST',
      headers: adminHeaders,
    });

    const [racePause, raceComplete] = await Promise.all([
      requestJson(baseUrl, `/api/games/${raceGame.id}/pause`, {
        method: 'POST',
        headers: adminHeaders,
      }),
      requestJson(baseUrl, `/api/games/${raceGame.id}/complete`, {
        method: 'POST',
        headers: adminHeaders,
      }),
    ]);

    const raceStatuses = [racePause.status, raceComplete.status].sort((a, b) => a - b);
    assert.deepStrictEqual(
      raceStatuses,
      [200, 409],
      `Expected one 200 and one 409, got ${JSON.stringify(raceStatuses)}`
    );

    const winningStatus = racePause.status === 200 ? 'PAUSED' : 'COMPLETED';
    const winningEvent = racePause.status === 200 ? 'GAME_PAUSED' : 'GAME_COMPLETED';
    const losingEvent = racePause.status === 200 ? 'GAME_COMPLETED' : 'GAME_PAUSED';

    const finalRaceGame = await Game.findById(raceGame.id).lean();
    assert.strictEqual(finalRaceGame.status, winningStatus);

    const raceLogs = await ActivityLog.find({ game: raceGame.id }).lean();
    const raceEventTypes = raceLogs.map((l) => l.eventType);
    assert.strictEqual(
      raceEventTypes.filter((e) => e === winningEvent).length,
      1,
      `Expected exactly 1 ${winningEvent} log`
    );
    assert.strictEqual(
      raceEventTypes.includes(losingEvent),
      false,
      `Unexpected ${losingEvent} log for losing concurrent transition`
    );
    console.log('[PASS] 22. Concurrent lifecycle race (pause vs complete -> 200 + 409) verified.');

    console.log('--- All Phase 4 Game Management tests passed! ---');
  } finally {
    await closeServer(server);
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
};

run().catch(async (err) => {
  console.error('Game management verification failed:', err);
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase().catch(() => {});
    await mongoose.disconnect().catch(() => {});
  }
  process.exit(1);
});
