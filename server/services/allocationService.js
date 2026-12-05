const crypto = require('crypto');
const mongoose = require('mongoose');
const Game = require('../models/Game');
const Question = require('../models/Question');
const Route = require('../models/Route');
const RouteAllocation = require('../models/RouteAllocation');
const ActivityLog = require('../models/ActivityLog');
const { allocateRoutes } = require('./allocationEngine');
const { acquireGameLock, releaseGameLock } = require('../utils/gameLock');

const createHttpError = (statusCode, message, details = null) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (details) err.details = details;
  return err;
};

const assertValidObjectId = (id, label = 'ID') => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw createHttpError(400, `Invalid ${label}`);
  }
};

const generateCandidateAllocationId = async (attempt = 0) => {
  const year = new Date().getUTCFullYear();
  const prefix = `ALLOC-${year}-`;
  const latest = await RouteAllocation.findOne({ allocationId: new RegExp(`^${prefix}\\d+$`) })
    .sort({ allocationId: -1 })
    .select('allocationId')
    .lean();

  let nextNum = 1;
  if (latest?.allocationId) {
    const parsed = Number.parseInt(latest.allocationId.slice(prefix.length), 10);
    if (!Number.isNaN(parsed)) {
      nextNum = parsed + 1;
    }
  }

  if (attempt < 5) {
    return `${prefix}${String(nextNum + attempt).padStart(3, '0')}`;
  }

  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `${prefix}${String(nextNum).padStart(3, '0')}-${suffix}`;
};

const isAllocationIdDuplicateError = (err) =>
  Boolean(
    err &&
      err.code === 11000 &&
      (err.keyPattern?.allocationId ||
        (typeof err.message === 'string' && err.message.includes('allocationId')))
  );

const serializeAllocation = (alloc, gameName) => ({
  id: String(alloc._id),
  allocationId: alloc.allocationId,
  game: String(alloc.game?._id || alloc.game),
  gameName: gameName || alloc.game?.name || '',
  status: alloc.status,
  numberOfRoutes: alloc.numberOfRoutes,
  questionsPerRoute: alloc.questionsPerRoute,
  totalAllocatedQuestions: alloc.totalAllocatedQuestions,
  seed: alloc.seed,
  validationReport: alloc.validationReport,
  approvedAt: alloc.approvedAt,
  createdAt: alloc.createdAt,
  updatedAt: alloc.updatedAt,
  routes: (alloc.routes || []).map((r, index) => ({
    id: String(r._id || r),
    routeNumber: r.routeNumber ?? index + 1,
    name: r.name || `Route ${index + 1}`,
    status: r.status,
    questions: (r.questions || []).map((q) => ({
      id: String(q._id || q),
      questionId: q.questionId || null,
      title: q.title || '',
      questionText: q.questionText,
      difficulty: q.difficulty,
      nextQuestion: q.nextQuestion ? String(q.nextQuestion) : null,
      location: q.location
        ? {
            id: String(q.location._id || q.location),
            name: q.location.name,
            latitude: q.location.latitude,
            longitude: q.location.longitude,
            allowedRadiusMeters: q.location.allowedRadiusMeters,
          }
        : null,
      marker: q.marker
        ? {
            id: String(q.marker._id || q.marker),
            name: q.marker.name,
            identifier: q.marker.identifier,
          }
        : null,
    })),
  })),
});

const loadPopulatedAllocation = async (gameId, allocationId) => {
  const alloc = await RouteAllocation.findOne({ _id: allocationId, game: gameId })
    .populate('game', 'name gameId status')
    .populate({
      path: 'routes',
      options: { sort: { routeNumber: 1 } },
      populate: {
        path: 'questions',
        populate: [{ path: 'location' }, { path: 'marker' }],
      },
    })
    .lean();

  if (!alloc) {
    throw createHttpError(404, 'Route allocation not found');
  }

  return serializeAllocation(alloc, alloc.game?.name);
};

const restorePreviousDraft = async (
  gameId,
  previousDraftAlloc,
  previousDraftRoutes,
  originalError
) => {
  try {
    if (previousDraftRoutes && previousDraftRoutes.length > 0) {
      await Route.insertMany(previousDraftRoutes);
    }
    if (previousDraftAlloc) {
      await RouteAllocation.create(previousDraftAlloc);
    }
  } catch (rollbackError) {
    console.error('[allocationService] Draft rollback recovery failed', {
      gameId: String(gameId),
      previousAllocationId: previousDraftAlloc?.allocationId || null,
      operation: 'GENERATE_ALLOCATION',
      originalError: originalError?.message,
      rollbackError: rollbackError.message,
    });
    throw createHttpError(
      500,
      'Allocation generation failed and previous draft recovery also failed; administrator intervention required'
    );
  }
};

const generateDraftAllocation = async (gameId, adminId, options = {}) => {
  assertValidObjectId(gameId, 'game ID');

  const lock = await acquireGameLock(gameId, 'GENERATE_ALLOCATION');
  const { game } = lock;

  try {
    if (['ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED'].includes(game.status)) {
      throw createHttpError(
        400,
        `Cannot generate allocations while game status is ${game.status}`
      );
    }

    const lockedAllocation = await RouteAllocation.findOne({
      game: gameId,
      status: { $in: ['APPROVED', 'LOCKED'] },
    }).lean();

    if (lockedAllocation) {
      throw createHttpError(
        409,
        `Allocation ${lockedAllocation.allocationId} is already ${lockedAllocation.status} and cannot be overwritten`
      );
    }

    const numberOfRoutes = game.configuration?.maxTeams;
    const questionsPerRoute = game.configuration?.questionsPerTeam;
    if (!numberOfRoutes || !questionsPerRoute) {
      throw createHttpError(400, 'Game must configure maxTeams and questionsPerTeam');
    }

    const activeQuestions = await Question.find({ game: gameId, status: 'ACTIVE' })
      .sort({ questionId: 1, createdAt: 1 })
      .lean();

    // Run engine in memory BEFORE modifying any existing DRAFT records
    const engineResult = allocateRoutes({
      questions: activeQuestions,
      numberOfRoutes,
      questionsPerRoute,
      seed: options.seed,
      maxSearchNodes: options.maxSearchNodes,
    });

    if (!engineResult.success) {
      throw createHttpError(400, engineResult.reason, engineResult.validationReport);
    }

    // Snapshot existing DRAFT records in memory for safe rollback on persistence failure
    const previousDraftAlloc = await RouteAllocation.findOne({
      game: gameId,
      status: 'DRAFT',
    }).lean();
    const previousDraftRoutes = await Route.find({
      game: gameId,
      status: 'DRAFT',
    }).lean();

    await lock.assertLockActive();

    await Route.deleteMany({ game: gameId, status: 'DRAFT' });
    await RouteAllocation.deleteMany({ game: gameId, status: 'DRAFT' });

    const maxAttempts = 10;
    let allocationDoc = null;
    let createdRoutes = [];

    try {
      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        const allocationId = await generateCandidateAllocationId(attempt);
        const candidateAlloc = new RouteAllocation({
          allocationId,
          game: gameId,
          routes: [],
          status: 'DRAFT',
          numberOfRoutes,
          questionsPerRoute,
          totalAllocatedQuestions: numberOfRoutes * questionsPerRoute,
          seed: engineResult.seed,
          validationReport: engineResult.validationReport,
          generatedBy: adminId,
        });

        createdRoutes = [];
        try {
          for (let i = 0; i < engineResult.routes.length; i += 1) {
            const chain = engineResult.routes[i];
            const routeDoc = await Route.create({
              game: gameId,
              allocation: candidateAlloc._id,
              routeNumber: i + 1,
              name: `${allocationId} - Route ${i + 1}`,
              questions: chain.map((q) => q._id),
              status: 'DRAFT',
              createdBy: adminId,
            });
            createdRoutes.push(routeDoc);
          }

          candidateAlloc.routes = createdRoutes.map((r) => r._id);
          await candidateAlloc.save();
          allocationDoc = candidateAlloc;
          break;
        } catch (err) {
          await Route.deleteMany({ allocation: candidateAlloc._id }).catch(() => {});
          await RouteAllocation.deleteOne({ _id: candidateAlloc._id }).catch(() => {});

          if (isAllocationIdDuplicateError(err)) {
            if (attempt < maxAttempts - 1) {
              continue;
            }
            throw createHttpError(
              503,
              'Unable to allocate a unique allocationId after multiple attempts; please retry'
            );
          }
          throw err;
        }
      }

      await ActivityLog.appendLog({
        game: gameId,
        player: adminId,
        eventType: previousDraftAlloc
          ? 'ROUTE_ALLOCATION_REGENERATED'
          : 'ROUTE_ALLOCATION_GENERATED',
        details: {
          adminId: String(adminId),
          allocationId: allocationDoc.allocationId,
          numberOfRoutes,
          questionsPerRoute,
          seed: engineResult.seed,
        },
      });
    } catch (err) {
      if (allocationDoc) {
        await Route.deleteMany({ allocation: allocationDoc._id }).catch((cleanupErr) =>
          console.error('[allocationService] Cleanup of partial routes failed:', cleanupErr.message)
        );
        await RouteAllocation.deleteOne({ _id: allocationDoc._id }).catch((cleanupErr) =>
          console.error(
            '[allocationService] Cleanup of partial allocation failed:',
            cleanupErr.message
          )
        );
      }
      await restorePreviousDraft(gameId, previousDraftAlloc, previousDraftRoutes, err);
      throw err;
    }

    return loadPopulatedAllocation(gameId, allocationDoc._id);
  } finally {
    await releaseGameLock(gameId, lock).catch(() => {});
  }
};

const listAllocations = async (gameId) => {
  assertValidObjectId(gameId, 'game ID');
  const game = await Game.findById(gameId).select('name').lean();
  if (!game) {
    throw createHttpError(404, 'Game not found');
  }

  const allocations = await RouteAllocation.find({ game: gameId })
    .sort({ createdAt: -1 })
    .populate({
      path: 'routes',
      options: { sort: { routeNumber: 1 } },
      populate: {
        path: 'questions',
        populate: [{ path: 'location' }, { path: 'marker' }],
      },
    })
    .lean();

  return allocations.map((a) => serializeAllocation(a, game.name));
};

const getAllocationById = async (gameId, allocationId) => {
  assertValidObjectId(gameId, 'game ID');
  assertValidObjectId(allocationId, 'allocation ID');
  return loadPopulatedAllocation(gameId, allocationId);
};

const validateAllocationForApproval = async (game, alloc) => {
  if (
    alloc.numberOfRoutes !== game.configuration?.maxTeams ||
    alloc.questionsPerRoute !== game.configuration?.questionsPerTeam
  ) {
    throw createHttpError(
      409,
      'Allocation configuration no longer matches the game settings (maxTeams / questionsPerTeam); regenerate the draft'
    );
  }

  const routeIds = (alloc.routes || []).map((id) => String(id));
  if (routeIds.length !== alloc.numberOfRoutes) {
    throw createHttpError(
      409,
      `Allocation route count (${routeIds.length}) does not match expected ${alloc.numberOfRoutes}`
    );
  }

  const routes = await Route.find({
    _id: { $in: routeIds },
    game: game._id,
  }).lean();

  if (routes.length !== routeIds.length) {
    throw createHttpError(
      409,
      'One or more allocation routes are missing or do not belong to this game'
    );
  }

  const activeQuestions = await Question.find({
    game: game._id,
    status: 'ACTIVE',
  })
    .select('_id questionId nextQuestion status')
    .lean();

  const activeMap = new Map(activeQuestions.map((q) => [String(q._id), q]));
  const globalUsedQuestionIds = new Set();

  for (const route of routes) {
    const qList = (route.questions || []).map((id) => String(id));
    if (qList.length !== alloc.questionsPerRoute) {
      throw createHttpError(
        409,
        `Route ${route.routeNumber || route._id} has ${qList.length} questions, expected ${alloc.questionsPerRoute}`
      );
    }

    const routeSeen = new Set();
    for (let i = 0; i < qList.length; i += 1) {
      const qId = qList[i];
      if (routeSeen.has(qId)) {
        throw createHttpError(409, `Duplicate question ${qId} inside route ${route._id}`);
      }
      if (globalUsedQuestionIds.has(qId)) {
        throw createHttpError(409, `Question ${qId} is allocated to multiple routes`);
      }
      const qDoc = activeMap.get(qId);
      if (!qDoc) {
        throw createHttpError(
          409,
          `Allocated question ${qId} is missing, inactive, or does not belong to this game`
        );
      }

      if (i < qList.length - 1) {
        const expectedNextId = qList[i + 1];
        if (!qDoc.nextQuestion || String(qDoc.nextQuestion) !== expectedNextId) {
          throw createHttpError(
            409,
            `Broken progression in route ${route.routeNumber || route._id} at ${qDoc.questionId || qId}; regenerate the draft`
          );
        }
      }

      routeSeen.add(qId);
      globalUsedQuestionIds.add(qId);
    }
  }
};

const approveAllocation = async (gameId, allocationId, adminId) => {
  assertValidObjectId(gameId, 'game ID');
  assertValidObjectId(allocationId, 'allocation ID');

  const lock = await acquireGameLock(gameId, 'APPROVE_ALLOCATION');
  const { game } = lock;

  try {
    if (['ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED'].includes(game.status)) {
      throw createHttpError(
        400,
        `Cannot approve allocation while game status is ${game.status}`
      );
    }

    const existing = await RouteAllocation.findOne({
      _id: allocationId,
      game: gameId,
    }).lean();

    if (!existing) {
      throw createHttpError(404, 'Route allocation not found');
    }

    if (existing.status !== 'DRAFT') {
      throw createHttpError(409, `Allocation is already ${existing.status}`);
    }

    await validateAllocationForApproval(game, existing);
    await lock.assertLockActive();

    const updated = await RouteAllocation.findOneAndUpdate(
      { _id: allocationId, game: gameId, status: 'DRAFT' },
      {
        $set: {
          status: 'APPROVED',
          approvedBy: adminId,
          approvedAt: new Date(),
        },
      },
      { returnDocument: 'after' }
    );

    if (!updated) {
      throw createHttpError(409, 'Allocation state changed concurrently; please retry');
    }

    await Route.updateMany(
      { _id: { $in: updated.routes }, game: gameId },
      { $set: { status: 'ACTIVE' } }
    );

    try {
      await ActivityLog.appendLog({
        game: gameId,
        player: adminId,
        eventType: 'ROUTE_ALLOCATION_APPROVED',
        details: {
          adminId: String(adminId),
          allocationId: updated.allocationId,
          numberOfRoutes: updated.numberOfRoutes,
          questionsPerRoute: updated.questionsPerRoute,
        },
      });
    } catch (logError) {
      try {
        await RouteAllocation.updateOne(
          { _id: updated._id, status: 'APPROVED' },
          { $set: { status: 'DRAFT', approvedBy: null, approvedAt: null } }
        );
        await Route.updateMany(
          { _id: { $in: updated.routes }, game: gameId },
          { $set: { status: 'DRAFT' } }
        );
      } catch (rollbackError) {
        console.error('[allocationService] Approval rollback recovery failed', {
          gameId: String(gameId),
          allocationId: updated.allocationId,
          operation: 'APPROVE_ALLOCATION',
          originalError: logError.message,
          rollbackError: rollbackError.message,
        });
        throw createHttpError(
          500,
          'Allocation approval logging failed and status recovery also failed; administrator intervention required'
        );
      }
      throw logError;
    }

    return loadPopulatedAllocation(gameId, updated._id);
  } finally {
    await releaseGameLock(gameId, lock).catch(() => {});
  }
};

module.exports = {
  generateDraftAllocation,
  listAllocations,
  getAllocationById,
  approveAllocation,
  restorePreviousDraft,
};
