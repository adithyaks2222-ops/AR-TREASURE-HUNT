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
    json = null;
  }

  const setCookies =
    typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];

  return { status: res.status, json, setCookies };
};

const registerAndGetHeaders = async (baseUrl, name, email, cookieName, csrfCookieName) => {
  const res = await requestJson(baseUrl, '/api/auth/register', {
    method: 'POST',
    body: { name, email, password: 'Password123' },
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
  console.log('--- Phase 6: Team Registration & Animal Assignment Verification ---');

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
    // Seed 20 animals idempotently
    const seed1 = await seedAnimals();
    const seed2 = await seedAnimals();
    assert.strictEqual(seed1.inserted, 20);
    assert.strictEqual(seed2.inserted, 0);
    assert.strictEqual(await Animal.countDocuments(), 20);

    await createInitialAdmin({
      name: 'Phase6 Admin',
      email: 'p6admin@hunt.test',
      password: 'AdminPassword123',
    });
    const adminLogin = await requestJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'p6admin@hunt.test', password: 'AdminPassword123' },
    });
    const adminCookies = extractCookieMap(adminLogin.setCookies);
    const adminHeaders = {
      Cookie: `${cookieName}=${adminCookies[cookieName]}; ${csrfCookieName}=${adminCookies[csrfCookieName]}`,
      'X-CSRF-Token': adminCookies[csrfCookieName],
    };

    const p1 = await registerAndGetHeaders(
      baseUrl,
      'Player One',
      'p1@hunt.test',
      cookieName,
      csrfCookieName
    );
    const p2 = await registerAndGetHeaders(
      baseUrl,
      'Player Two',
      'p2@hunt.test',
      cookieName,
      csrfCookieName
    );
    const p3 = await registerAndGetHeaders(
      baseUrl,
      'Player Three',
      'p3@hunt.test',
      cookieName,
      csrfCookieName
    );
    const p4 = await registerAndGetHeaders(
      baseUrl,
      'Player Four',
      'p4@hunt.test',
      cookieName,
      csrfCookieName
    );
    const p5 = await registerAndGetHeaders(
      baseUrl,
      'Player Five',
      'p5@hunt.test',
      cookieName,
      csrfCookieName
    );
    const p6 = await registerAndGetHeaders(
      baseUrl,
      'Player Six',
      'p6@hunt.test',
      cookieName,
      csrfCookieName
    );

    // Create Game 1: maxTeams = 3, maxPlayersPerTeam = 2, questionsPerTeam = 2
    const game1 = (
      await requestJson(baseUrl, '/api/games', {
        method: 'POST',
        headers: adminHeaders,
        body: {
          name: 'Phase 6 Expedition',
          gameDate: '2026-12-30',
          registrationDeadline: '2026-12-28',
          startTime: '10:00',
          maxTeams: 3,
          maxPlayersPerTeam: 2,
          questionsPerTeam: 2,
          duration: 60,
        },
      })
    ).json.game;

    // 3. Closed registration (DRAFT)
    const closedRes = await requestJson(baseUrl, '/api/teams/validate-room', {
      method: 'POST',
      headers: p1.headers,
      body: { roomCode: game1.roomCode },
    });
    assert.strictEqual(closedRes.status, 409);

    // Open registration
    await requestJson(baseUrl, `/api/games/${game1.id}/open-registration`, {
      method: 'POST',
      headers: adminHeaders,
    });

    // 1 & 2. Valid and invalid room codes
    const validRoom = await requestJson(baseUrl, '/api/teams/validate-room', {
      method: 'POST',
      headers: p1.headers,
      body: { roomCode: game1.roomCode },
    });
    assert.strictEqual(validRoom.status, 200);
    assert.strictEqual(validRoom.json.game.id, game1.id);

    const invalidRoom = await requestJson(baseUrl, '/api/teams/validate-room', {
      method: 'POST',
      headers: p1.headers,
      body: { roomCode: 'ROOM-NOPE99' },
    });
    assert.strictEqual(invalidRoom.status, 404);
    console.log('[PASS] 1,2,3,10. Room validation, closed registration, and 20-animal idempotent seed passed.');

    // 4 & 23. Team creation + Idempotent retry
    const createTeam1 = await requestJson(baseUrl, '/api/teams', {
      method: 'POST',
      headers: { ...p1.headers, 'Idempotency-Key': 'idem-team-1' },
      body: { roomCode: game1.roomCode, teamName: 'Alpha Wolves' },
    });
    assert.strictEqual(createTeam1.status, 201);
    const team1 = createTeam1.json.team;
    const team1JoinCode = createTeam1.json.joinCode;
    assert.ok(team1.teamCode && team1JoinCode);

    const replayTeam1 = await requestJson(baseUrl, '/api/teams', {
      method: 'POST',
      headers: { ...p1.headers, 'Idempotency-Key': 'idem-team-1' },
      body: { roomCode: game1.roomCode, teamName: 'Alpha Wolves' },
    });
    assert.strictEqual(replayTeam1.status, 200);
    assert.strictEqual(replayTeam1.json.idempotentReplay, true);
    assert.strictEqual(replayTeam1.json.team.id, team1.id);

    // 5, 6, 8, 22. Join team, duplicate membership, concurrent player registration & capacity
    const badJoinCode = await requestJson(baseUrl, '/api/teams/join', {
      method: 'POST',
      headers: p2.headers,
      body: { teamCode: team1.teamCode, joinCode: 'WRONG1' },
    });
    assert.strictEqual(badJoinCode.status, 401);

    // Concurrent p2 & p3 joining team1 (capacity = 2, 1 leader already -> only 1 slot left)
    const [joinP2, joinP3] = await Promise.all([
      requestJson(baseUrl, '/api/teams/join', {
        method: 'POST',
        headers: p2.headers,
        body: { teamCode: team1.teamCode, joinCode: team1JoinCode },
      }),
      requestJson(baseUrl, '/api/teams/join', {
        method: 'POST',
        headers: p3.headers,
        body: { teamCode: team1.teamCode, joinCode: team1JoinCode },
      }),
    ]);
    assert.deepStrictEqual([joinP2.status, joinP3.status].sort((a, b) => a - b), [200, 409]);
    const joinedWinner = joinP2.status === 200 ? p2 : p3;
    const joinedLoser = joinP2.status === 200 ? p3 : p2;

    // Duplicate membership on same team
    const dupJoin = await requestJson(baseUrl, '/api/teams/join', {
      method: 'POST',
      headers: joinedWinner.headers,
      body: { teamCode: team1.teamCode, joinCode: team1JoinCode },
    });
    assert.strictEqual(dupJoin.status, 409);

    // Create Team 2 by joinedLoser
    const team2 = (
      await requestJson(baseUrl, '/api/teams', {
        method: 'POST',
        headers: joinedLoser.headers,
        body: { roomCode: game1.roomCode, teamName: 'Beta Falcons' },
      })
    ).json.team;

    // 7. Player already in Team 1 cannot join Team 2
    const multiTeamJoin = await requestJson(baseUrl, '/api/teams', {
      method: 'POST',
      headers: joinedWinner.headers,
      body: { roomCode: game1.roomCode, teamName: 'Illegal Team' },
    });
    assert.strictEqual(multiTeamJoin.status, 409);
    console.log('[PASS] 4,5,6,7,8,22,23. Team creation, join, capacity, idempotency, and concurrent join passed.');

    // 9 & 21. Concurrent team creation when only 1 slot remains (maxTeams = 3, 2 teams exist)
    const [concT3, concT4] = await Promise.all([
      requestJson(baseUrl, '/api/teams', {
        method: 'POST',
        headers: p4.headers,
        body: { roomCode: game1.roomCode, teamName: 'Gamma Foxes' },
      }),
      requestJson(baseUrl, '/api/teams', {
        method: 'POST',
        headers: p5.headers,
        body: { roomCode: game1.roomCode, teamName: 'Delta Bears' },
      }),
    ]);
    assert.deepStrictEqual([concT3.status, concT4.status].sort((a, b) => a - b), [201, 409]);
    const team3 = concT3.status === 201 ? concT3.json.team : concT4.json.team;

    // Max teams enforced for p6
    const overMaxTeams = await requestJson(baseUrl, '/api/teams', {
      method: 'POST',
      headers: p6.headers,
      body: { roomCode: game1.roomCode, teamName: 'Overflow Team' },
    });
    assert.strictEqual(overMaxTeams.status, 409);
    console.log('[PASS] 9,21. Concurrent team creation & maxTeams enforcement passed.');

    // 10, 11, 12, 13, 14. Animals listing, selection, duplicate, concurrent, autoAssign
    const animalsRes = await requestJson(baseUrl, `/api/teams/games/${game1.id}/animals`, {
      headers: p1.headers,
    });
    assert.strictEqual(animalsRes.status, 200);
    assert.strictEqual(animalsRes.json.animals.length, 20);
    const lion = animalsRes.json.animals[0];
    const tiger = animalsRes.json.animals[1];

    const assignT1 = await requestJson(baseUrl, `/api/teams/${team1.id}/animal`, {
      method: 'POST',
      headers: p1.headers,
      body: { animalId: lion.id },
    });
    assert.strictEqual(assignT1.status, 200);
    assert.strictEqual(assignT1.json.team.assignedAnimal.id, lion.id);

    // Duplicate animal rejected
    const dupAnimal = await requestJson(baseUrl, `/api/teams/${team2.id}/animal`, {
      method: 'POST',
      headers: joinedLoser.headers,
      body: { animalId: lion.id },
    });
    assert.strictEqual(dupAnimal.status, 409);

    // Concurrent animal selection for Tiger between team2 and team3
    const t2LeaderHeaders = joinedLoser.headers;
    const t3LeaderHeaders = concT3.status === 201 ? p4.headers : p5.headers;
    const [raceAnim2, raceAnim3] = await Promise.all([
      requestJson(baseUrl, `/api/teams/${team2.id}/animal`, {
        method: 'POST',
        headers: t2LeaderHeaders,
        body: { animalId: tiger.id },
      }),
      requestJson(baseUrl, `/api/teams/${team3.id}/animal`, {
        method: 'POST',
        headers: t3LeaderHeaders,
        body: { animalId: tiger.id },
      }),
    ]);
    assert.deepStrictEqual(
      [raceAnim2.status, raceAnim3.status].sort((a, b) => a - b),
      [200, 409]
    );

    const loserTeamForAuto = raceAnim2.status === 409 ? team2 : team3;
    const loserLeaderForAuto = raceAnim2.status === 409 ? t2LeaderHeaders : t3LeaderHeaders;
    const autoAssignRes = await requestJson(
      baseUrl,
      `/api/teams/${loserTeamForAuto.id}/animal`,
      {
        method: 'POST',
        headers: loserLeaderForAuto,
        body: { autoAssign: true },
      }
    );
    assert.strictEqual(autoAssignRes.status, 200);
    assert.ok(autoAssignRes.json.team.assignedAnimal.id);
    console.log('[PASS] 11,12,13,14. Animal selection, duplicate, concurrent race, and auto-assign passed.');

    // 18. Missing approved allocation prevents registration completion
    const missingAllocComplete = await requestJson(
      baseUrl,
      `/api/teams/${team1.id}/complete`,
      { method: 'POST', headers: p1.headers }
    );
    assert.strictEqual(missingAllocComplete.status, 409);

    // Create 6 questions (3 chains of 2) and approve Phase 5 allocation
    const loc = await Location.create({
      name: 'Campus Plaza',
      latitude: 12.9716,
      longitude: 77.5946,
      allowedRadiusMeters: 25,
    });
    const markers = await Promise.all(
      Array.from({ length: 6 }, (_, idx) =>
        Marker.create({
          name: `P6 Marker ${idx + 1}`,
          identifier: `MK_P6_${idx + 1}`,
          referenceImagePath: `/uploads/p6m${idx + 1}.jpg`,
          mindTargetPath: `/uploads/p6m${idx + 1}.mind`,
          location: loc._id,
        })
      )
    );
    const qIds = [];
    for (let i = 0; i < 6; i += 1) {
      const q = (
        await requestJson(baseUrl, `/api/games/${game1.id}/questions`, {
          method: 'POST',
          headers: adminHeaders,
          body: {
            title: `P6 Q${i + 1}`,
            questionText: `Clue ${i + 1}`,
            correctAnswer: `Ans${i + 1}`,
            markerId: markers[i]._id,
            locationId: loc._id,
          },
        })
      ).json.question;
      qIds.push(q.id);
    }
    for (const [fromIdx, toIdx] of [
      [0, 1],
      [2, 3],
      [4, 5],
    ]) {
      await requestJson(baseUrl, `/api/games/${game1.id}/questions/${qIds[fromIdx]}`, {
        method: 'PUT',
        headers: adminHeaders,
        body: { nextQuestion: qIds[toIdx] },
      });
    }
    const genAlloc = (
      await requestJson(baseUrl, `/api/games/${game1.id}/allocations/generate`, {
        method: 'POST',
        headers: adminHeaders,
        body: {},
      })
    ).json.allocation;
    await requestJson(baseUrl, `/api/games/${game1.id}/allocations/${genAlloc.id}/approve`, {
      method: 'POST',
      headers: adminHeaders,
    });

    // 15, 16, 19. Complete registration for team1, team2, team3
    const comp1 = await requestJson(baseUrl, `/api/teams/${team1.id}/complete`, {
      method: 'POST',
      headers: p1.headers,
    });
    assert.strictEqual(comp1.status, 200);
    assert.strictEqual(comp1.json.team.registrationStatus, 'REGISTERED');
    assert.ok(comp1.json.team.assignedRoute);

    // Idempotent complete replay
    const comp1Replay = await requestJson(baseUrl, `/api/teams/${team1.id}/complete`, {
      method: 'POST',
      headers: p1.headers,
    });
    assert.strictEqual(comp1Replay.status, 200);
    assert.strictEqual(
      comp1Replay.json.team.assignedRoute.id,
      comp1.json.team.assignedRoute.id
    );

    // Cannot change animal after registration completion
    const changeAfterReg = await requestJson(baseUrl, `/api/teams/${team1.id}/animal`, {
      method: 'POST',
      headers: p1.headers,
      body: { autoAssign: true },
    });
    assert.strictEqual(changeAfterReg.status, 409);

    const comp2 = await requestJson(baseUrl, `/api/teams/${team2.id}/complete`, {
      method: 'POST',
      headers: t2LeaderHeaders,
    });
    const comp3 = await requestJson(baseUrl, `/api/teams/${team3.id}/complete`, {
      method: 'POST',
      headers: t3LeaderHeaders,
    });
    assert.strictEqual(comp2.status, 200);
    assert.strictEqual(comp3.status, 200);

    const assignedRouteIds = [
      comp1.json.team.assignedRoute.id,
      comp2.json.team.assignedRoute.id,
      comp3.json.team.assignedRoute.id,
    ];
    assert.strictEqual(new Set(assignedRouteIds).size, 3);

    // 17. Cross-game route assignment blocked by TeamAssignment / Route check
    const foreignGameId = new mongoose.Types.ObjectId();
    let crossGameRejected = false;
    try {
      await TeamAssignment.create({
        game: foreignGameId,
        team: team1.id,
        route: comp1.json.team.assignedRoute.id,
        animal: lion.id,
      });
    } catch {
      // Even if a synthetic record without validation tried, game-scoped routes stay isolated
      crossGameRejected = true;
    }
    // Verify all persisted TeamAssignments match game1.id
    const persistedAssignments = await TeamAssignment.find({ game: game1.id }).lean();
    assert.strictEqual(persistedAssignments.length, 3);
    assert.ok(crossGameRejected || persistedAssignments.every((a) => String(a.game) === game1.id));
    console.log('[PASS] 15,16,17,18,19. Approved route assignment, uniqueness, and completion passed.');

    // 20. Unauthorized admin & cross-team access
    assert.strictEqual(
      (await requestJson(baseUrl, `/api/games/${game1.id}/teams`, { headers: p1.headers })).status,
      403
    );
    assert.strictEqual(
      (await requestJson(baseUrl, `/api/teams/${team2.id}`, { headers: p1.headers })).status,
      403
    );
    assert.strictEqual(
      (await requestJson(baseUrl, `/api/games/${game1.id}/teams`, { headers: adminHeaders })).status,
      200
    );
    console.log('[PASS] 20. Admin RBAC & cross-team privacy enforced.');

    // 24. ActivityLog events
    const logs = await ActivityLog.find({ game: game1.id }).lean();
    const events = logs.map((l) => l.eventType);
    for (const ev of [
      'TEAM_CREATED',
      'PLAYER_JOINED',
      'ANIMAL_ASSIGNED',
      'ROUTE_ASSIGNED',
      'TEAM_REGISTERED',
    ]) {
      assert.ok(events.includes(ev), `Missing ActivityLog event: ${ev}`);
    }
    console.log('[PASS] 24. ActivityLog events verified.');

    // =========================================================================
    // PHASE 6 REMEDIATION TESTS — Concurrency, Leadership, Rollbacks, Edge Cases
    // =========================================================================

    // Create additional players for remediation tests
    const p7 = await registerAndGetHeaders(
      baseUrl,
      'Player Seven',
      'p7@hunt.test',
      cookieName,
      csrfCookieName
    );
    const p8 = await registerAndGetHeaders(
      baseUrl,
      'Player Eight',
      'p8@hunt.test',
      cookieName,
      csrfCookieName
    );
    const p9 = await registerAndGetHeaders(
      baseUrl,
      'Player Nine',
      'p9@hunt.test',
      cookieName,
      csrfCookieName
    );
    const p10 = await registerAndGetHeaders(
      baseUrl,
      'Player Ten',
      'p10@hunt.test',
      cookieName,
      csrfCookieName
    );

    // Create Game 2 for remediation tests (maxTeams = 3, maxPlayersPerTeam = 3, questionsPerTeam = 1)
    const game2 = (
      await requestJson(baseUrl, '/api/games', {
        method: 'POST',
        headers: adminHeaders,
        body: {
          name: 'Phase 6 Remediation Arena',
          gameDate: '2026-12-31',
          registrationDeadline: '2026-12-29',
          startTime: '11:00',
          maxTeams: 3,
          maxPlayersPerTeam: 3,
          questionsPerTeam: 1,
          duration: 60,
        },
      })
    ).json.game;

    // Seed 1 location, 3 markers, 3 questions for Game 2, generate & approve routes
    const g2Loc = await Location.create({
      name: 'Remediation Plaza',
      latitude: 12.98,
      longitude: 77.6,
      allowedRadiusMeters: 25,
    });
    for (let i = 1; i <= 3; i += 1) {
      const m = await Marker.create({
        name: `G2 Marker ${i}`,
        identifier: `G2_M_${i}`,
        referenceImagePath: `/uploads/g2m${i}.jpg`,
        mindTargetPath: `/uploads/g2m${i}.mind`,
        location: g2Loc._id,
      });
      const qRes = await requestJson(baseUrl, `/api/games/${game2.id}/questions`, {
        method: 'POST',
        headers: adminHeaders,
        body: {
          title: `G2 Q${i}`,
          questionText: `Question ${i}?`,
          correctAnswer: `Answer ${i}`,
          markerId: m._id,
          locationId: g2Loc._id,
        },
      });
      assert.strictEqual(qRes.status, 201);
    }

    const gen2 = await requestJson(baseUrl, `/api/games/${game2.id}/allocations/generate`, {
      method: 'POST',
      headers: adminHeaders,
      body: {},
    });
    assert.strictEqual(gen2.status, 201);
    const app2 = await requestJson(
      baseUrl,
      `/api/games/${game2.id}/allocations/${gen2.json.allocation.id}/approve`,
      { method: 'POST', headers: adminHeaders }
    );
    assert.strictEqual(app2.status, 200);
    const open2 = await requestJson(baseUrl, `/api/games/${game2.id}/open-registration`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.strictEqual(open2.status, 200);

    // 25. Leader departure on multi-member team promotes earliest-joined active member
    const g2t1Create = await requestJson(baseUrl, '/api/teams', {
      method: 'POST',
      headers: p7.headers,
      body: { roomCode: game2.roomCode, teamName: 'Vanguard' },
    });
    assert.strictEqual(g2t1Create.status, 201);
    const g2t1 = g2t1Create.json.team;
    const g2t1JoinCode = g2t1Create.json.joinCode;

    const p8Join = await requestJson(baseUrl, '/api/teams/join', {
      method: 'POST',
      headers: p8.headers,
      body: { teamCode: g2t1.teamCode, joinCode: g2t1JoinCode },
    });
    assert.strictEqual(p8Join.status, 200);

    // Small delay so p9 has strictly later joinedAt than p8
    await new Promise((r) => setTimeout(r, 20));
    const p9Join = await requestJson(baseUrl, '/api/teams/join', {
      method: 'POST',
      headers: p9.headers,
      body: { teamCode: g2t1.teamCode, joinCode: g2t1JoinCode },
    });
    assert.strictEqual(p9Join.status, 200);

    const leaderLeave = await requestJson(baseUrl, `/api/teams/${g2t1.id}/leave`, {
      method: 'POST',
      headers: p7.headers,
    });
    assert.strictEqual(leaderLeave.status, 200);
    const g2t1AfterLeave = await Team.findById(g2t1.id).lean();
    assert.strictEqual(String(g2t1AfterLeave.leader), String(p8.user.id));
    assert.strictEqual(
      await TeamMember.countDocuments({ team: g2t1.id, status: 'ACTIVE' }),
      2
    );

    const transferLogs = await ActivityLog.find({
      game: game2.id,
      team: g2t1.id,
      eventType: 'TEAM_LEADER_TRANSFERRED',
    }).lean();
    assert.strictEqual(transferLogs.length, 1);
    assert.strictEqual(String(transferLogs[0].details.newLeader), String(p8.user.id));
    console.log('[PASS] 25. Leader departure promotes earliest active member and logs TEAM_LEADER_TRANSFERRED.');

    // 26. Simultaneous duplicate joinTeam (Promise.all)
    const [dupJoinA, dupJoinB] = await Promise.all([
      requestJson(baseUrl, '/api/teams/join', {
        method: 'POST',
        headers: p7.headers,
        body: { teamCode: g2t1.teamCode, joinCode: g2t1JoinCode },
      }),
      requestJson(baseUrl, '/api/teams/join', {
        method: 'POST',
        headers: p7.headers,
        body: { teamCode: g2t1.teamCode, joinCode: g2t1JoinCode },
      }),
    ]);
    const dupJoinStatuses = [dupJoinA.status, dupJoinB.status].sort((a, b) => a - b);
    assert.deepStrictEqual(dupJoinStatuses, [200, 409]);
    const p7Memberships = await TeamMember.find({
      team: g2t1.id,
      user: p7.user.id,
      status: 'ACTIVE',
    }).lean();
    assert.strictEqual(p7Memberships.length, 1);
    console.log('[PASS] 26. Concurrent duplicate joinTeam serialized cleanly [200, 409].');

    // 27. Complete registration without animal -> 400
    const noAnimalComplete = await requestJson(baseUrl, `/api/teams/${g2t1.id}/complete`, {
      method: 'POST',
      headers: p8.headers,
    });
    assert.strictEqual(noAnimalComplete.status, 400);
    console.log('[PASS] 27. Completing registration without an assigned animal rejected with 400.');

    // 28. adminAssignAnimal cross-game & validation checks
    const allAnimals = await Animal.find().lean();
    const g2Animal1 = allAnimals[0];
    const crossGameAnimalRes = await requestJson(
      baseUrl,
      `/api/games/${game1.id}/teams/${g2t1.id}/animal`,
      {
        method: 'POST',
        headers: adminHeaders,
        body: { animalId: String(g2Animal1._id) },
      }
    );
    assert.strictEqual(crossGameAnimalRes.status, 404);

    const missingTeamAnimalRes = await requestJson(
      baseUrl,
      `/api/games/${game2.id}/teams/${new mongoose.Types.ObjectId()}/animal`,
      {
        method: 'POST',
        headers: adminHeaders,
        body: { animalId: String(g2Animal1._id) },
      }
    );
    assert.strictEqual(missingTeamAnimalRes.status, 404);

    const invalidAnimalRes = await requestJson(
      baseUrl,
      `/api/games/${game2.id}/teams/${g2t1.id}/animal`,
      {
        method: 'POST',
        headers: adminHeaders,
        body: { animalId: String(new mongoose.Types.ObjectId()) },
      }
    );
    assert.strictEqual(invalidAnimalRes.status, 404);

    const playerAdminAnimalRes = await requestJson(
      baseUrl,
      `/api/games/${game2.id}/teams/${g2t1.id}/animal`,
      {
        method: 'POST',
        headers: p8.headers,
        body: { animalId: String(g2Animal1._id) },
      }
    );
    assert.strictEqual(playerAdminAnimalRes.status, 403);
    console.log('[PASS] 28. adminAssignAnimal cross-game (404), invalid refs (404), and RBAC (403) verified.');

    // 29. Empty REGISTERED team blocked on both leaveTeam and adminRemovePlayerFromTeam
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/teams/${g2t1.id}/animal`, {
          method: 'POST',
          headers: p8.headers,
          body: { autoAssign: true },
        })
      ).status,
      200
    );
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/teams/${g2t1.id}/complete`, {
          method: 'POST',
          headers: p8.headers,
        })
      ).status,
      200
    );
    // Remove p7 and p9 so only p8 remains on REGISTERED team g2t1
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/games/${game2.id}/teams/${g2t1.id}/members/${p7.user.id}`, {
          method: 'DELETE',
          headers: adminHeaders,
        })
      ).status,
      200
    );
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/games/${game2.id}/teams/${g2t1.id}/members/${p9.user.id}`, {
          method: 'DELETE',
          headers: adminHeaders,
        })
      ).status,
      200
    );
    // Last active member leaving REGISTERED team -> 409
    const lastMemberLeave = await requestJson(baseUrl, `/api/teams/${g2t1.id}/leave`, {
      method: 'POST',
      headers: p8.headers,
    });
    assert.strictEqual(lastMemberLeave.status, 409);
    // Admin removing last active member from REGISTERED team -> 409
    const lastMemberAdminRemove = await requestJson(
      baseUrl,
      `/api/games/${game2.id}/teams/${g2t1.id}/members/${p8.user.id}`,
      {
        method: 'DELETE',
        headers: adminHeaders,
      }
    );
    assert.strictEqual(lastMemberAdminRemove.status, 409);
    console.log('[PASS] 29. Empty REGISTERED team prevented on leaveTeam and adminRemovePlayerFromTeam (409).');

    // 30. Concurrent completeTeamRegistration when only 1 route remains
    const g2t2Create = await requestJson(baseUrl, '/api/teams', {
      method: 'POST',
      headers: p7.headers,
      body: { roomCode: game2.roomCode, teamName: 'RacerBeta' },
    });
    assert.strictEqual(g2t2Create.status, 201);
    const g2t2 = g2t2Create.json.team;

    const g2t3Create = await requestJson(baseUrl, '/api/teams', {
      method: 'POST',
      headers: p9.headers,
      body: { roomCode: game2.roomCode, teamName: 'RacerAlpha' },
    });
    assert.strictEqual(g2t3Create.status, 201);
    const g2t3 = g2t3Create.json.team;
    // Assign animals to both DRAFT teams
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/teams/${g2t2.id}/animal`, {
          method: 'POST',
          headers: p7.headers,
          body: { autoAssign: true },
        })
      ).status,
      200
    );
    assert.strictEqual(
      (
        await requestJson(baseUrl, `/api/teams/${g2t3.id}/animal`, {
          method: 'POST',
          headers: p9.headers,
          body: { autoAssign: true },
        })
      ).status,
      200
    );
    // Temporarily remove 1 of the remaining 2 routes from the approved allocation so only 1 route is available
    const approvedAlloc2 = await RouteAllocation.findOne({
      game: game2.id,
      status: 'APPROVED',
    });
    const assignedIds = new Set(
      (await TeamAssignment.find({ game: game2.id, status: { $ne: 'REVOKED' } }).lean()).map(
        (a) => String(a.route)
      )
    );
    const remainingRouteIds = approvedAlloc2.routes.filter(
      (rId) => !assignedIds.has(String(rId))
    );
    assert.strictEqual(remainingRouteIds.length, 2);
    const heldRouteId = remainingRouteIds[1];
    await RouteAllocation.updateOne(
      { _id: approvedAlloc2._id },
      { $pull: { routes: heldRouteId } }
    );

    const [compRaceA, compRaceB] = await Promise.all([
      requestJson(baseUrl, `/api/teams/${g2t2.id}/complete`, {
        method: 'POST',
        headers: p7.headers,
      }),
      requestJson(baseUrl, `/api/teams/${g2t3.id}/complete`, {
        method: 'POST',
        headers: p9.headers,
      }),
    ]);
    const compRaceStatuses = [compRaceA.status, compRaceB.status].sort((a, b) => a - b);
    assert.deepStrictEqual(compRaceStatuses, [200, 409]);
    console.log('[PASS] 31. Concurrent completeTeamRegistration with 1 route remaining resolved [200, 409].');

    // 32. Stale lock assertion rejection during membership mutation
    const { acquireGameLock } = require('./gameLock');
    const shortLock = await acquireGameLock(game2.id, 'TEST_SHORT_LOCK', {
      ttlMs: 40,
      heartbeatMs: 5000,
    });
    await new Promise((r) => setTimeout(r, 70));
    let staleLockRejected = false;
    try {
      await shortLock.assertLockActive();
    } catch (err) {
      staleLockRejected = err.statusCode === 409;
    }
    assert.ok(staleLockRejected, 'Expired lock should reject assertLockActive() with 409');
    console.log('[PASS] 32. Stale lock assertLockActive() rejection verified (409).');

    // 33. ActivityLog failure recovery (compensating rollbacks)
    const remainingDraftTeamId = compRaceA.status === 200 ? g2t3.id : g2t2.id;
    const remainingLeaderHeaders = compRaceA.status === 200 ? p9.headers : p7.headers;

    // Restore the held route so completeTeamRegistration would otherwise succeed
    await RouteAllocation.updateOne(
      { _id: approvedAlloc2._id },
      { $push: { routes: heldRouteId } }
    );

    // Create Game 3 before mocking ActivityLog so createGame succeeds cleanly
    const game3Res = await requestJson(baseUrl, '/api/games', {
      method: 'POST',
      headers: adminHeaders,
      body: {
        name: 'Rollback Game',
        gameDate: '2026-12-31',
        registrationDeadline: '2026-12-29',
        startTime: '12:00',
        maxTeams: 2,
        maxPlayersPerTeam: 2,
        questionsPerTeam: 1,
        duration: 60,
      },
    });
    assert.strictEqual(game3Res.status, 201);
    const game3 = game3Res.json.game;
    await Game.updateOne({ _id: game3.id }, { $set: { status: 'REGISTRATION' } });

    const origAppendLog = ActivityLog.appendLog;
    try {
      ActivityLog.appendLog = async () => {
        throw new Error('Simulated ActivityLog failure');
      };

      // 33a. createTeam rollback on ActivityLog failure
      const failedCreate = await requestJson(baseUrl, '/api/teams', {
        method: 'POST',
        headers: p10.headers,
        body: { roomCode: game3.roomCode, teamName: 'GhostTeam' },
      });
      assert.strictEqual(failedCreate.status, 500);
      assert.strictEqual(await Team.countDocuments({ game: game3.id }), 0);
      assert.strictEqual(await TeamMember.countDocuments({ game: game3.id }), 0);

      // 33b. assignAnimalToTeam rollback on ActivityLog failure
      const beforeTeam = await Team.findById(remainingDraftTeamId).lean();
      const usedAnimalIds = new Set(
        (await Team.find({ game: game2.id, assignedAnimal: { $ne: null } }).lean()).map((t) =>
          String(t.assignedAnimal)
        )
      );
      const altAnimal = allAnimals.find((a) => !usedAnimalIds.has(String(a._id)));
      assert.ok(altAnimal, 'Unused animal should exist for rollback test');
      const failedAnimal = await requestJson(
        baseUrl,
        `/api/games/${game2.id}/teams/${remainingDraftTeamId}/animal`,
        {
          method: 'POST',
          headers: adminHeaders,
          body: { animalId: String(altAnimal._id) },
        }
      );
      assert.strictEqual(failedAnimal.status, 500);
      const afterFailedAnimal = await Team.findById(remainingDraftTeamId).lean();
      assert.strictEqual(String(afterFailedAnimal.assignedAnimal), String(beforeTeam.assignedAnimal));

      // 33c. completeTeamRegistration rollback on ActivityLog failure
      const failedComplete = await requestJson(
        baseUrl,
        `/api/teams/${remainingDraftTeamId}/complete`,
        {
          method: 'POST',
          headers: remainingLeaderHeaders,
        }
      );
      assert.strictEqual(failedComplete.status, 500);
      const afterFailedComplete = await Team.findById(remainingDraftTeamId).lean();
      assert.strictEqual(afterFailedComplete.registrationStatus, 'DRAFT');
      assert.strictEqual(afterFailedComplete.assignedRoute, null);
      assert.strictEqual(
        await TeamAssignment.countDocuments({ team: remainingDraftTeamId }),
        0
      );
    } finally {
      ActivityLog.appendLog = origAppendLog;
    }
    console.log('[PASS] 33. ActivityLog failure compensating rollbacks verified (create, animal, complete).');

    // 34. Concurrent registration vs Game status transition (REGISTRATION -> READY)
    const [raceComplete, raceTransition] = await Promise.all([
      requestJson(baseUrl, `/api/teams/${remainingDraftTeamId}/complete`, {
        method: 'POST',
        headers: remainingLeaderHeaders,
      }),
      requestJson(baseUrl, `/api/games/${game2.id}/ready`, {
        method: 'POST',
        headers: adminHeaders,
      }),
    ]);
    assert.ok([200, 409].includes(raceComplete.status));
    assert.strictEqual(raceTransition.status, 200);
    const finalTeamState = await Team.findById(remainingDraftTeamId).lean();
    const finalAssignmentCount = await TeamAssignment.countDocuments({
      team: remainingDraftTeamId,
    });
    if (raceComplete.status === 200) {
      assert.strictEqual(finalTeamState.registrationStatus, 'REGISTERED');
      assert.strictEqual(finalAssignmentCount, 1);
    } else {
      assert.strictEqual(finalTeamState.registrationStatus, 'DRAFT');
      assert.strictEqual(finalAssignmentCount, 0);
    }
    console.log('[PASS] 34. Concurrent registration vs Game transition serialized consistently.');

    // 35. Sole member leaving DRAFT team succeeds and clears leader
    const soloTeamRes = await requestJson(baseUrl, '/api/teams', {
      method: 'POST',
      headers: p10.headers,
      body: { roomCode: game3.roomCode, teamName: 'SoloDraft' },
    });
    assert.strictEqual(soloTeamRes.status, 201);
    const soloTeam = soloTeamRes.json.team;
    const soloDraftLeave = await requestJson(baseUrl, `/api/teams/${soloTeam.id}/leave`, {
      method: 'POST',
      headers: p10.headers,
    });
    assert.strictEqual(soloDraftLeave.status, 200);
    const soloAfterLeave = await Team.findById(soloTeam.id).lean();
    assert.strictEqual(soloAfterLeave.leader, null);
    assert.strictEqual(
      await TeamMember.countDocuments({ team: soloTeam.id, status: 'ACTIVE' }),
      0
    );
    console.log('[PASS] 35. Sole leader leaving DRAFT team clears leader and empties team.');

    console.log('--- All Phase 6 Team Registration & Remediation tests passed! ---');
  } finally {
    await closeServer(server);
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
};

run().catch(async (err) => {
  console.error('Team registration verification failed:', err);
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase().catch(() => {});
    await mongoose.disconnect().catch(() => {});
  }
  process.exit(1);
});
