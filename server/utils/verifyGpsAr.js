require('dotenv').config();

const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');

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
    json = { raw: text };
  }

  return {
    status: res.status,
    json,
    setCookies:
      typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [],
  };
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
  new Promise((resolve, reject) => {
    srv.close((err) => (err ? reject(err) : resolve()));
  });

const registerAndGetHeaders = async (baseUrl, name, email, cookieName, csrfCookieName) => {
  const res = await requestJson(baseUrl, '/api/auth/register', {
    method: 'POST',
    body: { name, email, password: 'PlayerPassword123' },
  });
  assert.strictEqual(res.status, 201);
  const cookies = extractCookieMap(res.setCookies);
  return {
    user: res.json.user,
    headers: {
      Cookie: `${cookieName}=${cookies[cookieName]}; ${csrfCookieName}=${cookies[csrfCookieName]}`,
      'X-CSRF-Token': cookies[csrfCookieName],
    },
  };
};

const run = async () => {
  console.log('--- Phase 8: GPS, MindAR & Capture Engine Verification ---');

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
  const { server, baseUrl } = await startServer(app);

  try {
    await seedAnimals();
    await createInitialAdmin({
      name: 'Phase8 Admin',
      email: 'p8admin@hunt.test',
      password: 'AdminPassword123',
    });

    const adminLogin = await requestJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'p8admin@hunt.test', password: 'AdminPassword123' },
    });
    const adminCookies = extractCookieMap(adminLogin.setCookies);
    const adminHeaders = {
      Cookie: `${cookieName}=${adminCookies[cookieName]}; ${csrfCookieName}=${adminCookies[csrfCookieName]}`,
      'X-CSRF-Token': adminCookies[csrfCookieName],
    };

    const p1 = await registerAndGetHeaders(
      baseUrl,
      'P8 Alpha One',
      'p8a1@hunt.test',
      cookieName,
      csrfCookieName
    );
    const p2 = await registerAndGetHeaders(
      baseUrl,
      'P8 Alpha Two',
      'p8a2@hunt.test',
      cookieName,
      csrfCookieName
    );
    const p3 = await registerAndGetHeaders(
      baseUrl,
      'P8 Beta One',
      'p8b1@hunt.test',
      cookieName,
      csrfCookieName
    );
    const outsider = await registerAndGetHeaders(
      baseUrl,
      'P8 Outsider',
      'p8out@hunt.test',
      cookieName,
      csrfCookieName
    );

    const game = (
      await requestJson(baseUrl, '/api/games', {
        method: 'POST',
        headers: adminHeaders,
        body: {
          name: 'Phase 8 Field Expedition',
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
          name: 'Other Game',
          gameDate: '2026-12-30',
          registrationDeadline: '2026-12-28',
          startTime: '12:00',
          maxTeams: 2,
          maxPlayersPerTeam: 4,
          questionsPerTeam: 1,
          duration: 60,
        },
      })
    ).json.game;

    const loc1 = await Location.create({
      name: 'Main Quad',
      latitude: 12.9716,
      longitude: 77.5946,
      allowedRadiusMeters: 25,
      maximumAccuracyMeters: 30,
      status: 'ACTIVE',
    });
    const loc2 = await Location.create({
      name: 'Library Lawn',
      latitude: 12.9816,
      longitude: 77.6046,
      allowedRadiusMeters: 25,
      maximumAccuracyMeters: 30,
      status: 'ACTIVE',
    });

    const markers = await Promise.all([
      Marker.create({
        name: 'Quad Marker 1',
        identifier: 'MK_P8_1',
        referenceImagePath: '/uploads/p8m1.jpg',
        mindTargetPath: '/uploads/p8m1.mind',
        location: loc1._id,
      }),
      Marker.create({
        name: 'Quad Marker 2',
        identifier: 'MK_P8_2',
        referenceImagePath: '/uploads/p8m2.jpg',
        mindTargetPath: '/uploads/p8m2.mind',
        location: loc1._id,
      }),
      Marker.create({
        name: 'Lawn Marker 3',
        identifier: 'MK_P8_3',
        referenceImagePath: '/uploads/p8m3.jpg',
        mindTargetPath: '/uploads/p8m3.mind',
        location: loc2._id,
      }),
      Marker.create({
        name: 'Lawn Marker 4',
        identifier: 'MK_P8_4',
        referenceImagePath: '/uploads/p8m4.jpg',
        mindTargetPath: '/uploads/p8m4.mind',
        location: loc2._id,
      }),
    ]);

    const qIds = [];
    for (let i = 0; i < 4; i += 1) {
      const qRes = await requestJson(baseUrl, `/api/games/${game.id}/questions`, {
        method: 'POST',
        headers: adminHeaders,
        body: {
          title: `Field Clue ${i + 1}`,
          questionText: `Find marker ${i + 1}`,
          correctAnswer: `Ans${i + 1}`,
          difficulty: 'EASY',
          markerId: markers[i]._id,
          locationId: i < 2 ? loc1._id : loc2._id,
        },
      });
      assert.strictEqual(qRes.status, 201);
      qIds.push(qRes.json.question.id);
    }

    for (const [fromIdx, toIdx] of [
      [0, 1],
      [2, 3],
    ]) {
      assert.strictEqual(
        (
          await requestJson(baseUrl, `/api/games/${game.id}/questions/${qIds[fromIdx]}`, {
            method: 'PUT',
            headers: adminHeaders,
            body: { nextQuestion: qIds[toIdx] },
          })
        ).status,
        200
      );
    }

    const genAlloc = (
      await requestJson(baseUrl, `/api/games/${game.id}/allocations/generate`, {
        method: 'POST',
        headers: adminHeaders,
        body: {},
      })
    ).json.allocation;
    assert.strictEqual(
      (
        await requestJson(
          baseUrl,
          `/api/games/${game.id}/allocations/${genAlloc.id}/approve`,
          { method: 'POST', headers: adminHeaders }
        )
      ).status,
      200
    );
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/games/${game.id}/open-registration`, {
          method: 'POST',
          headers: adminHeaders,
        })
      ).status,
      200
    );

    // Team Alpha (p1 + p2), Team Beta (p3)
    const tAlphaCreate = await requestJson(baseUrl, '/api/teams', {
      method: 'POST',
      headers: p1.headers,
      body: { roomCode: game.roomCode, teamName: 'Alpha AR' },
    });
    const tAlpha = tAlphaCreate.json.team;
    await requestJson(baseUrl, '/api/teams/join', {
      method: 'POST',
      headers: p2.headers,
      body: { teamCode: tAlpha.teamCode, joinCode: tAlphaCreate.json.joinCode },
    });
    await requestJson(baseUrl, `/api/teams/${tAlpha.id}/animal`, {
      method: 'POST',
      headers: p1.headers,
      body: { autoAssign: true },
    });
    const tAlphaComplete = await requestJson(baseUrl, `/api/teams/${tAlpha.id}/complete`, {
      method: 'POST',
      headers: p1.headers,
    });
    assert.strictEqual(tAlphaComplete.status, 200);

    const tBetaCreate = await requestJson(baseUrl, '/api/teams', {
      method: 'POST',
      headers: p3.headers,
      body: { roomCode: game.roomCode, teamName: 'Beta AR' },
    });
    const tBeta = tBetaCreate.json.team;
    await requestJson(baseUrl, `/api/teams/${tBeta.id}/animal`, {
      method: 'POST',
      headers: p3.headers,
      body: { autoAssign: true },
    });
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/teams/${tBeta.id}/complete`, {
          method: 'POST',
          headers: p3.headers,
        })
      ).status,
      200
    );

    await requestJson(baseUrl, `/api/games/${game.id}/ready`, {
      method: 'POST',
      headers: adminHeaders,
    });
    await requestJson(baseUrl, `/api/games/${game.id}/start`, {
      method: 'POST',
      headers: adminHeaders,
    });

    // Resolve Alpha's and Beta's assigned routes & questions
    const alphaRoute = await Route.findById(tAlphaComplete.json.team.assignedRoute.id).lean();
    const betaTeamDoc = await Team.findById(tBeta.id).lean();
    const betaRoute = await Route.findById(betaTeamDoc.assignedRoute).lean();
    const alphaQ1 = await Question.findById(alphaRoute.questions[0]).lean();
    const alphaQ2 = await Question.findById(alphaRoute.questions[1]).lean();
    const betaQ1 = await Question.findById(betaRoute.questions[0]).lean();
    const alphaLoc = await Location.findById(alphaQ1.location).lean();
    const alphaMarker1 = await Marker.findById(alphaQ1.marker).lean();
    const alphaMarker2 = await Marker.findById(alphaQ2.marker).lean();
    const betaMarker1 = await Marker.findById(betaQ1.marker).lean();

    // =========================================================================
    // GPS TESTS (1-12)
    // =========================================================================

    // 9. Unauthenticated player
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/gps/${game.id}/validate`, {
          method: 'POST',
          body: { latitude: alphaLoc.latitude, longitude: alphaLoc.longitude, accuracy: 10 },
        })
      ).status,
      401
    );

    // 10. Non-team member
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/gps/${game.id}/validate`, {
          method: 'POST',
          headers: outsider.headers,
          body: { latitude: alphaLoc.latitude, longitude: alphaLoc.longitude, accuracy: 10 },
        })
      ).status,
      403
    );

    // 3, 4, 5, 6. Invalid lat, lng, accuracy, missing coords
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/gps/${game.id}/validate`, {
          method: 'POST',
          headers: p1.headers,
          body: { latitude: 120, longitude: alphaLoc.longitude, accuracy: 10 },
        })
      ).status,
      400
    );
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/gps/${game.id}/validate`, {
          method: 'POST',
          headers: p1.headers,
          body: { latitude: alphaLoc.latitude, longitude: -200, accuracy: 10 },
        })
      ).status,
      400
    );
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/gps/${game.id}/validate`, {
          method: 'POST',
          headers: p1.headers,
          body: { latitude: alphaLoc.latitude, longitude: alphaLoc.longitude, accuracy: 0 },
        })
      ).status,
      400
    );
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/gps/${game.id}/validate`, {
          method: 'POST',
          headers: p1.headers,
          body: { accuracy: 10 },
        })
      ).status,
      400
    );

    // 5b. Accuracy exceeds maximumAccuracyMeters -> valid: false
    const lowAccRes = await requestJson(baseUrl, `/api/gps/${game.id}/validate`, {
      method: 'POST',
      headers: p1.headers,
      body: { latitude: alphaLoc.latitude, longitude: alphaLoc.longitude, accuracy: 85 },
    });
    assert.strictEqual(lowAccRes.status, 200);
    assert.strictEqual(lowAccRes.json.valid, false);
    assert.strictEqual(lowAccRes.json.reason, 'ACCURACY_INSUFFICIENT');

    // 2. Outside permitted radius
    const farRes = await requestJson(baseUrl, `/api/gps/${game.id}/validate`, {
      method: 'POST',
      headers: p1.headers,
      body: {
        latitude: alphaLoc.latitude + 0.01,
        longitude: alphaLoc.longitude + 0.01,
        accuracy: 10,
      },
    });
    assert.strictEqual(farRes.status, 200);
    assert.strictEqual(farRes.json.valid, false);
    assert.strictEqual(farRes.json.reason, 'OUTSIDE_RADIUS');

    // 8. Wrong current question
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/gps/${game.id}/validate`, {
          method: 'POST',
          headers: p1.headers,
          body: {
            latitude: alphaLoc.latitude,
            longitude: alphaLoc.longitude,
            accuracy: 10,
            questionId: String(alphaQ2._id),
          },
        })
      ).status,
      400
    );

    // 7. Inactive location
    await Location.updateOne({ _id: alphaLoc._id }, { $set: { status: 'INACTIVE' } });
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/gps/${game.id}/validate`, {
          method: 'POST',
          headers: p1.headers,
          body: { latitude: alphaLoc.latitude, longitude: alphaLoc.longitude, accuracy: 10 },
        })
      ).status,
      409
    );
    await Location.updateOne({ _id: alphaLoc._id }, { $set: { status: 'ACTIVE' } });

    // 11. Paused game
    await requestJson(baseUrl, `/api/games/${game.id}/pause`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/gps/${game.id}/validate`, {
          method: 'POST',
          headers: p1.headers,
          body: { latitude: alphaLoc.latitude, longitude: alphaLoc.longitude, accuracy: 10 },
        })
      ).status,
      409
    );
    await requestJson(baseUrl, `/api/games/${game.id}/resume`, {
      method: 'POST',
      headers: adminHeaders,
    });

    // 20. Marker recognition without GPS authorization
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/ar/${game.id}/recognize`, {
          method: 'POST',
          headers: p1.headers,
          body: { markerIdentifier: alphaMarker1.identifier },
        })
      ).status,
      400
    );

    // 1 & 22. Valid GPS validation + reuse without duplicate open encounters
    const gpsOk1 = await requestJson(baseUrl, `/api/gps/${game.id}/validate`, {
      method: 'POST',
      headers: p1.headers,
      body: { latitude: alphaLoc.latitude, longitude: alphaLoc.longitude, accuracy: 8 },
    });
    assert.strictEqual(gpsOk1.status, 200);
    assert.strictEqual(gpsOk1.json.valid, true);
    assert.ok(gpsOk1.json.encounter.markerAuthToken);
    const enc1Id = gpsOk1.json.encounter.id;

    const gpsOk2 = await requestJson(baseUrl, `/api/gps/${game.id}/validate`, {
      method: 'POST',
      headers: p1.headers,
      body: { latitude: alphaLoc.latitude, longitude: alphaLoc.longitude, accuracy: 7 },
    });
    assert.strictEqual(gpsOk2.status, 200);
    assert.strictEqual(gpsOk2.json.encounter.id, enc1Id);
    const enc1Token = gpsOk2.json.encounter.markerAuthToken;
    assert.ok(enc1Token);
    console.log('[PASS] GPS 1-11 & 22 verified.');

    // =========================================================================
    // AR TESTS (12-21) & MARKER TOKEN AUTHORIZATION
    // =========================================================================

    // Verify internal marker.id is absent from ordinary gameplay state
    const stateCheck = await requestJson(baseUrl, `/api/gameplay/${game.id}/state`, {
      headers: p1.headers,
    });
    assert.strictEqual(stateCheck.status, 200);
    assert.strictEqual(stateCheck.json.state.currentQuestion.marker.id, undefined);

    // Forged markerAuthToken rejected (403)
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/ar/${game.id}/recognize`, {
          method: 'POST',
          headers: p1.headers,
          body: { markerAuthToken: 'forged-token-value', encounterId: enc1Id },
        })
      ).status,
      403
    );

    // Token from another team rejected (404/403)
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/ar/${game.id}/recognize`, {
          method: 'POST',
          headers: p3.headers,
          body: { markerAuthToken: enc1Token, encounterId: enc1Id },
        })
      ).status,
      404
    );

    // 14. Incorrect (unknown) marker
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/ar/${game.id}/recognize`, {
          method: 'POST',
          headers: p1.headers,
          body: {
            markerAuthToken: enc1Token,
            markerIdentifier: 'MK_UNKNOWN',
            encounterId: enc1Id,
          },
        })
      ).status,
      404
    );

    // 15. Marker from another question (Q2)
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/ar/${game.id}/recognize`, {
          method: 'POST',
          headers: p1.headers,
          body: {
            markerAuthToken: enc1Token,
            markerIdentifier: alphaMarker2.identifier,
            encounterId: enc1Id,
          },
        })
      ).status,
      403
    );

    // 16. Inactive marker
    await Marker.updateOne({ _id: alphaMarker1._id }, { $set: { status: 'INACTIVE' } });
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/ar/${game.id}/recognize`, {
          method: 'POST',
          headers: p1.headers,
          body: {
            markerAuthToken: enc1Token,
            markerIdentifier: alphaMarker1.identifier,
            encounterId: enc1Id,
          },
        })
      ).status,
      409
    );
    await Marker.updateOne({ _id: alphaMarker1._id }, { $set: { status: 'ACTIVE' } });

    // 17. Marker from another location
    const otherLoc =
      String(alphaMarker1.location) === String(loc1._id) ? loc2._id : loc1._id;
    await Marker.updateOne({ _id: alphaMarker1._id }, { $set: { location: otherLoc } });
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/ar/${game.id}/recognize`, {
          method: 'POST',
          headers: p1.headers,
          body: {
            markerAuthToken: enc1Token,
            markerIdentifier: alphaMarker1.identifier,
            encounterId: enc1Id,
          },
        })
      ).status,
      409
    );
    await Marker.updateOne({ _id: alphaMarker1._id }, { $set: { location: alphaQ1.location } });

    // 18 & 19. Wrong team / wrong game
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/ar/${game.id}/encounter/${enc1Id}`, {
          headers: p3.headers,
        })
      ).status,
      404
    );
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/ar/${otherGame.id}/recognize`, {
          method: 'POST',
          headers: p1.headers,
          body: { markerAuthToken: enc1Token, encounterId: enc1Id },
        })
      ).status,
      409
    );

    // 12 & 21. Expired encounter rejected on recognize & capture
    await Encounter.updateOne(
      { _id: enc1Id },
      { $set: { expiresAt: new Date(Date.now() - 5000) } }
    );
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/ar/${game.id}/recognize`, {
          method: 'POST',
          headers: p1.headers,
          body: { markerAuthToken: enc1Token, encounterId: enc1Id },
        })
      ).status,
      409
    );

    // Re-validate GPS for fresh encounter
    const gpsFresh = await requestJson(baseUrl, `/api/gps/${game.id}/validate`, {
      method: 'POST',
      headers: p1.headers,
      body: { latitude: alphaLoc.latitude, longitude: alphaLoc.longitude, accuracy: 8 },
    });
    assert.strictEqual(gpsFresh.status, 200);
    const enc2Id = gpsFresh.json.encounter.id;
    const enc2Token = gpsFresh.json.encounter.markerAuthToken;

    // 13. Correct marker recognized via markerAuthToken -> dynamic animal returned
    const recogOk = await requestJson(baseUrl, `/api/ar/${game.id}/recognize`, {
      method: 'POST',
      headers: p1.headers,
      body: { markerAuthToken: enc2Token, encounterId: enc2Id },
    });
    assert.strictEqual(recogOk.status, 200);
    assert.strictEqual(recogOk.json.recognized, true);
    const alphaAnimalId = tAlphaComplete.json.team.assignedAnimal.id;
    assert.strictEqual(
      String(recogOk.json.encounter.animal.id),
      String(alphaAnimalId)
    );

    // Reused markerAuthToken rejected (409)
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/ar/${game.id}/recognize`, {
          method: 'POST',
          headers: p1.headers,
          body: { markerAuthToken: enc2Token, encounterId: enc2Id },
        })
      ).status,
      409
    );

    // Also check Beta's marker is rejected for Alpha
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/ar/${game.id}/recognize`, {
          method: 'POST',
          headers: p1.headers,
          body: {
            markerAuthToken: enc2Token,
            markerIdentifier: betaMarker1.identifier,
            encounterId: enc2Id,
          },
        })
      ).status,
      403
    );
    console.log('[PASS] AR 12-21 & markerAuthToken security verified.');

    // =========================================================================
    // CAPTURE TESTS (23-34)
    // =========================================================================

    // 25. Incorrect encounter ID
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/capture/${game.id}`, {
          method: 'POST',
          headers: p1.headers,
          body: { encounterId: String(new mongoose.Types.ObjectId()) },
        })
      ).status,
      404
    );

    // 24. Incorrect animal on encounter (tampered/mismatched assignment)
    const allAnimals = await Animal.find().lean();
    const otherAnimal = allAnimals.find(
      (a) => String(a._id) !== String(alphaAnimalId)
    );
    await Encounter.updateOne(
      { _id: enc2Id },
      { $set: { assignedAnimal: otherAnimal._id } }
    );
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/capture/${game.id}`, {
          method: 'POST',
          headers: p1.headers,
          body: { encounterId: enc2Id },
        })
      ).status,
      409
    );
    await Encounter.updateOne(
      { _id: enc2Id },
      { $set: { assignedAnimal: alphaAnimalId } }
    );

    // 29. Capture after game pause -> 409
    await requestJson(baseUrl, `/api/games/${game.id}/pause`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/capture/${game.id}`, {
          method: 'POST',
          headers: p1.headers,
          body: { encounterId: enc2Id },
        })
      ).status,
      409
    );
    await requestJson(baseUrl, `/api/games/${game.id}/resume`, {
      method: 'POST',
      headers: adminHeaders,
    });

    // 31. Expired encounter capture -> 409
    await Encounter.updateOne(
      { _id: enc2Id },
      { $set: { expiresAt: new Date(Date.now() - 5000) } }
    );
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/capture/${game.id}`, {
          method: 'POST',
          headers: p1.headers,
          body: { encounterId: enc2Id },
        })
      ).status,
      409
    );

    // Fresh encounter for Q1
    const gpsQ1 = await requestJson(baseUrl, `/api/gps/${game.id}/validate`, {
      method: 'POST',
      headers: p1.headers,
      body: { latitude: alphaLoc.latitude, longitude: alphaLoc.longitude, accuracy: 8 },
    });
    const encQ1Id = gpsQ1.json.encounter.id;
    const encQ1Token = gpsQ1.json.encounter.markerAuthToken;

    // Phase 7 progression bypass prevention: direct submit-answer rejected after GPS & after marker recognition
    const bypassAfterGps = await requestJson(baseUrl, `/api/gameplay/${game.id}/submit-answer`, {
      method: 'POST',
      headers: p1.headers,
      body: { questionId: String(alphaQ1._id), answer: 'ans1' },
    });
    assert.strictEqual(bypassAfterGps.status, 409);

    await requestJson(baseUrl, `/api/ar/${game.id}/recognize`, {
      method: 'POST',
      headers: p1.headers,
      body: { markerAuthToken: encQ1Token, encounterId: encQ1Id },
    });

    const bypassAfterMarker = await requestJson(
      baseUrl,
      `/api/gameplay/${game.id}/submit-answer`,
      {
        method: 'POST',
        headers: p1.headers,
        body: { questionId: String(alphaQ1._id), answer: 'ans1' },
      }
    );
    assert.strictEqual(bypassAfterMarker.status, 409);
    const teamCheckNoBypass = await Team.findById(tAlpha.id).lean();
    assert.strictEqual(teamCheckNoBypass.progress.completedCount, 0);

    // 32. ActivityLog failure rollback
    const origAppendLog = ActivityLog.appendLog;
    try {
      ActivityLog.appendLog = async () => {
        throw new Error('Simulated ActivityLog failure during capture');
      };
      const failCap = await requestJson(baseUrl, `/api/capture/${game.id}`, {
        method: 'POST',
        headers: p1.headers,
        body: { encounterId: encQ1Id, captureRequestId: 'req-fail-1' },
      });
      assert.strictEqual(failCap.status, 500);
      assert.strictEqual(await Capture.countDocuments({ team: tAlpha.id }), 0);
      const rolledBackEnc = await Encounter.findById(encQ1Id).lean();
      assert.strictEqual(rolledBackEnc.status, 'MARKER_VALIDATED');
      const rolledBackTeam = await Team.findById(tAlpha.id).lean();
      assert.strictEqual(rolledBackTeam.progress.completedCount, 0);
    } finally {
      ActivityLog.appendLog = origAppendLog;
    }

    // 23, 26, 27, 28, 33, 34. Concurrent capture by p1 & p2 -> [200, 409], shared progress, idempotent replay
    const [capRace1, capRace2] = await Promise.all([
      requestJson(baseUrl, `/api/capture/${game.id}`, {
        method: 'POST',
        headers: p1.headers,
        body: { encounterId: encQ1Id, captureRequestId: 'req-q1-alpha' },
      }),
      requestJson(baseUrl, `/api/capture/${game.id}`, {
        method: 'POST',
        headers: p2.headers,
        body: { encounterId: encQ1Id, captureRequestId: 'req-q1-beta' },
      }),
    ]);
    assert.deepStrictEqual([capRace1.status, capRace2.status].sort((a, b) => a - b), [200, 409]);

    // Idempotent replay with winning captureRequestId
    const winningReqId = capRace1.status === 200 ? 'req-q1-alpha' : 'req-q1-beta';
    const idempRes = await requestJson(baseUrl, `/api/capture/${game.id}`, {
      method: 'POST',
      headers: p2.headers,
      body: { encounterId: encQ1Id, captureRequestId: winningReqId },
    });
    assert.strictEqual(idempRes.status, 200);
    assert.strictEqual(idempRes.json.idempotentReplay, true);

    // Verify shared team progress
    const p1State = await requestJson(baseUrl, `/api/gameplay/${game.id}/state`, {
      headers: p1.headers,
    });
    const p2State = await requestJson(baseUrl, `/api/gameplay/${game.id}/state`, {
      headers: p2.headers,
    });
    assert.strictEqual(p1State.json.state.progress.completedCount, 1);
    assert.strictEqual(p2State.json.state.progress.completedCount, 1);
    assert.strictEqual(p1State.json.state.currentQuestion.id, String(alphaQ2._id));
    assert.strictEqual(p2State.json.state.currentQuestion.id, String(alphaQ2._id));

    // Complete Q2 via p2 (different active team member) -> completes team
    const alphaLoc2 = await Location.findById(alphaQ2.location).lean();
    const gpsQ2 = await requestJson(baseUrl, `/api/gps/${game.id}/validate`, {
      method: 'POST',
      headers: p2.headers,
      body: { latitude: alphaLoc2.latitude, longitude: alphaLoc2.longitude, accuracy: 5 },
    });
    assert.strictEqual(gpsQ2.status, 200);
    const recogQ2 = await requestJson(baseUrl, `/api/ar/${game.id}/recognize`, {
      method: 'POST',
      headers: p2.headers,
      body: {
        markerAuthToken: gpsQ2.json.encounter.markerAuthToken,
        encounterId: gpsQ2.json.encounter.id,
      },
    });
    assert.strictEqual(recogQ2.status, 200);

    // Bypass attempt on final question rejected (409)
    const bypassFinal = await requestJson(baseUrl, `/api/gameplay/${game.id}/submit-answer`, {
      method: 'POST',
      headers: p2.headers,
      body: { questionId: String(alphaQ2._id), answer: 'ans2' },
    });
    assert.strictEqual(bypassFinal.status, 409);

    const capQ2 = await requestJson(baseUrl, `/api/capture/${game.id}`, {
      method: 'POST',
      headers: p2.headers,
      body: { encounterId: gpsQ2.json.encounter.id, captureRequestId: 'req-q2-final' },
    });
    assert.strictEqual(capQ2.status, 200);
    assert.strictEqual(capQ2.json.completed, true);
    assert.strictEqual(capQ2.json.state.team.status, 'COMPLETED');

    // 30. Capture after game/team completion -> 409
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/capture/${game.id}`, {
          method: 'POST',
          headers: p1.headers,
          body: { encounterId: gpsQ2.json.encounter.id },
        })
      ).status,
      409
    );

    console.log('[PASS] Capture 23-34 verified.');

    // =========================================================================
    // PHASE 8 SECURITY REMEDIATION TESTS
    // =========================================================================

    // R1. Concurrent GPS validations for Team Beta -> single open Encounter via partial unique index
    const betaLoc1 = await Location.findById(betaQ1.location).lean();
    await Encounter.deleteMany({ game: game.id, team: tBeta.id });

    const [betaGpsA, betaGpsB] = await Promise.all([
      requestJson(baseUrl, `/api/gps/${game.id}/validate`, {
        method: 'POST',
        headers: p3.headers,
        body: { latitude: betaLoc1.latitude, longitude: betaLoc1.longitude, accuracy: 6 },
      }),
      requestJson(baseUrl, `/api/gps/${game.id}/validate`, {
        method: 'POST',
        headers: p3.headers,
        body: { latitude: betaLoc1.latitude, longitude: betaLoc1.longitude, accuracy: 7 },
      }),
    ]);
    assert.ok([200, 409].includes(betaGpsA.status));
    assert.ok([200, 409].includes(betaGpsB.status));
    const openBetaEncounters = await Encounter.find({
      game: game.id,
      team: tBeta.id,
      question: betaQ1._id,
      isOpen: true,
    }).lean();
    assert.strictEqual(openBetaEncounters.length, 1);

    // Verify partial unique index exists on Encounter collection
    const encIndexes = await Encounter.collection.indexes();
    const hasOpenPartialIdx = encIndexes.some(
      (idx) =>
        idx.unique === true &&
        idx.partialFilterExpression &&
        idx.partialFilterExpression.isOpen === true
    );
    assert.ok(hasOpenPartialIdx, 'Encounter partial unique index for isOpen=true must exist');
    console.log('[PASS] R1. Concurrent GPS validation & partial unique open-encounter index verified.');

    // R2. GPS encounter reuse rollback on ActivityLog failure
    const beforeReuse = await Encounter.findById(openBetaEncounters[0]._id)
      .select('+markerAuthTokenHash')
      .lean();
    const origAppendLog2 = ActivityLog.appendLog;
    try {
      ActivityLog.appendLog = async () => {
        throw new Error('Simulated ActivityLog failure on GPS reuse');
      };
      const reuseFail = await requestJson(baseUrl, `/api/gps/${game.id}/validate`, {
        method: 'POST',
        headers: p3.headers,
        body: { latitude: betaLoc1.latitude, longitude: betaLoc1.longitude, accuracy: 12 },
      });
      assert.strictEqual(reuseFail.status, 500);
      const afterReuseRollback = await Encounter.findById(beforeReuse._id)
        .select('+markerAuthTokenHash')
        .lean();
      assert.strictEqual(
        afterReuseRollback.gpsValidatedAt.getTime(),
        beforeReuse.gpsValidatedAt.getTime()
      );
      assert.strictEqual(
        afterReuseRollback.expiresAt.getTime(),
        beforeReuse.expiresAt.getTime()
      );
      assert.strictEqual(afterReuseRollback.markerAuthTokenHash, beforeReuse.markerAuthTokenHash);
    } finally {
      ActivityLog.appendLog = origAppendLog2;
    }
    console.log('[PASS] R2. GPS encounter reuse ActivityLog rollback verified.');

    // R3. Game pause vs capture race under acquireGameLock
    const freshBetaGps = await requestJson(baseUrl, `/api/gps/${game.id}/validate`, {
      method: 'POST',
      headers: p3.headers,
      body: { latitude: betaLoc1.latitude, longitude: betaLoc1.longitude, accuracy: 6 },
    });
    assert.strictEqual(freshBetaGps.status, 200);
    const betaRecog = await requestJson(baseUrl, `/api/ar/${game.id}/recognize`, {
      method: 'POST',
      headers: p3.headers,
      body: {
        markerAuthToken: freshBetaGps.json.encounter.markerAuthToken,
        encounterId: freshBetaGps.json.encounter.id,
      },
    });
    assert.strictEqual(betaRecog.status, 200);

    const [pauseRaceCap, pauseRaceAdmin] = await Promise.all([
      requestJson(baseUrl, `/api/capture/${game.id}`, {
        method: 'POST',
        headers: p3.headers,
        body: {
          encounterId: freshBetaGps.json.encounter.id,
          captureRequestId: 'req-beta-pause-race',
        },
      }),
      requestJson(baseUrl, `/api/games/${game.id}/pause`, {
        method: 'POST',
        headers: adminHeaders,
      }),
    ]);
    assert.ok([200, 409].includes(pauseRaceCap.status));
    assert.ok([200, 409].includes(pauseRaceAdmin.status));
    assert.ok(
      pauseRaceCap.status === 200 || pauseRaceAdmin.status === 200,
      'At least one of capture or pause must succeed'
    );
    const betaTeamAfterRace = await Team.findById(tBeta.id).lean();
    const betaCapturesAfterRace = await Capture.countDocuments({
      team: tBeta.id,
      question: betaQ1._id,
    });
    assert.strictEqual(betaTeamAfterRace.progress.completedCount, betaCapturesAfterRace);
    console.log('[PASS] R3. Game pause vs capture race serialized cleanly.');

    // --- Stage 11.6 Remediation: Encounter Persistence & Recovery Tests ---
    const gameAfterR3 = await Game.findById(game.id).lean();
    if (gameAfterR3.status === 'PAUSED') {
      const resumeRes = await requestJson(baseUrl, `/api/games/${game.id}/resume`, {
        method: 'POST',
        headers: adminHeaders,
      });
      assert.strictEqual(resumeRes.status, 200);
    }

    // Ensure tBeta has an active uncaptured question (Q2 if Q1 was captured in R3)
    let betaState0 = await requestJson(baseUrl, `/api/gameplay/${game.id}/state`, {
      method: 'GET',
      headers: p3.headers,
    });
    assert.strictEqual(betaState0.status, 200);
    if (betaState0.json.state.activeEncounter?.status === 'MARKER_VALIDATED') {
      const capPre = await requestJson(baseUrl, `/api/capture/${game.id}`, {
        method: 'POST',
        headers: p3.headers,
        body: {
          encounterId: betaState0.json.state.activeEncounter.id,
          captureRequestId: 'req-beta-r3-cleanup',
        },
      });
      assert.strictEqual(capPre.status, 200);
      betaState0 = await requestJson(baseUrl, `/api/gameplay/${game.id}/state`, {
        method: 'GET',
        headers: p3.headers,
      });
    }
    const activeBetaQ = betaState0.json.state.currentQuestion;
    assert.ok(activeBetaQ, 'tBeta must have an active currentQuestion for recovery tests');
    const activeBetaLoc = await Location.findById(activeBetaQ.location.id).lean();

    // 1. Refresh after GPS_VALIDATED: returns activeEncounter without generating/exposing token
    const recGps1 = await requestJson(baseUrl, `/api/gps/${game.id}/validate`, {
      method: 'POST',
      headers: p3.headers,
      body: { latitude: activeBetaLoc.latitude, longitude: activeBetaLoc.longitude, accuracy: 8 },
    });
    assert.strictEqual(recGps1.status, 200);
    const issuedToken1 = recGps1.json.encounter.markerAuthToken;
    assert.ok(issuedToken1, 'GPS validation must issue markerAuthToken');
    const encBeforeRefresh = await Encounter.findById(recGps1.json.encounter.id)
      .select('+markerAuthTokenHash')
      .lean();

    const refreshGpsState = await requestJson(baseUrl, `/api/gameplay/${game.id}/state`, {
      method: 'GET',
      headers: p3.headers,
    });
    assert.strictEqual(refreshGpsState.status, 200);
    const recoveredGps = refreshGpsState.json.state.activeEncounter;
    assert.ok(recoveredGps, 'Refresh after GPS_VALIDATED must recover activeEncounter');
    assert.strictEqual(recoveredGps.id, recGps1.json.encounter.id);
    assert.strictEqual(recoveredGps.status, 'GPS_VALIDATED');
    assert.strictEqual(recoveredGps.markerAuthToken, undefined, 'Refresh must never mint/return markerAuthToken');
    assert.strictEqual(recoveredGps.markerAuthTokenHash, undefined, 'Refresh must never expose markerAuthTokenHash');
    const encAfterRefresh = await Encounter.findById(recGps1.json.encounter.id)
      .select('+markerAuthTokenHash')
      .lean();
    assert.strictEqual(
      encAfterRefresh.markerAuthTokenHash,
      encBeforeRefresh.markerAuthTokenHash,
      'Refresh must never rotate markerAuthTokenHash'
    );

    // 2. Encounter isolation: another team (p1/tAlpha) must NOT see tBeta's activeEncounter
    const alphaStateDuringBeta = await requestJson(baseUrl, `/api/gameplay/${game.id}/state`, {
      method: 'GET',
      headers: p1.headers,
    });
    assert.strictEqual(alphaStateDuringBeta.status, 200);
    assert.strictEqual(alphaStateDuringBeta.json.state.activeEncounter, null);

    // 3. Recognize marker using original token, then refresh after MARKER_VALIDATED
    const recMark1 = await requestJson(baseUrl, `/api/ar/${game.id}/recognize`, {
      method: 'POST',
      headers: p3.headers,
      body: { markerAuthToken: issuedToken1, encounterId: recGps1.json.encounter.id },
    });
    assert.strictEqual(recMark1.status, 200);

    // 4. Reused marker token must still be rejected
    const reusedTokRes = await requestJson(baseUrl, `/api/ar/${game.id}/recognize`, {
      method: 'POST',
      headers: p3.headers,
      body: { markerAuthToken: issuedToken1, encounterId: recGps1.json.encounter.id },
    });
    assert.strictEqual(reusedTokRes.status, 409);

    const refreshMarkerState = await requestJson(baseUrl, `/api/gameplay/${game.id}/state`, {
      method: 'GET',
      headers: p3.headers,
    });
    assert.strictEqual(refreshMarkerState.status, 200);
    const recoveredMarker = refreshMarkerState.json.state.activeEncounter;
    assert.ok(recoveredMarker, 'Refresh after MARKER_VALIDATED must recover activeEncounter');
    assert.strictEqual(recoveredMarker.status, 'MARKER_VALIDATED');
    assert.ok(recoveredMarker.animal && recoveredMarker.animal.modelAssetPath, 'Recovered MARKER_VALIDATED encounter must include animal');

    // 5. Reusing existing MARKER_VALIDATED encounter via POST /gps/:gameId/validate must return animal
    const reuseGpsRes = await requestJson(baseUrl, `/api/gps/${game.id}/validate`, {
      method: 'POST',
      headers: p3.headers,
      body: { latitude: activeBetaLoc.latitude, longitude: activeBetaLoc.longitude, accuracy: 8 },
    });
    assert.strictEqual(reuseGpsRes.status, 200);
    assert.strictEqual(reuseGpsRes.json.encounter.status, 'MARKER_VALIDATED');
    assert.ok(reuseGpsRes.json.encounter.animal && reuseGpsRes.json.encounter.animal.modelAssetPath, 'GPS reuse of MARKER_VALIDATED encounter must include animal');

    // 6. Refresh after CAPTURED: captured encounter & earlier question encounter must not be returned
    const capBeta = await requestJson(baseUrl, `/api/capture/${game.id}`, {
      method: 'POST',
      headers: p3.headers,
      body: { encounterId: recGps1.json.encounter.id, captureRequestId: 'req-recovery-capture' },
    });
    assert.strictEqual(capBeta.status, 200);

    const refreshAfterCap = await requestJson(baseUrl, `/api/gameplay/${game.id}/state`, {
      method: 'GET',
      headers: p3.headers,
    });
    assert.strictEqual(refreshAfterCap.status, 200);
    assert.strictEqual(refreshAfterCap.json.state.activeEncounter, null, 'Captured or earlier-question encounter must not be active after refresh');

    // 7. Refresh after EXPIRED: expired open encounter is closed & not returned as active
    if (refreshAfterCap.json.state.currentQuestion) {
      const nextQ = refreshAfterCap.json.state.currentQuestion;
      const nextLoc = await Location.findById(nextQ.location.id).lean();
      const expGps = await requestJson(baseUrl, `/api/gps/${game.id}/validate`, {
        method: 'POST',
        headers: p3.headers,
        body: { latitude: nextLoc.latitude, longitude: nextLoc.longitude, accuracy: 8 },
      });
      assert.strictEqual(expGps.status, 200);
      await Encounter.updateOne(
        { _id: expGps.json.encounter.id },
        { $set: { expiresAt: new Date(Date.now() - 1000) } }
      );
      const refreshAfterExp = await requestJson(baseUrl, `/api/gameplay/${game.id}/state`, {
        method: 'GET',
        headers: p3.headers,
      });
      assert.strictEqual(refreshAfterExp.status, 200);
      assert.strictEqual(refreshAfterExp.json.state.activeEncounter, null, 'Expired encounter must not be active after refresh');
      const expDoc = await Encounter.findById(expGps.json.encounter.id).lean();
      assert.strictEqual(expDoc.status, 'EXPIRED');
      assert.strictEqual(expDoc.isOpen, false);
    }

    // 8. Encounter belonging to another game: accessing another game's state must not leak encounters
    const isolationOtherGame = await Game.create({
      gameId: 'GAME-OTHER-ENC',
      roomCode: 'ROOM-ISOLAT',
      name: 'Other Game Isolation',
      gameDate: new Date(Date.now() + 86400000),
      startTime: '10:00',
      registrationDeadline: new Date(Date.now() + 43200000),
      maxTeams: 2,
      maxPlayersPerTeam: 2,
      questionsPerTeam: 1,
      duration: 60,
      status: 'ACTIVE',
      admin: gameAfterR3.admin,
    });
    const otherGameState = await requestJson(baseUrl, `/api/gameplay/${isolationOtherGame._id}/state`, {
      method: 'GET',
      headers: p3.headers,
    });
    assert.strictEqual(otherGameState.status, 403);
    console.log('[PASS] R4. Stage 11.6 Encounter Persistence & Recovery (GPS_VALIDATED, MARKER_VALIDATED, CAPTURED, EXPIRED, animal reuse, team/game isolation) verified.');

    console.log('--- All Phase 8 GPS, MindAR & Capture tests passed! ---');
  } finally {
    await closeServer(server);
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
};

run().catch(async (err) => {
  console.error('GPS/AR verification failed:', err);
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase().catch(() => {});
    await mongoose.disconnect().catch(() => {});
  }
  process.exit(1);
});
