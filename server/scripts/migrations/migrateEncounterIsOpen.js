const mongoose = require('mongoose');
const { connectDB } = require('../../config/db');

const OPEN_STATUSES = new Set(['GPS_VALIDATED', 'MARKER_VALIDATED']);
const TERMINAL_STATUSES = new Set(['CAPTURED', 'EXPIRED', 'REJECTED']);

const hasRequiredPartialUniqueIndex = (indexes = []) =>
  indexes.some(
    (idx) =>
      idx.unique === true &&
      idx.key &&
      idx.key.game === 1 &&
      idx.key.team === 1 &&
      idx.key.question === 1 &&
      idx.partialFilterExpression &&
      idx.partialFilterExpression.isOpen === true
  );

const runEncounterIsOpenMigration = async ({
  apply = false,
  now = new Date(),
  logger = console,
} = {}) => {
  const db = mongoose.connection.db;
  if (!db) {
    throw new Error('MongoDB connection is not established');
  }

  const encountersCol = db.collection('encounters');
  const capturesCol = db.collection('captures');

  const [encounters, captures, existingIndexes] = await Promise.all([
    encountersCol.find({}).toArray(),
    capturesCol
      .find({ encounter: { $ne: null } }, { projection: { _id: 1, encounter: 1, game: 1, team: 1, question: 1 } })
      .toArray(),
    encountersCol.indexes().catch(() => []),
  ]);

  const captureByEncounterId = new Map();
  for (const cap of captures) {
    if (cap.encounter) {
      captureByEncounterId.set(String(cap.encounter), String(cap._id));
    }
  }

  let missingIsOpenCount = 0;
  const activeOpenCandidates = [];
  const expiredCandidates = [];
  const terminalCandidates = [];
  const activeGroups = new Map();

  for (const doc of encounters) {
    if (typeof doc.isOpen !== 'boolean') {
      missingIsOpenCount += 1;
    }

    if (TERMINAL_STATUSES.has(doc.status)) {
      if (doc.isOpen !== false) {
        terminalCandidates.push(doc);
      }
      continue;
    }

    if (OPEN_STATUSES.has(doc.status)) {
      const isExpiredByTime =
        doc.expiresAt && !Number.isNaN(new Date(doc.expiresAt).getTime())
          ? new Date(doc.expiresAt) <= now
          : false;

      if (isExpiredByTime) {
        expiredCandidates.push(doc);
      } else {
        activeOpenCandidates.push(doc);
        const key = `${String(doc.game)}:${String(doc.team)}:${String(doc.question)}`;
        if (!activeGroups.has(key)) {
          activeGroups.set(key, []);
        }
        activeGroups.get(key).push(doc);
      }
    }
  }

  const conflicts = [];
  const conflictingEncounterIds = new Set();

  for (const [groupKey, docs] of activeGroups.entries()) {
    if (docs.length > 1) {
      const [gameId, teamId, questionId] = groupKey.split(':');
      for (const d of docs) {
        conflictingEncounterIds.add(String(d._id));
      }
      conflicts.push({
        groupKey,
        gameId,
        teamId,
        questionId,
        encounters: docs.map((d) => ({
          id: String(d._id),
          status: d.status,
          isOpen: typeof d.isOpen === 'boolean' ? d.isOpen : null,
          gpsValidatedAt: d.gpsValidatedAt || null,
          markerValidatedAt: d.markerValidatedAt || null,
          expiresAt: d.expiresAt || null,
          createdAt: d.createdAt || null,
          referencedByCaptureId: captureByEncounterId.get(String(d._id)) || null,
        })),
      });
    }
  }

  const safeActiveUpdates = activeOpenCandidates.filter(
    (d) => !conflictingEncounterIds.has(String(d._id)) && d.isOpen !== true
  );
  const safeExpiredUpdates = expiredCandidates.filter(
    (d) => !conflictingEncounterIds.has(String(d._id)) && (d.status !== 'EXPIRED' || d.isOpen !== false)
  );
  const safeTerminalUpdates = terminalCandidates.filter(
    (d) => !conflictingEncounterIds.has(String(d._id)) && d.isOpen !== false
  );

  let activeUpdatedCount = 0;
  let expiredUpdatedCount = 0;
  let terminalUpdatedCount = 0;

  if (apply) {
    for (const d of safeActiveUpdates) {
      const res = await encountersCol.updateOne(
        { _id: d._id, status: d.status, isOpen: { $ne: true } },
        { $set: { isOpen: true } }
      );
      activeUpdatedCount += res.modifiedCount;
    }

    for (const d of safeExpiredUpdates) {
      const res = await encountersCol.updateOne(
        { _id: d._id, status: { $in: ['GPS_VALIDATED', 'MARKER_VALIDATED'] } },
        { $set: { status: 'EXPIRED', isOpen: false } }
      );
      expiredUpdatedCount += res.modifiedCount;
    }

    for (const d of safeTerminalUpdates) {
      const res = await encountersCol.updateOne(
        { _id: d._id, status: { $in: ['CAPTURED', 'EXPIRED', 'REJECTED'] }, isOpen: { $ne: false } },
        { $set: { isOpen: false } }
      );
      terminalUpdatedCount += res.modifiedCount;
    }
  }

  // Re-inspect actual DB records when apply=true, or evaluate projected state in dry-run
  const postDocs = apply ? await encountersCol.find({}).toArray() : encounters;
  const validationErrors = [];

  if (apply) {
    const missingAfter = postDocs.filter((d) => typeof d.isOpen !== 'boolean');
    if (missingAfter.length > 0) {
      validationErrors.push(
        `${missingAfter.length} document(s) still lack a boolean isOpen value`
      );
    }

    const invalidTerminal = postDocs.filter(
      (d) => TERMINAL_STATUSES.has(d.status) && d.isOpen !== false
    );
    if (invalidTerminal.length > 0) {
      validationErrors.push(
        `${invalidTerminal.length} terminal encounter(s) have isOpen !== false`
      );
    }

    const invalidOpen = postDocs.filter(
      (d) => OPEN_STATUSES.has(d.status) && d.isOpen !== true
    );
    if (invalidOpen.length > 0) {
      validationErrors.push(
        `${invalidOpen.length} active encounter(s) have isOpen !== true`
      );
    }
  } else if (conflicts.length > 0) {
    validationErrors.push(
      `${conflicts.length} duplicate active encounter group(s) require manual resolution`
    );
  }

  if (conflicts.length > 0 && !validationErrors.some((e) => e.includes('duplicate'))) {
    validationErrors.push(
      `${conflicts.length} duplicate open encounter group(s) detected`
    );
  }

  const validationPassed = validationErrors.length === 0;
  const alreadyIndexed = hasRequiredPartialUniqueIndex(existingIndexes);
  let indexStatus = alreadyIndexed ? 'ALREADY_EXISTS' : 'PENDING';

  if (apply) {
    if (!validationPassed) {
      indexStatus = 'BLOCKED_VALIDATION_FAILED';
    } else if (!alreadyIndexed) {
      await encountersCol.createIndex(
        { game: 1, team: 1, question: 1 },
        {
          unique: true,
          partialFilterExpression: { isOpen: true },
        }
      );
      indexStatus = 'CREATED';
    }
  } else {
    indexStatus = validationPassed
      ? alreadyIndexed
        ? 'DRY_RUN_ALREADY_EXISTS'
        : 'DRY_RUN_READY_TO_CREATE'
      : 'DRY_RUN_BLOCKED_CONFLICTS';
  }

  const summary = {
    mode: apply ? 'APPLIED' : 'DRY_RUN',
    totalInspected: encounters.length,
    missingIsOpenCount,
    activeClassifiedOpenCount: activeOpenCandidates.length,
    activeUpdatedCount: apply ? activeUpdatedCount : safeActiveUpdates.length,
    expiredUpdatedCount: apply ? expiredUpdatedCount : safeExpiredUpdates.length,
    terminalUpdatedCount: apply ? terminalUpdatedCount : safeTerminalUpdates.length,
    duplicateGroupsCount: conflicts.length,
    conflicts,
    indexValidation: {
      passed: validationPassed,
      errors: validationErrors,
      indexStatus,
    },
  };

  logger.log('--- Encounter.isOpen Migration Summary ---');
  logger.log(`Mode: ${summary.mode}`);
  logger.log(`Total Encounter documents inspected: ${summary.totalInspected}`);
  logger.log(`Documents missing isOpen: ${summary.missingIsOpenCount}`);
  logger.log(`Active encounters classified as open: ${summary.activeClassifiedOpenCount}`);
  logger.log(
    `Active encounters ${apply ? 'updated' : 'to update'} (isOpen=true): ${summary.activeUpdatedCount}`
  );
  logger.log(
    `Expired encounters ${apply ? 'updated' : 'to update'} (status=EXPIRED, isOpen=false): ${summary.expiredUpdatedCount}`
  );
  logger.log(
    `Terminal encounters ${apply ? 'updated' : 'to update'} (isOpen=false): ${summary.terminalUpdatedCount}`
  );
  logger.log(`Duplicate active groups detected: ${summary.duplicateGroupsCount}`);
  logger.log(
    `Index validation: ${summary.indexValidation.passed ? 'PASSED' : 'FAILED'} (${summary.indexValidation.indexStatus})`
  );
  if (conflicts.length > 0) {
    logger.warn('Unresolved duplicate active encounter groups (manual resolution required):');
    logger.warn(JSON.stringify(conflicts, null, 2));
  }

  return summary;
};

if (require.main === module) {
  require('dotenv').config();
  const apply = process.argv.includes('--apply');

  connectDB()
    .then(() => runEncounterIsOpenMigration({ apply }))
    .then(async (summary) => {
      await mongoose.disconnect();
      if (apply && !summary.indexValidation.passed) {
        process.exit(1);
      }
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('Migration failed:', err.message);
      if (mongoose.connection.readyState === 1) {
        await mongoose.disconnect().catch(() => {});
      }
      process.exit(1);
    });
}

module.exports = {
  runEncounterIsOpenMigration,
  hasRequiredPartialUniqueIndex,
};
