require('dotenv').config();

const assert = require('assert');
const mongoose = require('mongoose');

const {
  User,
  Game,
  Team,
  TeamMember,
  Animal,
  Question,
  Route,
  TeamAssignment,
  Marker,
  Location,
  Capture,
  ActivityLog,
  GameSession,
} = require('../models');

const TEST_MONGO_URI = 'mongodb://127.0.0.1:27017/ar_treasure_hunt_test';

const expectDuplicateKeyError = async (fn, label) => {
  let failed = false;
  try {
    await fn();
  } catch (err) {
    failed = err && err.code === 11000;
  }
  assert.strictEqual(failed, true, `Expected MongoDB E11000 duplicate key error for: ${label}`);
};

const expectError = async (fn, label) => {
  let failed = false;
  try {
    await fn();
  } catch (err) {
    failed = Boolean(err);
  }
  assert.strictEqual(failed, true, `Expected error for: ${label}`);
};

const run = async () => {
  console.log('--- Phase 2.1: MongoDB Integration Verification ---');
  await mongoose.connect(TEST_MONGO_URI, { serverSelectionTimeoutMS: 5000 });
  assert.strictEqual(mongoose.connection.name, 'ar_treasure_hunt_test');

  // Ensure a clean dedicated test database without touching development DB
  await mongoose.connection.dropDatabase();

  // Sync all schema indexes on the test database
  const models = [
    User,
    Game,
    Team,
    TeamMember,
    Animal,
    Question,
    Route,
    TeamAssignment,
    Marker,
    Location,
    Capture,
    ActivityLog,
    GameSession,
  ];
  await Promise.all(models.map((m) => m.syncIndexes()));
  console.log('[PASS] Synced indexes on dedicated test database (ar_treasure_hunt_test).');

  try {
    // 1. Unique index enforcement (User.email, Game.roomCode)
    const admin = await User.create({
      name: 'Admin User',
      email: 'Admin@Test.com',
      passwordHash: '$2b$10$placeholderhashvalue',
      role: 'ADMIN',
    });
    const player1 = await User.create({
      name: 'Player One',
      email: 'player1@test.com',
      passwordHash: '$2b$10$placeholderhashvalue',
      role: 'PLAYER',
    });
    const player2 = await User.create({
      name: 'Player Two',
      email: 'player2@test.com',
      passwordHash: '$2b$10$placeholderhashvalue',
      role: 'PLAYER',
    });

    await expectDuplicateKeyError(
      () =>
        User.create({
          name: 'Dup Admin',
          email: 'admin@test.com',
          passwordHash: '$2b$10$placeholderhashvalue',
        }),
      'User.email unique'
    );

    const game = await Game.create({
      name: 'Integration Hunt',
      roomCode: 'int2026',
      admin: admin._id,
    });
    await expectDuplicateKeyError(
      () =>
        Game.create({
          name: 'Dup Game',
          roomCode: 'INT2026',
          admin: admin._id,
        }),
      'Game.roomCode unique'
    );
    console.log('[PASS] Unique index enforcement (User.email, Game.roomCode).');

    // Setup shared location, markers, questions, animals
    const loc = await Location.create({
      name: 'Clock Tower',
      latitude: 12.9716,
      longitude: 77.5946,
      allowedRadiusMeters: 25,
    });
    const marker1 = await Marker.create({
      name: 'Marker 1',
      identifier: 'M_01',
      referenceImagePath: '/uploads/m1.jpg',
      mindTargetPath: '/uploads/m1.mind',
      location: loc._id,
    });
    const marker2 = await Marker.create({
      name: 'Marker 2',
      identifier: 'M_02',
      referenceImagePath: '/uploads/m2.jpg',
      mindTargetPath: '/uploads/m2.mind',
      location: loc._id,
    });

    const q1 = await Question.create({
      game: game._id,
      questionText: 'Clue 1',
      answerHash: '$2b$10$hash1',
      location: loc._id,
      marker: marker1._id,
    });
    const q2 = await Question.create({
      game: game._id,
      questionText: 'Clue 2',
      answerHash: '$2b$10$hash2',
      location: loc._id,
      marker: marker2._id,
    });

    const fox = await Animal.create({
      name: 'Fox',
      modelAssetPath: '/models/fox.glb',
      previewImagePath: '/images/fox.png',
    });
    const owl = await Animal.create({
      name: 'Owl',
      modelAssetPath: '/models/owl.glb',
      previewImagePath: '/images/owl.png',
    });

    // 2. Duplicate questions within a route & across routes in the same game
    await expectError(
      () =>
        Route.create({
          game: game._id,
          name: 'Dup Internal',
          questions: [q1._id, q1._id],
          createdBy: admin._id,
        }),
      'Duplicate question within a single route'
    );

    const route1 = await Route.create({
      game: game._id,
      name: 'Route A',
      questions: [q1._id],
      createdBy: admin._id,
    });
    const route2 = await Route.create({
      game: game._id,
      name: 'Route B',
      questions: [q2._id],
      createdBy: admin._id,
    });

    await expectDuplicateKeyError(
      () =>
        Route.create({
          game: game._id,
          name: 'Overlapping Route',
          questions: [q1._id],
          createdBy: admin._id,
        }),
      'Duplicate question across routes in the same game'
    );
    console.log('[PASS] Route intra-document & cross-route duplicate question prevention.');

    // 3. Teams, TeamAssignment & Team.assignedAnimal consistency
    const teamA = await Team.create({ name: 'Team Alpha', game: game._id });
    const teamB = await Team.create({ name: 'Team Beta', game: game._id });

    await TeamAssignment.create({
      game: game._id,
      team: teamA._id,
      route: route1._id,
      animal: fox._id,
    });
    const refreshedTeamA = await Team.findById(teamA._id);
    assert.strictEqual(String(refreshedTeamA.assignedAnimal), String(fox._id));

    await expectDuplicateKeyError(
      () =>
        TeamAssignment.create({
          game: game._id,
          team: teamB._id,
          route: route1._id,
          animal: owl._id,
        }),
      'Duplicate route assignment in same game'
    );
    await expectDuplicateKeyError(
      () =>
        TeamAssignment.create({
          game: game._id,
          team: teamB._id,
          route: route2._id,
          animal: fox._id,
        }),
      'Duplicate animal assignment in same game'
    );
    console.log('[PASS] TeamAssignment uniqueness & Team.assignedAnimal sync.');

    // 4. Active membership uniqueness
    const pastDate = new Date('2000-01-01T00:00:00.000Z');
    const membership = await TeamMember.create({
      team: teamA._id,
      user: player1._id,
      game: game._id,
      status: 'ACTIVE',
      joinedAt: pastDate,
    });
    assert.notStrictEqual(membership.joinedAt.getTime(), pastDate.getTime());

    await expectDuplicateKeyError(
      () =>
        TeamMember.create({
          team: teamB._id,
          user: player1._id,
          game: game._id,
          status: 'ACTIVE',
        }),
      'Two ACTIVE memberships for same user in same game'
    );

    // Leaving teamA allows joining teamB as ACTIVE
    await TeamMember.updateOne({ _id: membership._id }, { status: 'LEFT' });
    await TeamMember.create({
      team: teamB._id,
      user: player1._id,
      game: game._id,
      status: 'ACTIVE',
    });
    console.log('[PASS] Active membership uniqueness & server-generated joinedAt.');

    // 5. Duplicate capture prevention & server-generated capturedAt
    const cap = await Capture.create({
      game: game._id,
      team: teamA._id,
      player: player2._id,
      question: q1._id,
      animal: fox._id,
      marker: marker1._id,
      capturedAt: pastDate,
    });
    assert.notStrictEqual(cap.capturedAt.getTime(), pastDate.getTime());

    await expectDuplicateKeyError(
      () =>
        Capture.create({
          game: game._id,
          team: teamA._id,
          player: player2._id,
          question: q1._id,
          animal: fox._id,
          marker: marker1._id,
        }),
      'Duplicate capture for same game/team/question'
    );
    console.log('[PASS] Duplicate capture prevention & server-generated capturedAt.');

    // 6. Active session uniqueness & server-generated startedAt
    const session1 = await GameSession.create({
      game: game._id,
      status: 'ACTIVE',
      startedAt: pastDate,
    });
    assert.notStrictEqual(session1.startedAt.getTime(), pastDate.getTime());

    await expectDuplicateKeyError(
      () => GameSession.create({ game: game._id, status: 'ACTIVE' }),
      'Two ACTIVE GameSessions for same game'
    );

    await GameSession.updateOne({ _id: session1._id }, { status: 'ENDED', endedAt: new Date() });
    await GameSession.create({ game: game._id, status: 'ACTIVE' });
    console.log('[PASS] Active GameSession uniqueness & server-generated startedAt.');

    // 7. Concurrent atomic ActivityLog sequence generation & immutability
    const concurrentLogs = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        ActivityLog.appendLog({
          game: game._id,
          team: teamA._id,
          player: player2._id,
          eventType: 'CLUE_UNLOCKED',
          details: { idx },
        })
      )
    );
    const seqs = concurrentLogs.map((l) => l.sequenceNumber).sort((a, b) => a - b);
    assert.deepStrictEqual(seqs, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

    const firstLog = await ActivityLog.findById(concurrentLogs[0]._id);
    firstLog.eventType = 'GAME_PAUSED';
    await expectError(() => firstLog.save(), 'ActivityLog doc.save() mutation');
    await expectError(
      () => ActivityLog.updateOne({ _id: firstLog._id }, { eventType: 'GAME_PAUSED' }),
      'ActivityLog.updateOne'
    );
    await expectError(
      () => ActivityLog.findOneAndUpdate({ _id: firstLog._id }, { eventType: 'GAME_PAUSED' }),
      'ActivityLog.findOneAndUpdate'
    );
    await expectError(
      () => ActivityLog.deleteOne({ _id: firstLog._id }),
      'ActivityLog.deleteOne'
    );
    await expectError(
      () => ActivityLog.deleteMany({ game: game._id }),
      'ActivityLog.deleteMany'
    );
    console.log('[PASS] Concurrent atomic ActivityLog sequence (1..10) & append-only immutability.');

    console.log('--- All Phase 2.1 MongoDB integration tests passed! ---');
  } finally {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
};

run().catch(async (err) => {
  console.error('MongoDB integration verification failed:', err);
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase().catch(() => {});
    await mongoose.disconnect().catch(() => {});
  }
  process.exit(1);
});
