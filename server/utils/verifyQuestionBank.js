require('dotenv').config();

const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');

const { app } = require('../index');
const User = require('../models/User');
const Game = require('../models/Game');
const Marker = require('../models/Marker');
const Location = require('../models/Location');
const Question = require('../models/Question');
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
  console.log('--- Phase 5: Question Bank Verification ---');

  await mongoose.connect(TEST_MONGO_URI, { serverSelectionTimeoutMS: 5000 });
  assert.strictEqual(mongoose.connection.name, 'ar_treasure_hunt_test');
  await mongoose.connection.dropDatabase();
  await Promise.all([
    User.syncIndexes(),
    Game.syncIndexes(),
    Marker.syncIndexes(),
    Location.syncIndexes(),
    Question.syncIndexes(),
    ActivityLog.syncIndexes(),
  ]);

  const { cookieName, csrfCookieName } = getAuthConfig();
  const { server, baseUrl } = await startServer(app);

  try {
    await createInitialAdmin({
      name: 'QB Admin',
      email: 'qbadmin@hunt.test',
      password: 'AdminPassword123',
    });

    const adminLogin = await requestJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'qbadmin@hunt.test', password: 'AdminPassword123' },
    });
    const adminCookies = extractCookieMap(adminLogin.setCookies);
    const adminHeaders = {
      Cookie: `${cookieName}=${adminCookies[cookieName]}; ${csrfCookieName}=${adminCookies[csrfCookieName]}`,
      'X-CSRF-Token': adminCookies[csrfCookieName],
    };
    const adminNoCsrfHeaders = {
      Cookie: `${cookieName}=${adminCookies[cookieName]}; ${csrfCookieName}=${adminCookies[csrfCookieName]}`,
    };

    const playerReg = await requestJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        name: 'QB Player',
        email: 'qbplayer@hunt.test',
        password: 'PlayerPassword123',
      },
    });
    const playerCookies = extractCookieMap(playerReg.setCookies);
    const playerHeaders = {
      Cookie: `${cookieName}=${playerCookies[cookieName]}; ${csrfCookieName}=${playerCookies[csrfCookieName]}`,
      'X-CSRF-Token': playerCookies[csrfCookieName],
    };

    // Create 2 games
    const game1Res = await requestJson(baseUrl, '/api/games', {
      method: 'POST',
      headers: adminHeaders,
      body: {
        name: 'Question Bank Hunt 1',
        gameDate: '2026-12-25',
        registrationDeadline: '2026-12-20',
        startTime: '10:00',
        maxTeams: 2,
        maxPlayersPerTeam: 4,
        questionsPerTeam: 2,
        duration: 60,
      },
    });
    const game1 = game1Res.json.game;

    const game2Res = await requestJson(baseUrl, '/api/games', {
      method: 'POST',
      headers: adminHeaders,
      body: {
        name: 'Question Bank Hunt 2',
        gameDate: '2026-12-26',
        registrationDeadline: '2026-12-21',
        startTime: '10:00',
        maxTeams: 2,
        maxPlayersPerTeam: 4,
        questionsPerTeam: 2,
        duration: 60,
      },
    });
    const game2 = game2Res.json.game;

    // Seed reusable markers & a location
    const baseLoc = await Location.create({
      name: 'Main Gate',
      latitude: 12.9716,
      longitude: 77.5946,
      allowedRadiusMeters: 25,
    });
    const marker1 = await Marker.create({
      name: 'Gate Plaque',
      identifier: 'MK_GATE_01',
      referenceImagePath: '/uploads/gate.jpg',
      mindTargetPath: '/uploads/gate.mind',
      location: baseLoc._id,
    });
    const marker2 = await Marker.create({
      name: 'Library Statue',
      identifier: 'MK_LIB_02',
      referenceImagePath: '/uploads/lib.jpg',
      mindTargetPath: '/uploads/lib.mind',
      location: baseLoc._id,
    });
    const marker3 = await Marker.create({
      name: 'Garden Sundial',
      identifier: 'MK_SUN_03',
      referenceImagePath: '/uploads/sun.jpg',
      mindTargetPath: '/uploads/sun.mind',
      location: baseLoc._id,
    });

    // 1. Authorization & CSRF checks
    assert.strictEqual(
      (await requestJson(baseUrl, `/api/games/${game1.id}/questions`)).status,
      401
    );
    assert.strictEqual(
      (await requestJson(baseUrl, `/api/games/${game1.id}/questions`, { headers: playerHeaders }))
        .status,
      403
    );
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/games/${game1.id}/questions`, {
          method: 'POST',
          headers: adminNoCsrfHeaders,
          body: {},
        })
      ).status,
      403
    );
    console.log('[PASS] Auth (401/403) and CSRF (403) enforced on question endpoints.');

    // 2. Invalid question data, GPS, marker, location
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/games/${game1.id}/questions`, {
          method: 'POST',
          headers: adminHeaders,
          body: { title: '', questionText: 'Q', correctAnswer: 'A', markerId: marker1._id },
        })
      ).status,
      400
    );
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/games/${game1.id}/questions`, {
          method: 'POST',
          headers: adminHeaders,
          body: {
            title: 'Bad Lat',
            questionText: 'Q',
            correctAnswer: 'A',
            markerId: marker1._id,
            latitude: 95,
            longitude: 77,
            allowedRadiusMeters: 25,
          },
        })
      ).status,
      400
    );
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/games/${game1.id}/questions`, {
          method: 'POST',
          headers: adminHeaders,
          body: {
            title: 'Bad Radius',
            questionText: 'Q',
            correctAnswer: 'A',
            markerId: marker1._id,
            latitude: 12,
            longitude: 77,
            allowedRadiusMeters: 0,
          },
        })
      ).status,
      400
    );
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/games/${game1.id}/questions`, {
          method: 'POST',
          headers: adminHeaders,
          body: {
            title: 'Bad Marker',
            questionText: 'Q',
            correctAnswer: 'A',
            markerId: new mongoose.Types.ObjectId(),
            locationId: baseLoc._id,
          },
        })
      ).status,
      400
    );
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/games/${game1.id}/questions`, {
          method: 'POST',
          headers: adminHeaders,
          body: {
            title: 'Bad Location',
            questionText: 'Q',
            correctAnswer: 'A',
            markerId: marker1._id,
            locationId: new mongoose.Types.ObjectId(),
          },
        })
      ).status,
      400
    );
    console.log('[PASS] Invalid data, GPS bounds, marker, and location references rejected.');

    // 3. Create Q1 (inline GPS) & Q2 (existing location)
    const q1Res = await requestJson(baseUrl, `/api/games/${game1.id}/questions`, {
      method: 'POST',
      headers: adminHeaders,
      body: {
        title: 'First Clue',
        questionText: 'What year is engraved on the gate?',
        correctAnswer: '1924',
        difficulty: 'EASY',
        markerId: marker1._id,
        locationName: 'North Gate',
        latitude: 12.972,
        longitude: 77.595,
        allowedRadiusMeters: 30,
      },
    });
    assert.strictEqual(q1Res.status, 201);
    const q1 = q1Res.json.question;
    assert.strictEqual(q1.questionId, 'Q001');
    assert.strictEqual(q1.answerHash, undefined);

    // Duplicate marker in same game rejected (409)
    const dupMarkerRes = await requestJson(baseUrl, `/api/games/${game1.id}/questions`, {
      method: 'POST',
      headers: adminHeaders,
      body: {
        title: 'Dup Marker',
        questionText: 'Same marker',
        correctAnswer: 'Ans',
        markerId: marker1._id,
        locationId: baseLoc._id,
      },
    });
    assert.strictEqual(dupMarkerRes.status, 409);

    // Same marker CAN be reused in game2!
    const qGame2Res = await requestJson(baseUrl, `/api/games/${game2.id}/questions`, {
      method: 'POST',
      headers: adminHeaders,
      body: {
        title: 'Other Game Clue',
        questionText: 'Reused marker in game 2',
        correctAnswer: 'Ans',
        markerId: marker1._id,
        locationId: baseLoc._id,
      },
    });
    assert.strictEqual(qGame2Res.status, 201);
    const qGame2 = qGame2Res.json.question;

    // Create Q2 in game1
    const q2Res = await requestJson(baseUrl, `/api/games/${game1.id}/questions`, {
      method: 'POST',
      headers: adminHeaders,
      body: {
        title: 'Second Clue',
        questionText: 'Count the pillars at the library.',
        correctAnswer: 'Twelve',
        difficulty: 'HARD',
        markerId: marker2._id,
        locationId: baseLoc._id,
      },
    });
    assert.strictEqual(q2Res.status, 201);
    const q2 = q2Res.json.question;
    assert.strictEqual(q2.questionId, 'Q002');
    console.log('[PASS] Question creation, answerHash omission, and game-scoped marker reuse passed.');

    // 4. Retrieval, search, filtering, cross-game isolation
    const listRes = await requestJson(
      baseUrl,
      `/api/games/${game1.id}/questions?search=Library&difficulty=HARD&status=ACTIVE`,
      { headers: adminHeaders }
    );
    assert.strictEqual(listRes.status, 200);
    assert.strictEqual(listRes.json.questions.length, 1);
    assert.strictEqual(listRes.json.questions[0].id, q2.id);

    const crossGameGet = await requestJson(
      baseUrl,
      `/api/games/${game1.id}/questions/${qGame2.id}`,
      { headers: adminHeaders }
    );
    assert.strictEqual(crossGameGet.status, 404);
    console.log('[PASS] Listing, search/filters, and cross-game isolation passed.');

    // 5. Progression validation: self-reference, cross-game, cyclic, inactive
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/games/${game1.id}/questions/${q1.id}`, {
          method: 'PUT',
          headers: adminHeaders,
          body: { nextQuestion: q1.id },
        })
      ).status,
      400
    );

    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/games/${game1.id}/questions/${q1.id}`, {
          method: 'PUT',
          headers: adminHeaders,
          body: { nextQuestion: qGame2.id },
        })
      ).status,
      400
    );

    // Valid Q1 -> Q2
    const linkRes = await requestJson(baseUrl, `/api/games/${game1.id}/questions/${q1.id}`, {
      method: 'PUT',
      headers: adminHeaders,
      body: { nextQuestion: q2.id },
    });
    assert.strictEqual(linkRes.status, 200);
    assert.strictEqual(linkRes.json.question.nextQuestion.id, q2.id);

    // Cycle Q2 -> Q1 rejected
    const cycleRes = await requestJson(baseUrl, `/api/games/${game1.id}/questions/${q2.id}`, {
      method: 'PUT',
      headers: adminHeaders,
      body: { nextQuestion: q1.id },
    });
    assert.strictEqual(cycleRes.status, 400);

    // Create inactive Q3 and verify Q2 -> Q3 rejected
    const q3Res = await requestJson(baseUrl, `/api/games/${game1.id}/questions`, {
      method: 'POST',
      headers: adminHeaders,
      body: {
        title: 'Inactive Clue',
        questionText: 'Dormant clue',
        correctAnswer: 'Hidden',
        markerId: marker3._id,
        locationId: baseLoc._id,
        status: 'INACTIVE',
      },
    });
    const q3 = q3Res.json.question;
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/games/${game1.id}/questions/${q2.id}`, {
          method: 'PUT',
          headers: adminHeaders,
          body: { nextQuestion: q3.id },
        })
      ).status,
      400
    );
    console.log('[PASS] Self-ref, cross-game, cycle, and inactive progression rejections passed.');

    // 6. Progression integrity on deactivation (cannot deactivate Q2 while Q1 -> Q2 is ACTIVE)
    const blockedDeactRes = await requestJson(
      baseUrl,
      `/api/games/${game1.id}/questions/${q2.id}/status`,
      {
        method: 'PATCH',
        headers: adminHeaders,
        body: { status: 'INACTIVE' },
      }
    );
    assert.strictEqual(blockedDeactRes.status, 409);

    // 7. Activate / Deactivate & ActivityLog check
    const actRes = await requestJson(
      baseUrl,
      `/api/games/${game1.id}/questions/${q3.id}/status`,
      {
        method: 'PATCH',
        headers: adminHeaders,
        body: { status: 'ACTIVE' },
      }
    );
    assert.strictEqual(actRes.status, 200);
    assert.strictEqual(actRes.json.question.status, 'ACTIVE');

    const deactRes = await requestJson(
      baseUrl,
      `/api/games/${game1.id}/questions/${q3.id}/status`,
      {
        method: 'PATCH',
        headers: adminHeaders,
        body: { status: 'INACTIVE' },
      }
    );
    assert.strictEqual(deactRes.status, 200);
    assert.strictEqual(deactRes.json.question.status, 'INACTIVE');

    const logs = await ActivityLog.find({ game: game1.id }).lean();
    const events = logs.map((l) => l.eventType);
    for (const ev of [
      'QUESTION_CREATED',
      'QUESTION_UPDATED',
      'QUESTION_ACTIVATED',
      'QUESTION_DEACTIVATED',
    ]) {
      assert.ok(events.includes(ev), `Missing ActivityLog event: ${ev}`);
    }
    console.log('[PASS] Question activation/deactivation & ActivityLog events verified.');
    console.log('--- All Phase 5 Question Bank tests passed! ---');
  } finally {
    await closeServer(server);
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
};

run().catch(async (err) => {
  console.error('Question Bank verification failed:', err);
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase().catch(() => {});
    await mongoose.disconnect().catch(() => {});
  }
  process.exit(1);
});
