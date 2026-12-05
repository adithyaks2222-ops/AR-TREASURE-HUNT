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
const Route = require('../models/Route');
const RouteAllocation = require('../models/RouteAllocation');
const ActivityLog = require('../models/ActivityLog');
const { allocateRoutes } = require('../services/allocationEngine');
const { restorePreviousDraft } = require('../services/allocationService');
const { acquireGameLock, releaseGameLock } = require('./gameLock');
const { createInitialAdmin } = require('./createAdmin');
const { getAuthConfig } = require('./authConfig');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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
  console.log('--- Phase 5: Route Allocation Engine Verification ---');

  await mongoose.connect(TEST_MONGO_URI, { serverSelectionTimeoutMS: 5000 });
  assert.strictEqual(mongoose.connection.name, 'ar_treasure_hunt_test');
  await mongoose.connection.dropDatabase();
  await Promise.all([
    User.syncIndexes(),
    Game.syncIndexes(),
    Marker.syncIndexes(),
    Location.syncIndexes(),
    Question.syncIndexes(),
    Route.syncIndexes(),
    RouteAllocation.syncIndexes(),
    ActivityLog.syncIndexes(),
  ]);

  const { cookieName, csrfCookieName } = getAuthConfig();
  const { server, baseUrl } = await startServer(app);

  try {
    await createInitialAdmin({
      name: 'Alloc Admin',
      email: 'allocadmin@hunt.test',
      password: 'AdminPassword123',
    });

    const adminLogin = await requestJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'allocadmin@hunt.test', password: 'AdminPassword123' },
    });
    const adminCookies = extractCookieMap(adminLogin.setCookies);
    const adminHeaders = {
      Cookie: `${cookieName}=${adminCookies[cookieName]}; ${csrfCookieName}=${adminCookies[csrfCookieName]}`,
      'X-CSRF-Token': adminCookies[csrfCookieName],
    };

    const loc = await Location.create({
      name: 'Central Park',
      latitude: 12.9716,
      longitude: 77.5946,
      allowedRadiusMeters: 25,
    });

    const markers = await Promise.all(
      Array.from({ length: 8 }, (_, idx) =>
        Marker.create({
          name: `Marker ${idx + 1}`,
          identifier: `MK_ALLOC_${idx + 1}`,
          referenceImagePath: `/uploads/m${idx + 1}.jpg`,
          mindTargetPath: `/uploads/m${idx + 1}.mind`,
          location: loc._id,
        })
      )
    );

    // Create a game configured for 2 teams x 3 questions per team = 6 questions
    const gameRes = await requestJson(baseUrl, '/api/games', {
      method: 'POST',
      headers: adminHeaders,
      body: {
        name: 'Allocation Test Hunt',
        gameDate: '2026-12-25',
        registrationDeadline: '2026-12-20',
        startTime: '10:00',
        maxTeams: 2,
        maxPlayersPerTeam: 4,
        questionsPerTeam: 3,
        duration: 60,
      },
    });
    const game = gameRes.json.game;

    // 5. Insufficient eligible questions (0 -> 400)
    const insuffRes = await requestJson(
      baseUrl,
      `/api/games/${game.id}/allocations/generate`,
      { method: 'POST', headers: adminHeaders, body: {} }
    );
    assert.strictEqual(insuffRes.status, 400);
    console.log('[PASS] 5. Insufficient eligible questions rejected (400).');

    // Create 6 active questions without enough chains (6. Enough questions, no valid complete allocation)
    const qIds = [];
    for (let i = 0; i < 6; i += 1) {
      const qRes = await requestJson(baseUrl, `/api/games/${game.id}/questions`, {
        method: 'POST',
        headers: adminHeaders,
        body: {
          title: `Node ${i + 1}`,
          questionText: `Text ${i + 1}`,
          correctAnswer: `Ans ${i + 1}`,
          markerId: markers[i]._id,
          locationId: loc._id,
        },
      });
      qIds.push(qRes.json.question.id);
    }

    // Link only one chain: Q1 -> Q2 -> Q3 (Q4, Q5, Q6 unlinked)
    await requestJson(baseUrl, `/api/games/${game.id}/questions/${qIds[0]}`, {
      method: 'PUT',
      headers: adminHeaders,
      body: { nextQuestion: qIds[1] },
    });
    await requestJson(baseUrl, `/api/games/${game.id}/questions/${qIds[1]}`, {
      method: 'PUT',
      headers: adminHeaders,
      body: { nextQuestion: qIds[2] },
    });

    const noCompleteRes = await requestJson(
      baseUrl,
      `/api/games/${game.id}/allocations/generate`,
      { method: 'POST', headers: adminHeaders, body: {} }
    );
    assert.strictEqual(noCompleteRes.status, 400);
    console.log('[PASS] 6. Enough questions but incomplete chains rejected (400).');

    // Also add 1 INACTIVE question (9. Inactive question exclusion)
    const inactiveQRes = await requestJson(baseUrl, `/api/games/${game.id}/questions`, {
      method: 'POST',
      headers: adminHeaders,
      body: {
        title: 'Inactive Node',
        questionText: 'Should be excluded',
        correctAnswer: 'X',
        markerId: markers[6]._id,
        locationId: loc._id,
        status: 'INACTIVE',
      },
    });
    const inactiveQId = inactiveQRes.json.question.id;

    // Link second chain: Q4 -> Q5 -> Q6
    await requestJson(baseUrl, `/api/games/${game.id}/questions/${qIds[3]}`, {
      method: 'PUT',
      headers: adminHeaders,
      body: { nextQuestion: qIds[4] },
    });
    await requestJson(baseUrl, `/api/games/${game.id}/questions/${qIds[4]}`, {
      method: 'PUT',
      headers: adminHeaders,
      body: { nextQuestion: qIds[5] },
    });

    // 1, 2, 3, 4, 9. Generate valid complete DRAFT allocation
    const genRes = await requestJson(
      baseUrl,
      `/api/games/${game.id}/allocations/generate`,
      { method: 'POST', headers: adminHeaders, body: { seed: 'test-seed-1' } }
    );
    assert.strictEqual(genRes.status, 201);
    const alloc1 = genRes.json.allocation;
    assert.strictEqual(alloc1.status, 'DRAFT');
    assert.strictEqual(alloc1.numberOfRoutes, 2);
    assert.strictEqual(alloc1.questionsPerRoute, 3);
    assert.strictEqual(alloc1.routes.length, 2);

    const allAllocatedQIds = [];
    for (const r of alloc1.routes) {
      assert.strictEqual(r.questions.length, 3);
      for (let i = 0; i < r.questions.length - 1; i += 1) {
        assert.strictEqual(r.questions[i].nextQuestion, r.questions[i + 1].id);
      }
      for (const q of r.questions) {
        assert.notStrictEqual(q.id, inactiveQId);
        allAllocatedQIds.push(q.id);
      }
    }
    assert.strictEqual(new Set(allAllocatedQIds).size, 6);
    console.log('[PASS] 1,2,3,4,9. Valid complete allocation, exact length, ordering, and inactive exclusion passed.');

    // 11. Regeneration of DRAFT allocation & Seed reproducibility
    const regenA = await requestJson(
      baseUrl,
      `/api/games/${game.id}/allocations/generate`,
      { method: 'POST', headers: adminHeaders, body: { seed: 'repro-seed-42' } }
    );
    assert.strictEqual(regenA.status, 201);
    const regenB = await requestJson(
      baseUrl,
      `/api/games/${game.id}/allocations/generate`,
      { method: 'POST', headers: adminHeaders, body: { seed: 'repro-seed-42' } }
    );
    assert.strictEqual(regenB.status, 201);
    assert.deepStrictEqual(
      regenA.json.allocation.routes.map((r) => r.questions.map((q) => q.id)),
      regenB.json.allocation.routes.map((r) => r.questions.map((q) => q.id))
    );
    const alloc2 = regenB.json.allocation;
    assert.notStrictEqual(alloc2.id, alloc1.id);
    const draftCount = await RouteAllocation.countDocuments({ game: game.id, status: 'DRAFT' });
    assert.strictEqual(draftCount, 1);
    console.log('[PASS] 11. Draft regeneration & seed reproducibility verified.');

    // Failed generation preserves previous valid DRAFT
    await requestJson(baseUrl, `/api/games/${game.id}`, {
      method: 'PUT',
      headers: adminHeaders,
      body: { maxTeams: 5 },
    });
    const failedRegen = await requestJson(
      baseUrl,
      `/api/games/${game.id}/allocations/generate`,
      { method: 'POST', headers: adminHeaders, body: {} }
    );
    assert.strictEqual(failedRegen.status, 400);
    const preservedDraft = await RouteAllocation.findById(alloc2.id).lean();
    assert.ok(preservedDraft && preservedDraft.status === 'DRAFT');

    // Stale allocation approval rejected when game config changed (maxTeams = 5 vs 2)
    const staleConfigApprove = await requestJson(
      baseUrl,
      `/api/games/${game.id}/allocations/${alloc2.id}/approve`,
      { method: 'POST', headers: adminHeaders }
    );
    assert.strictEqual(staleConfigApprove.status, 409);

    // Restore maxTeams = 2
    await requestJson(baseUrl, `/api/games/${game.id}`, {
      method: 'PUT',
      headers: adminHeaders,
      body: { maxTeams: 2 },
    });

    // Stale allocation approval rejected when progression is broken & an allocated question is deactivated
    const breakProgRes = await requestJson(
      baseUrl,
      `/api/games/${game.id}/questions/${qIds[1]}`,
      {
        method: 'PUT',
        headers: adminHeaders,
        body: { nextQuestion: null },
      }
    );
    assert.strictEqual(breakProgRes.status, 200);

    const deactTailRes = await requestJson(
      baseUrl,
      `/api/games/${game.id}/questions/${qIds[2]}/status`,
      {
        method: 'PATCH',
        headers: adminHeaders,
        body: { status: 'INACTIVE' },
      }
    );
    assert.strictEqual(deactTailRes.status, 200);

    const staleQuestionApprove = await requestJson(
      baseUrl,
      `/api/games/${game.id}/allocations/${alloc2.id}/approve`,
      { method: 'POST', headers: adminHeaders }
    );
    assert.strictEqual(staleQuestionApprove.status, 409);

    // Reactivate qIds[2] and restore Q2 -> Q3 for remaining tests
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/games/${game.id}/questions/${qIds[2]}/status`, {
          method: 'PATCH',
          headers: adminHeaders,
          body: { status: 'ACTIVE' },
        })
      ).status,
      200
    );
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/games/${game.id}/questions/${qIds[1]}`, {
          method: 'PUT',
          headers: adminHeaders,
          body: { nextQuestion: qIds[2] },
        })
      ).status,
      200
    );
    console.log('[PASS] Failed generation draft preservation & stale approval rejections (409) verified.');

    // 14. Concurrent allocation-generation requests (one succeeds 201, one gets 409 lock conflict)
    const [conc1, conc2] = await Promise.all([
      requestJson(baseUrl, `/api/games/${game.id}/allocations/generate`, {
        method: 'POST',
        headers: adminHeaders,
        body: {},
      }),
      requestJson(baseUrl, `/api/games/${game.id}/allocations/generate`, {
        method: 'POST',
        headers: adminHeaders,
        body: {},
      }),
    ]);
    const concStatuses = [conc1.status, conc2.status].sort((a, b) => a - b);
    assert.deepStrictEqual(
      concStatuses,
      [201, 409],
      `Expected [201, 409] on concurrent generate, got ${JSON.stringify(concStatuses)}`
    );
    const latestAllocs = await RouteAllocation.find({ game: game.id, status: 'DRAFT' }).lean();
    assert.strictEqual(latestAllocs.length, 1);
    const activeAllocId = String(latestAllocs[0]._id);

    // Concurrent generate vs approve race
    const [raceGen, raceApprove] = await Promise.all([
      requestJson(baseUrl, `/api/games/${game.id}/allocations/generate`, {
        method: 'POST',
        headers: adminHeaders,
        body: {},
      }),
      requestJson(baseUrl, `/api/games/${game.id}/allocations/${activeAllocId}/approve`, {
        method: 'POST',
        headers: adminHeaders,
      }),
    ]);
    assert.ok(
      (raceGen.status === 201 && raceApprove.status === 409) ||
        (raceGen.status === 409 && raceApprove.status === 200),
      `Unexpected generate-vs-approve race statuses: gen=${raceGen.status}, approve=${raceApprove.status}`
    );

    // Ensure allocation is approved for remaining lock tests if raceGen won
    let approvedAllocId = activeAllocId;
    if (raceGen.status === 201) {
      approvedAllocId = raceGen.json.allocation.id;
      const approveAfterGen = await requestJson(
        baseUrl,
        `/api/games/${game.id}/allocations/${approvedAllocId}/approve`,
        { method: 'POST', headers: adminHeaders }
      );
      assert.strictEqual(approveAfterGen.status, 200);
    }
    console.log('[PASS] 14. Concurrent generate-vs-generate & generate-vs-approve races verified.');

    // 12. Protect approved allocation against regeneration
    const regenAfterApprove = await requestJson(
      baseUrl,
      `/api/games/${game.id}/allocations/generate`,
      { method: 'POST', headers: adminHeaders, body: {} }
    );
    assert.strictEqual(regenAfterApprove.status, 409);
    console.log('[PASS] 12. Approved allocation protected against regeneration (409).');

    // 13. Start game -> allocation becomes LOCKED & protected
    await requestJson(baseUrl, `/api/games/${game.id}/open-registration`, {
      method: 'POST',
      headers: adminHeaders,
    });
    await requestJson(baseUrl, `/api/games/${game.id}/ready`, {
      method: 'POST',
      headers: adminHeaders,
    });
    const startRes = await requestJson(baseUrl, `/api/games/${game.id}/start`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.strictEqual(startRes.status, 200);

    const lockedAlloc = await RouteAllocation.findById(approvedAllocId).lean();
    assert.strictEqual(lockedAlloc.status, 'LOCKED');

    const genWhileActive = await requestJson(
      baseUrl,
      `/api/games/${game.id}/allocations/generate`,
      { method: 'POST', headers: adminHeaders, body: {} }
    );
    assert.strictEqual(genWhileActive.status, 400);
    console.log('[PASS] 13. Locked allocation after game start verified.');

    // 7, 8, 10, 15. Engine unit tests for cyclic graph, broken progression, cross-game ref, and search limit
    const id1 = new mongoose.Types.ObjectId();
    const id2 = new mongoose.Types.ObjectId();
    const id3 = new mongoose.Types.ObjectId();
    const foreignId = new mongoose.Types.ObjectId();

    // 7. Cyclic 2-node graph cannot form 3-node chain
    const cyclicResult = allocateRoutes({
      questions: [
        { _id: id1, questionId: 'Q1', status: 'ACTIVE', nextQuestion: id2 },
        { _id: id2, questionId: 'Q2', status: 'ACTIVE', nextQuestion: id1 },
        { _id: id3, questionId: 'Q3', status: 'ACTIVE', nextQuestion: null },
      ],
      numberOfRoutes: 1,
      questionsPerRoute: 3,
    });
    assert.strictEqual(cyclicResult.success, false);

    // 8 & 10. Broken / cross-game progression detected
    const brokenResult = allocateRoutes({
      questions: [
        { _id: id1, questionId: 'Q1', status: 'ACTIVE', nextQuestion: foreignId },
        { _id: id2, questionId: 'Q2', status: 'ACTIVE', nextQuestion: null },
      ],
      numberOfRoutes: 1,
      questionsPerRoute: 2,
    });
    assert.strictEqual(brokenResult.success, false);
    assert.ok(brokenResult.validationReport.missingProgressionReferences.length > 0);

    // 15. Search limit exhaustion & defensive input checks
    const limitResult = allocateRoutes({
      questions: [
        { _id: id1, questionId: 'Q1', status: 'ACTIVE', nextQuestion: id2 },
        { _id: id2, questionId: 'Q2', status: 'ACTIVE', nextQuestion: id3 },
        { _id: id3, questionId: 'Q3', status: 'ACTIVE', nextQuestion: null },
      ],
      numberOfRoutes: 1,
      questionsPerRoute: 2,
      maxSearchNodes: 0,
    });
    assert.strictEqual(limitResult.success, false);
    assert.strictEqual(limitResult.searchLimitReached, true);

    assert.strictEqual(
      allocateRoutes({ questions: [], numberOfRoutes: 0, questionsPerRoute: 2 }).invalidInput,
      true
    );
    assert.strictEqual(
      allocateRoutes({ questions: [], numberOfRoutes: 2, questionsPerRoute: -1 }).invalidInput,
      true
    );

    // Overlapping chains from a longer progression (Q1->Q2->Q3->Q4->Q5->Q6 for 2 routes of length 3)
    const nIds = Array.from({ length: 6 }, () => new mongoose.Types.ObjectId());
    const longChainQuestions = nIds.map((id, idx) => ({
      _id: id,
      questionId: `LQ${idx + 1}`,
      status: 'ACTIVE',
      nextQuestion: idx < 5 ? nIds[idx + 1] : null,
    }));
    const longChainRes = allocateRoutes({
      questions: longChainQuestions,
      numberOfRoutes: 2,
      questionsPerRoute: 3,
    });
    assert.strictEqual(longChainRes.success, true);
    assert.strictEqual(longChainRes.routes.length, 2);
    const longUsed = new Set(longChainRes.routes.flat().map((q) => String(q._id)));
    assert.strictEqual(longUsed.size, 6);

    // Backtracking test: 4-node chain (Q1->Q2->Q3->Q4) for 2 routes of length 2 ([Q2,Q3] would trap)
    const bIds = Array.from({ length: 4 }, () => new mongoose.Types.ObjectId());
    const backtrackRes = allocateRoutes({
      questions: bIds.map((id, idx) => ({
        _id: id,
        questionId: `BQ${idx + 1}`,
        status: 'ACTIVE',
        nextQuestion: idx < 3 ? bIds[idx + 1] : null,
      })),
      numberOfRoutes: 2,
      questionsPerRoute: 2,
    });
    assert.strictEqual(backtrackRes.success, true);
    assert.strictEqual(backtrackRes.routes.length, 2);
    assert.strictEqual(
      new Set(backtrackRes.routes.flat().map((q) => String(q._id))).size,
      4
    );

    const logs = await ActivityLog.find({ game: game.id }).lean();
    const eventTypes = logs.map((l) => l.eventType);
    for (const ev of [
      'ROUTE_ALLOCATION_GENERATED',
      'ROUTE_ALLOCATION_REGENERATED',
      'ROUTE_ALLOCATION_APPROVED',
    ]) {
      assert.ok(eventTypes.includes(ev), `Missing ActivityLog event: ${ev}`);
    }

    console.log('[PASS] 7,8,10,15. Cycle, broken/cross-game ref, search limit, and ActivityLogs verified.');

    // --- Phase 5 Final Fixes: Lock Fencing, Renewal, Concurrency & Rollback Tests ---
    const lockGameRes = await requestJson(baseUrl, '/api/games', {
      method: 'POST',
      headers: adminHeaders,
      body: {
        name: 'Locking & Race Hunt',
        gameDate: '2026-12-28',
        registrationDeadline: '2026-12-22',
        startTime: '10:00',
        maxTeams: 1,
        maxPlayersPerTeam: 4,
        questionsPerTeam: 2,
        duration: 60,
      },
    });
    const lockGameId = lockGameRes.json.game.id;

    const lockMarkers = await Promise.all(
      Array.from({ length: 3 }, (_, idx) =>
        Marker.create({
          name: `Lock Marker ${idx + 1}`,
          identifier: `MK_LOCK_${idx + 1}`,
          referenceImagePath: `/uploads/lm${idx + 1}.jpg`,
          mindTargetPath: `/uploads/lm${idx + 1}.mind`,
          location: loc._id,
        })
      )
    );

    const lq1 = (
      await requestJson(baseUrl, `/api/games/${lockGameId}/questions`, {
        method: 'POST',
        headers: adminHeaders,
        body: {
          title: 'LQ1',
          questionText: 'Lock Q1',
          correctAnswer: 'A1',
          markerId: lockMarkers[0]._id,
          locationId: loc._id,
        },
      })
    ).json.question;
    const lq2 = (
      await requestJson(baseUrl, `/api/games/${lockGameId}/questions`, {
        method: 'POST',
        headers: adminHeaders,
        body: {
          title: 'LQ2',
          questionText: 'Lock Q2',
          correctAnswer: 'A2',
          markerId: lockMarkers[1]._id,
          locationId: loc._id,
        },
      })
    ).json.question;
    await requestJson(baseUrl, `/api/games/${lockGameId}/questions/${lq1.id}`, {
      method: 'PUT',
      headers: adminHeaders,
      body: { nextQuestion: lq2.id },
    });

    const lockDraftRes = await requestJson(
      baseUrl,
      `/api/games/${lockGameId}/allocations/generate`,
      { method: 'POST', headers: adminHeaders, body: {} }
    );
    assert.strictEqual(lockDraftRes.status, 201);
    const lockDraftId = lockDraftRes.json.allocation.id;

    // 1. Concurrent game config update (maxTeams) vs allocation approval
    const [cfgUpdateRes, cfgApproveRes] = await Promise.all([
      requestJson(baseUrl, `/api/games/${lockGameId}`, {
        method: 'PUT',
        headers: adminHeaders,
        body: { maxTeams: 2 },
      }),
      requestJson(baseUrl, `/api/games/${lockGameId}/allocations/${lockDraftId}/approve`, {
        method: 'POST',
        headers: adminHeaders,
      }),
    ]);
    assert.ok(
      [200, 409].includes(cfgUpdateRes.status) && [200, 409].includes(cfgApproveRes.status),
      `Unexpected config-vs-approve statuses: cfg=${cfgUpdateRes.status}, approve=${cfgApproveRes.status}`
    );
    const postCfgGame = await Game.findById(lockGameId).lean();
    const postCfgAlloc = await RouteAllocation.findById(lockDraftId).lean();
    if (postCfgAlloc.status === 'APPROVED') {
      assert.strictEqual(postCfgGame.configuration.maxTeams, postCfgAlloc.numberOfRoutes);
    }

    // Restore maxTeams = 1 & ensure APPROVED for READY -> ACTIVE race test
    if (postCfgGame.configuration.maxTeams !== 1) {
      await Game.updateOne({ _id: lockGameId }, { $set: { 'configuration.maxTeams': 1 } });
    }
    if (postCfgAlloc.status !== 'APPROVED') {
      const appRes = await requestJson(
        baseUrl,
        `/api/games/${lockGameId}/allocations/${lockDraftId}/approve`,
        { method: 'POST', headers: adminHeaders }
      );
      assert.strictEqual(appRes.status, 200);
    }

    // Create a fresh game for READY -> ACTIVE vs approval race
    const startRaceGameId = (
      await requestJson(baseUrl, '/api/games', {
        method: 'POST',
        headers: adminHeaders,
        body: {
          name: 'Start Race Hunt',
          gameDate: '2026-12-29',
          registrationDeadline: '2026-12-22',
          startTime: '10:00',
          maxTeams: 1,
          maxPlayersPerTeam: 4,
          questionsPerTeam: 1,
          duration: 60,
        },
      })
    ).json.game.id;
    const srMarker = await Marker.create({
      name: 'SR Marker',
      identifier: 'MK_SR_1',
      referenceImagePath: '/uploads/sr1.jpg',
      mindTargetPath: '/uploads/sr1.mind',
      location: loc._id,
    });
    await requestJson(baseUrl, `/api/games/${startRaceGameId}/questions`, {
      method: 'POST',
      headers: adminHeaders,
      body: {
        title: 'SRQ1',
        questionText: 'SR Q1',
        correctAnswer: 'A',
        markerId: srMarker._id,
        locationId: loc._id,
      },
    });
    const srAllocId = (
      await requestJson(baseUrl, `/api/games/${startRaceGameId}/allocations/generate`, {
        method: 'POST',
        headers: adminHeaders,
        body: {},
      })
    ).json.allocation.id;
    await requestJson(baseUrl, `/api/games/${startRaceGameId}/open-registration`, {
      method: 'POST',
      headers: adminHeaders,
    });
    await requestJson(baseUrl, `/api/games/${startRaceGameId}/ready`, {
      method: 'POST',
      headers: adminHeaders,
    });

    // 2. Concurrent READY -> ACTIVE vs approve
    const [raceStartRes, raceApproveRes] = await Promise.all([
      requestJson(baseUrl, `/api/games/${startRaceGameId}/start`, {
        method: 'POST',
        headers: adminHeaders,
      }),
      requestJson(baseUrl, `/api/games/${startRaceGameId}/allocations/${srAllocId}/approve`, {
        method: 'POST',
        headers: adminHeaders,
      }),
    ]);
    assert.strictEqual(raceStartRes.status, 200);
    assert.ok([400, 409].includes(raceApproveRes.status));
    const finalSrAlloc = await RouteAllocation.findById(srAllocId).lean();
    assert.notStrictEqual(finalSrAlloc.status, 'APPROVED');

    // 3. Concurrent question creation (with nextQuestion) vs target deactivation
    const qRaceGameId = (
      await requestJson(baseUrl, '/api/games', {
        method: 'POST',
        headers: adminHeaders,
        body: {
          name: 'Question Race Hunt',
          gameDate: '2026-12-29',
          registrationDeadline: '2026-12-22',
          startTime: '10:00',
          maxTeams: 1,
          maxPlayersPerTeam: 4,
          questionsPerTeam: 2,
          duration: 60,
        },
      })
    ).json.game.id;
    const qrM1 = await Marker.create({
      name: 'QR M1',
      identifier: 'MK_QR_1',
      referenceImagePath: '/uploads/qr1.jpg',
      mindTargetPath: '/uploads/qr1.mind',
      location: loc._id,
    });
    const qrM2 = await Marker.create({
      name: 'QR M2',
      identifier: 'MK_QR_2',
      referenceImagePath: '/uploads/qr2.jpg',
      mindTargetPath: '/uploads/qr2.mind',
      location: loc._id,
    });
    const targetQ = (
      await requestJson(baseUrl, `/api/games/${qRaceGameId}/questions`, {
        method: 'POST',
        headers: adminHeaders,
        body: {
          title: 'Target Q',
          questionText: 'Target',
          correctAnswer: 'Ans',
          markerId: qrM1._id,
          locationId: loc._id,
        },
      })
    ).json.question;

    const [qCreateRace, qDeactRace] = await Promise.all([
      requestJson(baseUrl, `/api/games/${qRaceGameId}/questions`, {
        method: 'POST',
        headers: adminHeaders,
        body: {
          title: 'Source Q',
          questionText: 'Source',
          correctAnswer: 'Ans',
          markerId: qrM2._id,
          locationId: loc._id,
          nextQuestion: targetQ.id,
        },
      }),
      requestJson(baseUrl, `/api/games/${qRaceGameId}/questions/${targetQ.id}/status`, {
        method: 'PATCH',
        headers: adminHeaders,
        body: { status: 'INACTIVE' },
      }),
    ]);
    assert.ok(
      (qCreateRace.status === 201 && qDeactRace.status === 409) ||
        (qCreateRace.status === 400 && qDeactRace.status === 200) ||
        (qCreateRace.status === 409 && qDeactRace.status === 200),
      `Unexpected question race: create=${qCreateRace.status}, deact=${qDeactRace.status}`
    );
    console.log('[PASS] Concurrent config-vs-approve, start-vs-approve, and create-vs-deactivate races verified.');

    // 4, 5, 6. Expired lock reclamation, old holder cannot release newer lock, old holder cannot commit
    const shortLock1 = await acquireGameLock(qRaceGameId, 'TEST_SHORT', {
      ttlMs: 50,
      heartbeatMs: 5000,
    });
    await sleep(80);
    const shortLock2 = await acquireGameLock(qRaceGameId, 'TEST_RECLAIM', {
      ttlMs: 5000,
      heartbeatMs: 2000,
    });
    assert.ok(shortLock2.fenceVersion > shortLock1.fenceVersion);

    // Old holder cannot release newer lock
    await releaseGameLock(qRaceGameId, shortLock1.token);
    await shortLock2.assertLockActive();

    // Old holder cannot commit after reclamation
    let staleRejected = false;
    try {
      await shortLock1.assertLockActive();
    } catch (err) {
      staleRejected = err.statusCode === 409;
    }
    assert.strictEqual(staleRejected, true);
    await releaseGameLock(qRaceGameId, shortLock2);

    // 7. Lock renewal during a long-running operation
    const longLock = await acquireGameLock(qRaceGameId, 'TEST_RENEW', {
      ttlMs: 120,
      heartbeatMs: 30,
    });
    await sleep(180);
    await longLock.assertLockActive();
    assert.strictEqual(longLock.hasRenewalFailed(), false);
    await releaseGameLock(qRaceGameId, longLock);

    // 8. Failed lock renewal aborts the operation
    const failRenewLock = await acquireGameLock(qRaceGameId, 'TEST_FAIL_RENEW', {
      ttlMs: 120,
      heartbeatMs: 25,
    });
    await Game.updateOne(
      { _id: qRaceGameId },
      { $set: { 'allocationLock.token': 'hijacked-token' } }
    );
    await sleep(60);
    assert.strictEqual(failRenewLock.hasRenewalFailed(), true);
    let abortedOnRenewFail = false;
    try {
      await failRenewLock.assertLockActive();
    } catch (err) {
      abortedOnRenewFail = err.statusCode === 409;
    }
    assert.strictEqual(abortedOnRenewFail, true);
    failRenewLock.stopHeartbeat();
    await Game.updateOne(
      { _id: qRaceGameId },
      { $set: { 'allocationLock.token': null, 'allocationLock.expiresAt': null } }
    );

    // 9. Rollback failure is logged and surfaced appropriately
    const origConsoleError = console.error;
    const capturedErrors = [];
    console.error = (...args) => capturedErrors.push(args);
    let rollbackErrCaught = null;
    try {
      await restorePreviousDraft(
        qRaceGameId,
        { allocationId: 'ALLOC-TEST-FAIL' },
        null,
        new Error('Simulated primary write error')
      );
    } catch (err) {
      rollbackErrCaught = err;
    } finally {
      console.error = origConsoleError;
    }
    assert.ok(rollbackErrCaught && rollbackErrCaught.statusCode === 500);
    assert.ok(capturedErrors.length > 0);

    // 10. Lock cleanup after exception
    const badGenRes = await requestJson(
      baseUrl,
      `/api/games/${qRaceGameId}/allocations/generate`,
      { method: 'POST', headers: adminHeaders, body: {} }
    );
    assert.strictEqual(badGenRes.status, 400);
    const cleanedGame = await Game.findById(qRaceGameId).select('allocationLock').lean();
    assert.strictEqual(cleanedGame.allocationLock.token, null);
    console.log('[PASS] Lock expiration, fencing, renewal, abort, rollback visibility, and exception cleanup verified.');

    console.log('--- All Phase 5 Route Allocation tests passed! ---');
  } finally {
    await closeServer(server);
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
};

run().catch(async (err) => {
  console.error('Route Allocation verification failed:', err);
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase().catch(() => {});
    await mongoose.disconnect().catch(() => {});
  }
  process.exit(1);
});
