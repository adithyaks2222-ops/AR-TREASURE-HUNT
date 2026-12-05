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
  console.log('--- Phase 7: Gameplay Engine Verification ---');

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
    ActivityLog.syncIndexes(),
  ]);

  const { cookieName, csrfCookieName } = getAuthConfig();
  const { server, baseUrl } = await startServer(app);

  try {
    await seedAnimals();
    await createInitialAdmin({
      name: 'Phase7 Admin',
      email: 'p7admin@hunt.test',
      password: 'AdminPassword123',
    });

    const adminLogin = await requestJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'p7admin@hunt.test', password: 'AdminPassword123' },
    });
    const adminCookies = extractCookieMap(adminLogin.setCookies);
    const adminHeaders = {
      Cookie: `${cookieName}=${adminCookies[cookieName]}; ${csrfCookieName}=${adminCookies[csrfCookieName]}`,
      'X-CSRF-Token': adminCookies[csrfCookieName],
    };

    const p1 = await registerAndGetHeaders(
      baseUrl,
      'P7 Alpha One',
      'p7a1@hunt.test',
      cookieName,
      csrfCookieName
    );
    const p2 = await registerAndGetHeaders(
      baseUrl,
      'P7 Alpha Two',
      'p7a2@hunt.test',
      cookieName,
      csrfCookieName
    );
    const p3 = await registerAndGetHeaders(
      baseUrl,
      'P7 Beta One',
      'p7b1@hunt.test',
      cookieName,
      csrfCookieName
    );
    const p4 = await registerAndGetHeaders(
      baseUrl,
      'P7 Draft Player',
      'p7d1@hunt.test',
      cookieName,
      csrfCookieName
    );
    const outsider = await registerAndGetHeaders(
      baseUrl,
      'P7 Outsider',
      'p7out@hunt.test',
      cookieName,
      csrfCookieName
    );

    // Create Game: 3 teams max, 2 questionsPerTeam
    const game = (
      await requestJson(baseUrl, '/api/games', {
        method: 'POST',
        headers: adminHeaders,
        body: {
          name: 'Phase 7 Gameplay Arena',
          gameDate: '2026-12-30',
          registrationDeadline: '2026-12-28',
          startTime: '10:00',
          maxTeams: 3,
          maxPlayersPerTeam: 4,
          questionsPerTeam: 2,
          duration: 60,
          requireArCapture: false,
        },
      })
    ).json.game;

    // Seed 6 questions (3 chains of 2) -> generate & approve allocation
    const loc = await Location.create({
      name: 'Gameplay Plaza',
      latitude: 12.9716,
      longitude: 77.5946,
      allowedRadiusMeters: 25,
    });
    const markers = await Promise.all(
      Array.from({ length: 6 }, (_, idx) =>
        Marker.create({
          name: `P7 Marker ${idx + 1}`,
          identifier: `MK_P7_${idx + 1}`,
          referenceImagePath: `/uploads/p7m${idx + 1}.jpg`,
          mindTargetPath: `/uploads/p7m${idx + 1}.mind`,
          location: loc._id,
        })
      )
    );
    const qIds = [];
    for (let i = 0; i < 6; i += 1) {
      const qRes = await requestJson(baseUrl, `/api/games/${game.id}/questions`, {
        method: 'POST',
        headers: adminHeaders,
        body: {
          title: `Clue Title ${i + 1}`,
          questionText: `Solve clue ${i + 1}`,
          correctAnswer: `Answer${i + 1}`,
          difficulty: i % 2 === 0 ? 'EASY' : 'MEDIUM',
          markerId: markers[i]._id,
          locationId: loc._id,
        },
      });
      assert.strictEqual(qRes.status, 201);
      qIds.push(qRes.json.question.id);
    }
    for (const [fromIdx, toIdx] of [
      [0, 1],
      [2, 3],
      [4, 5],
    ]) {
      const linkRes = await requestJson(
        baseUrl,
        `/api/games/${game.id}/questions/${qIds[fromIdx]}`,
        {
          method: 'PUT',
          headers: adminHeaders,
          body: { nextQuestion: qIds[toIdx] },
        }
      );
      assert.strictEqual(linkRes.status, 200);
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

    // Open registration
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/games/${game.id}/open-registration`, {
          method: 'POST',
          headers: adminHeaders,
        })
      ).status,
      200
    );

    // Team Alpha (p1 + p2), registered
    const tAlphaCreate = await requestJson(baseUrl, '/api/teams', {
      method: 'POST',
      headers: p1.headers,
      body: { roomCode: game.roomCode, teamName: 'Alpha Seekers' },
    });
    assert.strictEqual(tAlphaCreate.status, 201);
    const tAlpha = tAlphaCreate.json.team;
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
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/teams/${tAlpha.id}/animal`, {
          method: 'POST',
          headers: p1.headers,
          body: { autoAssign: true },
        })
      ).status,
      200
    );
    const tAlphaComplete = await requestJson(baseUrl, `/api/teams/${tAlpha.id}/complete`, {
      method: 'POST',
      headers: p1.headers,
    });
    assert.strictEqual(tAlphaComplete.status, 200);

    // Team Beta (p3), registered (for cross-route test)
    const tBetaCreate = await requestJson(baseUrl, '/api/teams', {
      method: 'POST',
      headers: p3.headers,
      body: { roomCode: game.roomCode, teamName: 'Beta Seekers' },
    });
    assert.strictEqual(tBetaCreate.status, 201);
    const tBeta = tBetaCreate.json.team;
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/teams/${tBeta.id}/animal`, {
          method: 'POST',
          headers: p3.headers,
          body: { autoAssign: true },
        })
      ).status,
      200
    );
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/teams/${tBeta.id}/complete`, {
          method: 'POST',
          headers: p3.headers,
        })
      ).status,
      200
    );

    // Team Draft (p4), NOT registered
    const tDraftCreate = await requestJson(baseUrl, '/api/teams', {
      method: 'POST',
      headers: p4.headers,
      body: { roomCode: game.roomCode, teamName: 'Draft Only' },
    });
    assert.strictEqual(tDraftCreate.status, 201);

    // 2. Unauthenticated player rejected
    const unauthState = await requestJson(baseUrl, `/api/gameplay/${game.id}/state`);
    assert.strictEqual(unauthState.status, 401);
    console.log('[PASS] 2. Unauthenticated player rejected (401).');

    // 3. Non-member cannot access gameplay
    const outsiderState = await requestJson(baseUrl, `/api/gameplay/${game.id}/state`, {
      headers: outsider.headers,
    });
    assert.strictEqual(outsiderState.status, 403);
    console.log('[PASS] 3. Non-member rejected (403).');

    // 4. Unregistered (DRAFT) team cannot enter gameplay
    const draftState = await requestJson(baseUrl, `/api/gameplay/${game.id}/state`, {
      headers: p4.headers,
    });
    assert.strictEqual(draftState.status, 409);
    console.log('[PASS] 4. Unregistered team blocked from gameplay (409).');

    // Mark READY -> test 5 (Game not ACTIVE cannot accept answers)
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/games/${game.id}/ready`, {
          method: 'POST',
          headers: adminHeaders,
        })
      ).status,
      200
    );

    const alphaRoute = await Route.findById(tAlphaComplete.json.team.assignedRoute.id).lean();
    const betaTeamDoc = await Team.findById(tBeta.id).lean();
    const betaRoute = await Route.findById(betaTeamDoc.assignedRoute).lean();
    const alphaQIds = alphaRoute.questions.map(String);
    const betaQIds = betaRoute.questions.map(String);

    // Build answer map by checking questionText ("Solve clue N" -> "AnswerN")
    const qDocs = await Question.find({ _id: { $in: [...alphaQIds, ...betaQIds] } }).lean();
    const answerByQId = new Map();
    for (const q of qDocs) {
      const num = q.questionText.replace('Solve clue ', '').trim();
      answerByQId.set(String(q._id), `answer${num}`);
    }

    const readySubmit = await requestJson(baseUrl, `/api/gameplay/${game.id}/submit-answer`, {
      method: 'POST',
      headers: p1.headers,
      body: { questionId: alphaQIds[0], answer: answerByQId.get(alphaQIds[0]) },
    });
    assert.strictEqual(readySubmit.status, 409);
    console.log('[PASS] 5. Game not ACTIVE (READY) rejects answer submission (409).');

    // Start game (READY -> ACTIVE)
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/games/${game.id}/start`, {
          method: 'POST',
          headers: adminHeaders,
        })
      ).status,
      200
    );

    // 1. Authenticated player fetches gameplay state, current-question, dashboard, refresh-state
    const dashRes = await requestJson(baseUrl, '/api/gameplay/dashboard', {
      headers: p1.headers,
    });
    assert.strictEqual(dashRes.status, 200);
    assert.strictEqual(dashRes.json.entries.length, 1);
    assert.strictEqual(dashRes.json.entries[0].progress.totalQuestions, 2);

    const stateRes = await requestJson(baseUrl, `/api/gameplay/${game.id}/state`, {
      headers: p1.headers,
    });
    assert.strictEqual(stateRes.status, 200);
    assert.strictEqual(stateRes.json.state.currentQuestion.id, alphaQIds[0]);
    assert.strictEqual(stateRes.json.state.currentQuestion.answerHash, undefined);
    assert.strictEqual(stateRes.json.state.progression[0].status, 'CURRENT');
    assert.strictEqual(stateRes.json.state.progression[1].status, 'LOCKED');

    const cqRes = await requestJson(baseUrl, `/api/gameplay/${game.id}/current-question`, {
      headers: p2.headers,
    });
    assert.strictEqual(cqRes.status, 200);
    assert.strictEqual(cqRes.json.currentQuestion.id, alphaQIds[0]);

    const refreshRes = await requestJson(baseUrl, `/api/gameplay/${game.id}/refresh-state`, {
      method: 'POST',
      headers: p2.headers,
    });
    assert.strictEqual(refreshRes.status, 200);
    assert.strictEqual(refreshRes.json.state.currentQuestion.id, alphaQIds[0]);
    console.log('[PASS] 1. Player dashboard, state, current-question, and refresh-state verified.');

    // 17. Invalid request data rejected
    assert.strictEqual(
      (
        await requestJson(baseUrl, '/api/gameplay/not-an-id/state', { headers: p1.headers })
      ).status,
      400
    );
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/gameplay/${game.id}/submit-answer`, {
          method: 'POST',
          headers: p1.headers,
          body: { questionId: 'bad-id', answer: 'foo' },
        })
      ).status,
      400
    );
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/gameplay/${game.id}/submit-answer`, {
          method: 'POST',
          headers: p1.headers,
          body: { questionId: alphaQIds[0], answer: '   ' },
        })
      ).status,
      400
    );
    console.log('[PASS] 17. Invalid request data rejected (400).');

    // 8. Future question submission rejected
    const futureRes = await requestJson(baseUrl, `/api/gameplay/${game.id}/submit-answer`, {
      method: 'POST',
      headers: p1.headers,
      body: { questionId: alphaQIds[1], answer: answerByQId.get(alphaQIds[1]) },
    });
    assert.strictEqual(futureRes.status, 400);
    console.log('[PASS] 8. Future question submission rejected (400).');

    // 10. Cross-route question submission rejected
    const crossRouteRes = await requestJson(
      baseUrl,
      `/api/gameplay/${game.id}/submit-answer`,
      {
        method: 'POST',
        headers: p1.headers,
        body: { questionId: betaQIds[0], answer: answerByQId.get(betaQIds[0]) },
      }
    );
    assert.strictEqual(crossRouteRes.status, 403);
    console.log('[PASS] 10. Cross-route question submission rejected (403).');

    // 7. Incorrect answer does not advance progress
    const wrongRes = await requestJson(baseUrl, `/api/gameplay/${game.id}/submit-answer`, {
      method: 'POST',
      headers: p1.headers,
      body: { questionId: alphaQIds[0], answer: 'DEFINITELY_WRONG' },
    });
    assert.strictEqual(wrongRes.status, 200);
    assert.strictEqual(wrongRes.json.correct, false);
    assert.strictEqual(wrongRes.json.state.progress.completedCount, 0);
    console.log('[PASS] 7. Incorrect answer does not advance team progress.');

    // 18. ActivityLog failure does not produce falsely successful progress
    const origAppendLog = ActivityLog.appendLog;
    try {
      ActivityLog.appendLog = async () => {
        throw new Error('Simulated ActivityLog failure');
      };
      const failedLogSubmit = await requestJson(
        baseUrl,
        `/api/gameplay/${game.id}/submit-answer`,
        {
          method: 'POST',
          headers: p1.headers,
          body: { questionId: alphaQIds[0], answer: `  ${answerByQId.get(alphaQIds[0]).toUpperCase()}  ` },
        }
      );
      assert.strictEqual(failedLogSubmit.status, 500);
      const afterRollbackTeam = await Team.findById(tAlpha.id).lean();
      assert.strictEqual(afterRollbackTeam.progress.completedCount, 0);
      assert.strictEqual(afterRollbackTeam.completedQuestions.length, 0);
      assert.strictEqual(afterRollbackTeam.progress.score, 0);
    } finally {
      ActivityLog.appendLog = origAppendLog;
    }
    console.log('[PASS] 18. ActivityLog failure rolls back team progress cleanly (500).');

    // 6, 11, 12, 16. Concurrent simultaneous submission by p1 and p2 for Q1 -> [200, 409]
    const [race1, race2] = await Promise.all([
      requestJson(baseUrl, `/api/gameplay/${game.id}/submit-answer`, {
        method: 'POST',
        headers: p1.headers,
        body: { questionId: alphaQIds[0], answer: answerByQId.get(alphaQIds[0]) },
      }),
      requestJson(baseUrl, `/api/gameplay/${game.id}/submit-answer`, {
        method: 'POST',
        headers: p2.headers,
        body: { questionId: alphaQIds[0], answer: answerByQId.get(alphaQIds[0]) },
      }),
    ]);
    assert.deepStrictEqual([race1.status, race2.status].sort((a, b) => a - b), [200, 409]);
    const winnerRes = race1.status === 200 ? race1 : race2;
    assert.strictEqual(winnerRes.json.correct, true);
    assert.strictEqual(winnerRes.json.completed, false);
    assert.strictEqual(winnerRes.json.state.progress.completedCount, 1);

    // 16. Both team members see identical shared progress
    const p1SharedState = await requestJson(baseUrl, `/api/gameplay/${game.id}/state`, {
      headers: p1.headers,
    });
    const p2SharedState = await requestJson(baseUrl, `/api/gameplay/${game.id}/state`, {
      headers: p2.headers,
    });
    assert.strictEqual(p1SharedState.json.state.progress.completedCount, 1);
    assert.strictEqual(p2SharedState.json.state.progress.completedCount, 1);
    assert.strictEqual(p1SharedState.json.state.currentQuestion.id, alphaQIds[1]);
    assert.strictEqual(p2SharedState.json.state.currentQuestion.id, alphaQIds[1]);

    // 9 & 11. Duplicate / previous question replay rejected (409)
    const replayPrev = await requestJson(baseUrl, `/api/gameplay/${game.id}/submit-answer`, {
      method: 'POST',
      headers: p1.headers,
      body: { questionId: alphaQIds[0], answer: answerByQId.get(alphaQIds[0]) },
    });
    assert.strictEqual(replayPrev.status, 409);
    console.log('[PASS] 6,9,11,12,16. Shared progress, concurrent race [200,409], and replay rejection verified.');

    // 15. Paused game rejects submissions
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/games/${game.id}/pause`, {
          method: 'POST',
          headers: adminHeaders,
        })
      ).status,
      200
    );
    const pausedSubmit = await requestJson(baseUrl, `/api/gameplay/${game.id}/submit-answer`, {
      method: 'POST',
      headers: p2.headers,
      body: { questionId: alphaQIds[1], answer: answerByQId.get(alphaQIds[1]) },
    });
    assert.strictEqual(pausedSubmit.status, 409);
    console.log('[PASS] 15. Paused game rejects answer submission (409).');

    // Resume game
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/games/${game.id}/resume`, {
          method: 'POST',
          headers: adminHeaders,
        })
      ).status,
      200
    );

    // 13 & 14. Final question completes team, preserves route/animal, blocks further submissions
    const finalSubmit = await requestJson(baseUrl, `/api/gameplay/${game.id}/submit-answer`, {
      method: 'POST',
      headers: p2.headers,
      body: { questionId: alphaQIds[1], answer: answerByQId.get(alphaQIds[1]) },
    });
    assert.strictEqual(finalSubmit.status, 200);
    assert.strictEqual(finalSubmit.json.correct, true);
    assert.strictEqual(finalSubmit.json.completed, true);
    assert.ok(finalSubmit.json.completedAt);
    assert.strictEqual(finalSubmit.json.state.team.status, 'COMPLETED');
    assert.strictEqual(finalSubmit.json.state.progress.isCompleted, true);
    assert.strictEqual(finalSubmit.json.state.progress.remainingCount, 0);
    assert.ok(finalSubmit.json.state.team.assignedAnimal);
    assert.ok(finalSubmit.json.state.team.assignedRoute);

    const afterCompleteSubmit = await requestJson(
      baseUrl,
      `/api/gameplay/${game.id}/submit-answer`,
      {
        method: 'POST',
        headers: p1.headers,
        body: { questionId: alphaQIds[1], answer: answerByQId.get(alphaQIds[1]) },
      }
    );
    assert.strictEqual(afterCompleteSubmit.status, 409);

    const logs = await ActivityLog.find({ game: game.id, team: tAlpha.id }).lean();
    const evTypes = logs.map((l) => l.eventType);
    assert.ok(evTypes.includes('CLUE_COMPLETED'));
    assert.ok(evTypes.includes('FINAL_TREASURE_COMPLETED'));
    console.log('[PASS] 13,14. Final question completion, server timestamp, logs, and post-completion lock verified.');

    console.log('--- All Phase 7 Gameplay Engine tests passed! ---');
  } finally {
    await closeServer(server);
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
};

run().catch(async (err) => {
  console.error('Gameplay verification failed:', err);
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase().catch(() => {});
    await mongoose.disconnect().catch(() => {});
  }
  process.exit(1);
});
