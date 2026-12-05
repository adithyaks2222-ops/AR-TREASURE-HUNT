require('dotenv').config();

const assert = require('assert');
const mongoose = require('mongoose');
const {
  runEncounterIsOpenMigration,
  hasRequiredPartialUniqueIndex,
} = require('../scripts/migrations/migrateEncounterIsOpen');

const TEST_MONGO_URI = 'mongodb://127.0.0.1:27017/ar_treasure_hunt_test';

const buildLegacyEncounter = ({
  game,
  team,
  question,
  marker,
  location,
  assignedAnimal,
  createdBy,
  status,
  expiresAt,
}) => ({
  game,
  team,
  question,
  marker,
  location,
  assignedAnimal,
  createdBy,
  status,
  gpsTelemetry: {
    latitude: 12.9716,
    longitude: 77.5946,
    accuracy: 8,
    distanceMeters: 4,
    submittedAt: new Date('2026-12-01T10:00:00Z'),
  },
  gpsValidatedAt: new Date('2026-12-01T10:00:00Z'),
  markerValidatedAt: status === 'MARKER_VALIDATED' ? new Date('2026-12-01T10:01:00Z') : null,
  expiresAt,
  capturedAt: status === 'CAPTURED' ? new Date('2026-12-01T10:02:00Z') : null,
  createdAt: new Date('2026-12-01T10:00:00Z'),
  updatedAt: new Date('2026-12-01T10:00:00Z'),
});

const run = async () => {
  console.log('--- Encounter.isOpen Migration Verification ---');

  await mongoose.connect(TEST_MONGO_URI, { serverSelectionTimeoutMS: 5000 });
  assert.strictEqual(mongoose.connection.name, 'ar_treasure_hunt_test');
  await mongoose.connection.dropDatabase();

  const db = mongoose.connection.db;
  const encountersCol = db.collection('encounters');
  const capturesCol = db.collection('captures');

  try {
    const gameId = new mongoose.Types.ObjectId();
    const teamA = new mongoose.Types.ObjectId();
    const teamB = new mongoose.Types.ObjectId();
    const markerId = new mongoose.Types.ObjectId();
    const locationId = new mongoose.Types.ObjectId();
    const animalId = new mongoose.Types.ObjectId();
    const userId = new mongoose.Types.ObjectId();

    const q1 = new mongoose.Types.ObjectId();
    const q2 = new mongoose.Types.ObjectId();
    const q3 = new mongoose.Types.ObjectId();
    const q4 = new mongoose.Types.ObjectId();
    const q5 = new mongoose.Types.ObjectId();
    const q6 = new mongoose.Types.ObjectId();
    const qDup = new mongoose.Types.ObjectId();

    const future = new Date(Date.now() + 30 * 60 * 1000);
    const past = new Date(Date.now() - 30 * 60 * 1000);

    // Insert legacy documents directly (bypassing Mongoose defaults so isOpen is absent)
    const inserted = await encountersCol.insertMany([
      // 1. Old GPS_VALIDATED without isOpen (future)
      buildLegacyEncounter({
        game: gameId,
        team: teamA,
        question: q1,
        marker: markerId,
        location: locationId,
        assignedAnimal: animalId,
        createdBy: userId,
        status: 'GPS_VALIDATED',
        expiresAt: future,
      }),
      // 2. Old MARKER_VALIDATED without isOpen (future)
      buildLegacyEncounter({
        game: gameId,
        team: teamA,
        question: q2,
        marker: markerId,
        location: locationId,
        assignedAnimal: animalId,
        createdBy: userId,
        status: 'MARKER_VALIDATED',
        expiresAt: future,
      }),
      // 3. Expired GPS_VALIDATED without isOpen (past)
      buildLegacyEncounter({
        game: gameId,
        team: teamA,
        question: q3,
        marker: markerId,
        location: locationId,
        assignedAnimal: animalId,
        createdBy: userId,
        status: 'GPS_VALIDATED',
        expiresAt: past,
      }),
      // 4. CAPTURED without isOpen
      buildLegacyEncounter({
        game: gameId,
        team: teamA,
        question: q4,
        marker: markerId,
        location: locationId,
        assignedAnimal: animalId,
        createdBy: userId,
        status: 'CAPTURED',
        expiresAt: past,
      }),
      // 5. EXPIRED without isOpen
      buildLegacyEncounter({
        game: gameId,
        team: teamA,
        question: q5,
        marker: markerId,
        location: locationId,
        assignedAnimal: animalId,
        createdBy: userId,
        status: 'EXPIRED',
        expiresAt: past,
      }),
      // 6. REJECTED without isOpen
      buildLegacyEncounter({
        game: gameId,
        team: teamA,
        question: q6,
        marker: markerId,
        location: locationId,
        assignedAnimal: animalId,
        createdBy: userId,
        status: 'REJECTED',
        expiresAt: past,
      }),
      // 7 & 8. Duplicate active encounters for same (game, teamB, qDup), one referenced by Capture
      buildLegacyEncounter({
        game: gameId,
        team: teamB,
        question: qDup,
        marker: markerId,
        location: locationId,
        assignedAnimal: animalId,
        createdBy: userId,
        status: 'GPS_VALIDATED',
        expiresAt: future,
      }),
      buildLegacyEncounter({
        game: gameId,
        team: teamB,
        question: qDup,
        marker: markerId,
        location: locationId,
        assignedAnimal: animalId,
        createdBy: userId,
        status: 'MARKER_VALIDATED',
        expiresAt: future,
      }),
    ]);

    const idGpsOpen = inserted.insertedIds[0];
    const idMarkerOpen = inserted.insertedIds[1];
    const idExpiredGps = inserted.insertedIds[2];
    const idCaptured = inserted.insertedIds[3];
    const idExpiredTerm = inserted.insertedIds[4];
    const idRejected = inserted.insertedIds[5];
    const idDup1 = inserted.insertedIds[6];
    const idDup2 = inserted.insertedIds[7];

    // Reference idDup2 from an existing Capture document
    const capInsert = await capturesCol.insertOne({
      game: gameId,
      team: teamB,
      player: userId,
      question: qDup,
      animal: animalId,
      marker: markerId,
      encounter: idDup2,
      capturedAt: new Date(),
      validationStatus: 'VALIDATED',
    });

    // 10. Dry-run does not modify any documents or create index
    const drySummary = await runEncounterIsOpenMigration({ apply: false });
    assert.strictEqual(drySummary.mode, 'DRY_RUN');
    assert.strictEqual(drySummary.totalInspected, 8);
    assert.strictEqual(drySummary.missingIsOpenCount, 8);
    assert.strictEqual(drySummary.duplicateGroupsCount, 1);
    assert.strictEqual(drySummary.indexValidation.passed, false);
    assert.strictEqual(drySummary.indexValidation.indexStatus, 'DRY_RUN_BLOCKED_CONFLICTS');

    const rawBefore = await encountersCol.find({}).toArray();
    assert.ok(rawBefore.every((d) => d.isOpen === undefined), 'Dry-run must not modify docs');
    assert.strictEqual(hasRequiredPartialUniqueIndex(await encountersCol.indexes()), false);
    console.log('[PASS] 10. Dry-run previewed changes without modifying documents or creating indexes.');

    // 7, 8, 12. Apply with duplicate conflict: non-conflicting docs updated, duplicates untouched, index blocked
    const conflictApply = await runEncounterIsOpenMigration({ apply: true });
    assert.strictEqual(conflictApply.mode, 'APPLIED');
    assert.strictEqual(conflictApply.activeUpdatedCount, 2);
    assert.strictEqual(conflictApply.expiredUpdatedCount, 1);
    assert.strictEqual(conflictApply.terminalUpdatedCount, 3);
    assert.strictEqual(conflictApply.duplicateGroupsCount, 1);
    assert.strictEqual(conflictApply.indexValidation.passed, false);
    assert.strictEqual(
      conflictApply.indexValidation.indexStatus,
      'BLOCKED_VALIDATION_FAILED'
    );

    const conflictGroup = conflictApply.conflicts[0];
    const capRefEntry = conflictGroup.encounters.find((e) => e.id === String(idDup2));
    assert.strictEqual(capRefEntry.referencedByCaptureId, String(capInsert.insertedId));

    // Verify duplicates were NOT silently resolved or deleted
    assert.strictEqual(await encountersCol.countDocuments({}), 8);
    const dup1Doc = await encountersCol.findOne({ _id: idDup1 });
    const dup2Doc = await encountersCol.findOne({ _id: idDup2 });
    assert.strictEqual(dup1Doc.isOpen, undefined);
    assert.strictEqual(dup2Doc.isOpen, undefined);
    assert.strictEqual(hasRequiredPartialUniqueIndex(await encountersCol.indexes()), false);

    // Verify 1-6 non-conflicting updates
    assert.strictEqual((await encountersCol.findOne({ _id: idGpsOpen })).isOpen, true);
    assert.strictEqual((await encountersCol.findOne({ _id: idMarkerOpen })).isOpen, true);
    const expiredGpsDoc = await encountersCol.findOne({ _id: idExpiredGps });
    assert.strictEqual(expiredGpsDoc.status, 'EXPIRED');
    assert.strictEqual(expiredGpsDoc.isOpen, false);
    assert.ok(expiredGpsDoc.gpsValidatedAt);
    assert.strictEqual((await encountersCol.findOne({ _id: idCaptured })).isOpen, false);
    assert.strictEqual((await encountersCol.findOne({ _id: idExpiredTerm })).isOpen, false);
    assert.strictEqual((await encountersCol.findOne({ _id: idRejected })).isOpen, false);
    console.log('[PASS] 1-8 & 12. Legacy classifications, duplicate conflict detection, Capture ref reporting, and index blocking verified.');

    // Simulate manual resolution of the duplicate conflict (expire idDup1, capture idDup2)
    await encountersCol.updateOne({ _id: idDup1 }, { $set: { status: 'EXPIRED', isOpen: false } });
    await encountersCol.updateOne({ _id: idDup2 }, { $set: { status: 'CAPTURED', isOpen: false } });

    // 11. Apply again -> validation passes & partial unique index is created
    const cleanApply = await runEncounterIsOpenMigration({ apply: true });
    assert.strictEqual(cleanApply.indexValidation.passed, true);
    assert.strictEqual(cleanApply.indexValidation.indexStatus, 'CREATED');
    assert.strictEqual(hasRequiredPartialUniqueIndex(await encountersCol.indexes()), true);
    console.log('[PASS] 11. Partial unique index created after conflict resolution & validation.');

    // 9. Second clean run -> completely idempotent (0 updates, ALREADY_EXISTS)
    const secondRun = await runEncounterIsOpenMigration({ apply: true });
    assert.strictEqual(secondRun.activeUpdatedCount, 0);
    assert.strictEqual(secondRun.expiredUpdatedCount, 0);
    assert.strictEqual(secondRun.terminalUpdatedCount, 0);
    assert.strictEqual(secondRun.indexValidation.passed, true);
    assert.strictEqual(secondRun.indexValidation.indexStatus, 'ALREADY_EXISTS');
    console.log('[PASS] 9. Idempotent second migration run verified (0 updates, ALREADY_EXISTS).');

    console.log('--- All Encounter.isOpen Migration tests passed! ---');
  } finally {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
};

run().catch(async (err) => {
  console.error('Migration verification failed:', err);
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase().catch(() => {});
    await mongoose.disconnect().catch(() => {});
  }
  process.exit(1);
});
