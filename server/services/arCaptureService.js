const crypto = require('crypto');
const mongoose = require('mongoose');
const Game = require('../models/Game');
const Team = require('../models/Team');
const TeamMember = require('../models/TeamMember');
const Question = require('../models/Question');
const Location = require('../models/Location');
const Marker = require('../models/Marker');
const Animal = require('../models/Animal');
const Route = require('../models/Route');
const Encounter = require('../models/Encounter');
const Capture = require('../models/Capture');
const ActivityLog = require('../models/ActivityLog');
const { acquireGameLock, releaseGameLock } = require('../utils/gameLock');
const { emitTeamOnlyEvent, emitTeamEvent, emitAdminEvent } = require('../utils/socketRegistry');
const { getGameplayState, serializeEncounter } = require('./gameplayService');

const DEFAULT_ENCOUNTER_TTL_MS = Number(process.env.ENCOUNTER_TTL_MS) || 10 * 60 * 1000;
const EARTH_RADIUS_METERS = 6371000;

const DIFFICULTY_POINTS = {
  EASY: 100,
  MEDIUM: 200,
  HARD: 300,
};

const createHttpError = (statusCode, message) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

const assertValidObjectId = (id, label = 'ID') => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw createHttpError(400, `Invalid ${label}`);
  }
};

const hashMarkerAuthToken = (token) =>
  crypto.createHash('sha256').update(String(token)).digest('hex');

const timingSafeEqualHex = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
};

const toRadians = (deg) => (deg * Math.PI) / 180;

const haversineDistanceMeters = (lat1, lon1, lat2, lon2) => {
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_METERS * c;
};

const resolveActiveGameplayContext = async (gameId, userId) => {
  assertValidObjectId(gameId, 'game ID');

  const game = await Game.findById(gameId)
    .select('gameId name roomCode status configuration')
    .lean();
  if (!game) {
    throw createHttpError(404, 'Game not found');
  }
  if (game.status !== 'ACTIVE') {
    throw createHttpError(409, `Gameplay is not active (game status is ${game.status})`);
  }

  const membership = await TeamMember.findOne({
    game: game._id,
    user: userId,
    status: 'ACTIVE',
  }).lean();
  if (!membership) {
    throw createHttpError(403, 'You are not an active member of any team in this game');
  }

  const team = await Team.findOne({ _id: membership.team, game: game._id }).lean();
  if (!team) {
    throw createHttpError(404, 'Team not found in this game');
  }
  if (team.registrationStatus !== 'REGISTERED' || !team.assignedRoute) {
    throw createHttpError(409, 'Team registration is not complete');
  }
  if (team.status === 'COMPLETED') {
    throw createHttpError(409, 'Team has already completed all questions');
  }

  const route = await Route.findOne({ _id: team.assignedRoute, game: game._id }).lean();
  if (!route || !Array.isArray(route.questions) || route.questions.length === 0) {
    throw createHttpError(409, 'Assigned route is unavailable or empty');
  }

  const routeQuestionIds = route.questions.map((id) => String(id));
  const completedIds = (team.completedQuestions || []).map((id) => String(id));
  const completedSet = new Set(completedIds);
  const completedCount = routeQuestionIds.filter((qId) => completedSet.has(qId)).length;

  if (completedCount >= routeQuestionIds.length) {
    throw createHttpError(409, 'Team has already completed all questions');
  }

  const currentQuestionId = routeQuestionIds[completedCount];
  const question = await Question.findOne({
    _id: currentQuestionId,
    game: game._id,
  }).lean();

  if (!question || question.status !== 'ACTIVE') {
    throw createHttpError(409, 'Current question is unavailable or inactive');
  }

  return {
    game,
    membership,
    team,
    route,
    routeQuestionIds,
    completedCount,
    question,
  };
};

const validateGpsLocation = async (gameId, payload, userId) => {
  const { latitude, longitude, accuracy, timestamp, questionId } = payload || {};

  if (
    typeof latitude !== 'number' ||
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90
  ) {
    throw createHttpError(400, 'Valid latitude between -90 and 90 is required');
  }
  if (
    typeof longitude !== 'number' ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw createHttpError(400, 'Valid longitude between -180 and 180 is required');
  }
  if (typeof accuracy !== 'number' || !Number.isFinite(accuracy) || accuracy <= 0) {
    throw createHttpError(400, 'Valid positive GPS accuracy in metres is required');
  }

  const ctx = await resolveActiveGameplayContext(gameId, userId);
  const { game, team, question } = ctx;

  if (questionId !== undefined && questionId !== null) {
    assertValidObjectId(questionId, 'question ID');
    if (String(questionId) !== String(question._id)) {
      throw createHttpError(400, 'GPS validation must target your team’s current active clue');
    }
  }

  if (!team.assignedAnimal) {
    throw createHttpError(409, 'Team does not have an assigned animal');
  }

  const location = await Location.findById(question.location).lean();
  if (!location || location.status !== 'ACTIVE') {
    throw createHttpError(409, 'Clue location is unavailable or inactive');
  }

  const allowedRadiusMeters =
    location.allowedRadiusMeters ?? game.configuration?.defaultRadiusMeters ?? 25;
  const maximumAccuracyMeters = location.maximumAccuracyMeters ?? 30;

  if (accuracy > maximumAccuracyMeters) {
    return {
      valid: false,
      reason: 'ACCURACY_INSUFFICIENT',
      message: `GPS accuracy (${Math.round(accuracy)}m) exceeds the maximum allowed (${maximumAccuracyMeters}m).`,
      accuracyMeters: Math.round(accuracy * 100) / 100,
      maximumAccuracyMeters,
      allowedRadiusMeters,
      distanceMeters: null,
      encounter: null,
    };
  }

  const distanceMeters = haversineDistanceMeters(
    latitude,
    longitude,
    location.latitude,
    location.longitude
  );
  const roundedDistance = Math.round(distanceMeters * 100) / 100;

  if (distanceMeters > allowedRadiusMeters) {
    return {
      valid: false,
      reason: 'OUTSIDE_RADIUS',
      message: `You are ${Math.round(distanceMeters)}m away from "${location.name}" (must be within ${allowedRadiusMeters}m).`,
      accuracyMeters: Math.round(accuracy * 100) / 100,
      maximumAccuracyMeters,
      allowedRadiusMeters,
      distanceMeters: roundedDistance,
      encounter: null,
    };
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + DEFAULT_ENCOUNTER_TTL_MS);
  const submittedAt =
    timestamp && !Number.isNaN(new Date(timestamp).getTime()) ? new Date(timestamp) : now;

  // Close any stale expired open encounters before creating/reusing an open encounter
  await Encounter.updateMany(
    {
      game: game._id,
      team: team._id,
      question: question._id,
      isOpen: true,
      expiresAt: { $lte: now },
    },
    { $set: { status: 'EXPIRED', isOpen: false } }
  );

  const newTelemetry = {
    latitude,
    longitude,
    accuracy,
    distanceMeters: roundedDistance,
    submittedAt,
  };
  const plainMarkerAuthToken = crypto.randomBytes(24).toString('hex');
  const markerAuthTokenHash = hashMarkerAuthToken(plainMarkerAuthToken);

  let encounter = await Encounter.findOne({
    game: game._id,
    team: team._id,
    question: question._id,
    isOpen: true,
    expiresAt: { $gt: now },
  }).select('+markerAuthTokenHash');

  let isNewEncounter = false;
  let prevState = null;

  if (!encounter) {
    try {
      encounter = await Encounter.create({
        game: game._id,
        team: team._id,
        question: question._id,
        marker: question.marker,
        location: location._id,
        assignedAnimal: team.assignedAnimal,
        createdBy: userId,
        status: 'GPS_VALIDATED',
        isOpen: true,
        markerAuthTokenHash,
        markerAuthTokenUsedAt: null,
        gpsTelemetry: newTelemetry,
        gpsValidatedAt: now,
        expiresAt,
      });
      isNewEncounter = true;
    } catch (createErr) {
      if (createErr && createErr.code === 11000) {
        // Concurrent teammate just created the single open encounter; reuse it cleanly
        encounter = await Encounter.findOne({
          game: game._id,
          team: team._id,
          question: question._id,
          isOpen: true,
          expiresAt: { $gt: now },
        }).select('+markerAuthTokenHash');
        if (!encounter) {
          throw createHttpError(409, 'Concurrent GPS validation conflict; please retry');
        }
      } else {
        throw createErr;
      }
    }
  }

  if (!isNewEncounter) {
    prevState = {
      gpsTelemetry: encounter.gpsTelemetry,
      gpsValidatedAt: encounter.gpsValidatedAt,
      expiresAt: encounter.expiresAt,
      markerAuthTokenHash: encounter.markerAuthTokenHash || null,
      markerAuthTokenUsedAt: encounter.markerAuthTokenUsedAt || null,
    };

    const updated = await Encounter.findOneAndUpdate(
      {
        _id: encounter._id,
        isOpen: true,
        gpsValidatedAt: prevState.gpsValidatedAt,
      },
      {
        $set: {
          gpsTelemetry: newTelemetry,
          gpsValidatedAt: now,
          expiresAt,
          ...(encounter.status === 'GPS_VALIDATED'
            ? { markerAuthTokenHash, markerAuthTokenUsedAt: null }
            : {}),
        },
      },
      { returnDocument: 'after' }
    ).lean();

    if (!updated) {
      throw createHttpError(409, 'Encounter updated concurrently; please retry');
    }
    encounter = updated;
  }

  try {
    await ActivityLog.appendLog({
      game: game._id,
      team: team._id,
      player: userId,
      eventType: 'LOCATION_VALIDATED',
      details: {
        questionId: String(question._id),
        locationId: String(location._id),
        distanceMeters: roundedDistance,
        accuracyMeters: Math.round(accuracy * 100) / 100,
        encounterId: String(encounter._id),
      },
    });
  } catch (logErr) {
    try {
      if (isNewEncounter) {
        await Encounter.deleteOne({
          _id: encounter._id,
          isOpen: true,
          status: 'GPS_VALIDATED',
        });
      } else if (prevState) {
        await Encounter.updateOne(
          {
            _id: encounter._id,
            isOpen: true,
            gpsValidatedAt: now,
          },
          {
            $set: {
              gpsTelemetry: prevState.gpsTelemetry,
              gpsValidatedAt: prevState.gpsValidatedAt,
              expiresAt: prevState.expiresAt,
              markerAuthTokenHash: prevState.markerAuthTokenHash,
              markerAuthTokenUsedAt: prevState.markerAuthTokenUsedAt,
            },
          }
        );
      }
    } catch (rbErr) {
      console.error('[arCaptureService] CRITICAL: Failed to rollback validateGpsLocation:', {
        gameId: String(game._id),
        teamId: String(team._id),
        encounterId: String(encounter._id),
        originalError: logErr.message,
        rollbackError: rbErr.message,
      });
      throw createHttpError(
        500,
        'GPS logging failed and encounter rollback also failed; administrator intervention required'
      );
    }
    throw createHttpError(500, 'Failed to record GPS validation log');
  }

  const tokenToReturn =
    encounter.status === 'GPS_VALIDATED' ? plainMarkerAuthToken : null;
  const animal =
    !isNewEncounter && encounter.assignedAnimal
      ? await Animal.findById(encounter.assignedAnimal)
          .select('code name description modelAssetPath previewImagePath')
          .lean()
      : null;

  return {
    valid: true,
    reason: null,
    message: `Location validated (${Math.round(distanceMeters)}m from ${location.name}).`,
    accuracyMeters: Math.round(accuracy * 100) / 100,
    maximumAccuracyMeters,
    allowedRadiusMeters,
    distanceMeters: roundedDistance,
    encounter: serializeEncounter(encounter, animal, tokenToReturn),
  };
};

const recognizeMarker = async (gameId, payload, userId) => {
  const { markerAuthToken, markerIdentifier, encounterId } = payload || {};
  const cleanToken =
    typeof markerAuthToken === 'string' ? markerAuthToken.trim() : '';
  const cleanIdentifier =
    typeof markerIdentifier === 'string' ? markerIdentifier.trim() : '';

  if (!cleanToken) {
    throw createHttpError(400, 'markerAuthToken is required');
  }
  if (!encounterId) {
    throw createHttpError(400, 'encounterId is required');
  }
  assertValidObjectId(encounterId, 'encounter ID');

  const ctx = await resolveActiveGameplayContext(gameId, userId);
  const { game, team, question } = ctx;

  const expectedMarker = await Marker.findById(question.marker).lean();
  if (!expectedMarker) {
    throw createHttpError(404, 'Configured clue marker not found');
  }
  if (expectedMarker.status !== 'ACTIVE') {
    throw createHttpError(409, 'Marker is currently inactive');
  }
  if (String(expectedMarker.location) !== String(question.location)) {
    throw createHttpError(409, 'Marker location does not match the expected clue location');
  }

  if (cleanIdentifier) {
    const providedMarker = await Marker.findOne({ identifier: cleanIdentifier }).lean();
    if (!providedMarker) {
      throw createHttpError(404, 'Recognized marker is not registered');
    }
    if (providedMarker.status !== 'ACTIVE') {
      throw createHttpError(409, 'Marker is currently inactive');
    }
    if (String(providedMarker._id) !== String(question.marker)) {
      throw createHttpError(403, 'This marker does not belong to your team’s current clue');
    }
  }

  const encounter = await Encounter.findOne({
    _id: encounterId,
    game: game._id,
    team: team._id,
    question: question._id,
  }).select('+markerAuthTokenHash');

  if (!encounter) {
    throw createHttpError(404, 'Encounter not found for your team’s current clue');
  }
  if (encounter.status === 'CAPTURED') {
    throw createHttpError(409, 'This encounter has already been captured');
  }

  const now = new Date();
  if (!encounter.isOpen || encounter.status === 'EXPIRED' || encounter.expiresAt <= now) {
    if (encounter.isOpen || encounter.status !== 'EXPIRED') {
      await Encounter.updateOne(
        { _id: encounter._id, isOpen: true },
        { $set: { status: 'EXPIRED', isOpen: false } }
      );
    }
    throw createHttpError(409, 'GPS encounter has expired; please re-validate your location');
  }

  if (encounter.status !== 'GPS_VALIDATED' || encounter.markerAuthTokenUsedAt) {
    throw createHttpError(409, 'Marker authorization token has already been used');
  }

  const submittedTokenHash = hashMarkerAuthToken(cleanToken);
  if (
    !encounter.markerAuthTokenHash ||
    !timingSafeEqualHex(submittedTokenHash, encounter.markerAuthTokenHash)
  ) {
    throw createHttpError(403, 'Invalid marker authorization token');
  }

  const animal = await Animal.findById(team.assignedAnimal).lean();
  if (!animal || animal.status !== 'AVAILABLE') {
    throw createHttpError(409, 'Assigned team animal is unavailable');
  }

  const prevTokenHash = encounter.markerAuthTokenHash;

  const updatedEncounter = await Encounter.findOneAndUpdate(
    {
      _id: encounter._id,
      game: game._id,
      team: team._id,
      question: question._id,
      status: 'GPS_VALIDATED',
      isOpen: true,
      markerAuthTokenHash: prevTokenHash,
      markerAuthTokenUsedAt: null,
      expiresAt: { $gt: now },
    },
    {
      $set: {
        status: 'MARKER_VALIDATED',
        markerValidatedAt: now,
        markerAuthTokenUsedAt: now,
        markerAuthTokenHash: null,
        assignedAnimal: animal._id,
      },
    },
    { returnDocument: 'after' }
  ).lean();

  if (!updatedEncounter) {
    throw createHttpError(409, 'Encounter state changed or expired concurrently');
  }

  try {
    await ActivityLog.appendLog({
      game: game._id,
      team: team._id,
      player: userId,
      eventType: 'MARKER_RECOGNIZED',
      details: {
        questionId: String(question._id),
        markerId: String(expectedMarker._id),
        encounterId: String(updatedEncounter._id),
      },
    });
    await ActivityLog.appendLog({
      game: game._id,
      team: team._id,
      player: userId,
      eventType: 'ANIMAL_ENCOUNTERED',
      details: {
        questionId: String(question._id),
        animalId: String(animal._id),
        animalName: animal.name,
        encounterId: String(updatedEncounter._id),
      },
    });
  } catch (logErr) {
    await Encounter.updateOne(
      { _id: updatedEncounter._id, status: 'MARKER_VALIDATED', isOpen: true },
      {
        $set: {
          status: 'GPS_VALIDATED',
          markerValidatedAt: null,
          markerAuthTokenUsedAt: null,
          markerAuthTokenHash: prevTokenHash,
        },
      }
    ).catch((rbErr) =>
      console.error('[arCaptureService] Failed to rollback marker encounter:', rbErr.message)
    );
    throw createHttpError(500, 'Failed to record marker recognition log');
  }

  return {
    recognized: true,
    message: `Marker "${expectedMarker.name}" verified! ${animal.name} has appeared.`,
    encounter: serializeEncounter(updatedEncounter, animal),
  };
};

const getEncounter = async (gameId, encounterId, userId) => {
  assertValidObjectId(gameId, 'game ID');
  assertValidObjectId(encounterId, 'encounter ID');

  const membership = await TeamMember.findOne({
    game: gameId,
    user: userId,
    status: 'ACTIVE',
  }).lean();
  if (!membership) {
    throw createHttpError(403, 'You are not an active member of any team in this game');
  }

  const encounter = await Encounter.findOne({
    _id: encounterId,
    game: gameId,
    team: membership.team,
  }).lean();
  if (!encounter) {
    throw createHttpError(404, 'Encounter not found for your team');
  }

  const now = new Date();
  if (encounter.isOpen && encounter.expiresAt <= now) {
    await Encounter.updateOne(
      { _id: encounter._id, isOpen: true },
      { $set: { status: 'EXPIRED', isOpen: false } }
    );
    encounter.status = 'EXPIRED';
    encounter.isOpen = false;
  }

  const animal =
    encounter.status === 'MARKER_VALIDATED' || encounter.status === 'CAPTURED'
      ? await Animal.findById(encounter.assignedAnimal).lean()
      : null;

  return serializeEncounter(encounter, animal);
};

const captureAnimal = async (gameId, payload, userId) => {
  const { encounterId, captureRequestId } = payload || {};
  assertValidObjectId(gameId, 'game ID');
  assertValidObjectId(encounterId, 'encounter ID');

  const cleanReqId =
    typeof captureRequestId === 'string' && captureRequestId.trim()
      ? captureRequestId.trim()
      : null;

  const lock = await acquireGameLock(gameId, 'CAPTURE_ANIMAL');

  try {
    const ctx = await resolveActiveGameplayContext(gameId, userId);
    const { game, team, routeQuestionIds, completedCount, question } = ctx;

    if (cleanReqId) {
      const existingCapture = await Capture.findOne({
        game: game._id,
        team: team._id,
        idempotencyKey: cleanReqId,
      }).lean();
      if (existingCapture) {
        const state = await getGameplayState(gameId, userId);
        return {
          captured: true,
          idempotentReplay: true,
          message: 'Animal capture already recorded.',
          state,
        };
      }
    }

    const encounter = await Encounter.findOne({
      _id: encounterId,
      game: game._id,
      team: team._id,
    }).lean();

    if (!encounter) {
      throw createHttpError(404, 'Encounter not found for your team');
    }
    if (String(encounter.question) !== String(question._id)) {
      throw createHttpError(409, 'Encounter does not match your team’s current active clue');
    }
    if (encounter.status === 'CAPTURED') {
      throw createHttpError(409, 'This encounter has already been captured');
    }
    if (encounter.status !== 'MARKER_VALIDATED' || !encounter.isOpen) {
      throw createHttpError(409, 'Marker recognition is required before capturing the animal');
    }

    const now = new Date();
    if (encounter.expiresAt <= now) {
      await Encounter.updateOne(
        { _id: encounter._id, isOpen: true },
        { $set: { status: 'EXPIRED', isOpen: false } }
      );
      throw createHttpError(409, 'Encounter has expired; please re-validate GPS and marker');
    }

    if (String(encounter.assignedAnimal) !== String(team.assignedAnimal)) {
      throw createHttpError(409, 'Encounter animal does not match team assignment');
    }

    const animal = await Animal.findById(team.assignedAnimal).lean();
    if (!animal) {
      throw createHttpError(404, 'Assigned animal not found');
    }

    await lock.assertLockActive();
    const stillActiveGame = await Game.exists({ _id: game._id, status: 'ACTIVE' });
    if (!stillActiveGame) {
      throw createHttpError(409, 'Game is no longer active; capture rejected');
    }

    // Step 1: Atomically claim the encounter as CAPTURED & closed
    let lockedEncounter = null;
    try {
      lockedEncounter = await Encounter.findOneAndUpdate(
        {
          _id: encounter._id,
          game: game._id,
          team: team._id,
          question: question._id,
          status: 'MARKER_VALIDATED',
          isOpen: true,
          expiresAt: { $gt: now },
        },
        {
          $set: {
            status: 'CAPTURED',
            isOpen: false,
            capturedAt: now,
            ...(cleanReqId ? { captureRequestId: cleanReqId } : {}),
          },
        },
        { returnDocument: 'after' }
      ).lean();
    } catch (err) {
      if (err && err.code === 11000) {
        throw createHttpError(409, 'Duplicate capture request conflict');
      }
      throw err;
    }

    if (!lockedEncounter) {
      throw createHttpError(409, 'Encounter was already captured or expired concurrently');
    }

    // Step 2: Create Capture document (enforces unique { game, team, question })
    let createdCapture = null;
    try {
      createdCapture = await Capture.create({
        game: game._id,
        team: team._id,
        player: userId,
        question: question._id,
        animal: animal._id,
        marker: question.marker,
        encounter: lockedEncounter._id,
        idempotencyKey: cleanReqId,
        validationStatus: 'VALIDATED',
      });
    } catch (capErr) {
      await Encounter.updateOne(
        { _id: lockedEncounter._id, status: 'CAPTURED' },
        { $set: { status: 'MARKER_VALIDATED', isOpen: true, capturedAt: null } }
      ).catch((rbErr) =>
        console.error('[arCaptureService] Failed to revert Encounter after Capture error:', rbErr.message)
      );
      if (capErr && capErr.code === 11000) {
        throw createHttpError(409, 'This clue has already been captured by your team');
      }
      throw capErr;
    }

    // Step 3: Atomically advance Team progress
    const isFinal = completedCount + 1 >= routeQuestionIds.length;
    const nextQuestionId = isFinal ? null : routeQuestionIds[completedCount + 1];
    const nextStatus = isFinal ? 'COMPLETED' : 'ACTIVE';
    const pointsEarned = DIFFICULTY_POINTS[question.difficulty] || 100;

    const prevStatus = team.status;
    const prevCurrentQuestion = team.currentQuestion || null;
    const prevCompletedAt = team.completedAt || null;
    const prevScore = team.progress?.score ?? 0;
    const prevLastActivityAt = team.progress?.lastActivityAt || null;

    const updatedTeam = await Team.findOneAndUpdate(
      {
        _id: team._id,
        game: game._id,
        registrationStatus: 'REGISTERED',
        status: { $ne: 'COMPLETED' },
        completedQuestions: { $ne: question._id },
        'progress.completedCount': completedCount,
      },
      {
        $set: {
          status: nextStatus,
          currentQuestion: nextQuestionId,
          completedAt: isFinal ? now : null,
          'progress.completedCount': completedCount + 1,
          'progress.totalQuestions': routeQuestionIds.length,
          'progress.lastActivityAt': now,
        },
        $inc: {
          'progress.score': pointsEarned,
        },
        $push: {
          completedQuestions: question._id,
          questionCompletions: {
            question: question._id,
            answeredBy: userId,
            completedAt: now,
          },
        },
      },
      { returnDocument: 'after' }
    ).lean();

    if (!updatedTeam) {
      await Capture.deleteOne({ _id: createdCapture._id }).catch((rbErr) =>
        console.error('[arCaptureService] Failed to delete Capture after Team conflict:', rbErr.message)
      );
      await Encounter.updateOne(
        { _id: lockedEncounter._id, status: 'CAPTURED' },
        { $set: { status: 'MARKER_VALIDATED', isOpen: true, capturedAt: null } }
      ).catch((rbErr) =>
        console.error('[arCaptureService] Failed to revert Encounter after Team conflict:', rbErr.message)
      );
      throw createHttpError(409, 'Team progress changed concurrently; please refresh');
    }

    // Step 4: Append ActivityLogs with full guarded compensating rollback
    try {
      await ActivityLog.appendLog({
        game: game._id,
        team: team._id,
        player: userId,
        eventType: 'ANIMAL_CAPTURED',
        details: {
          questionId: String(question._id),
          animalId: String(animal._id),
          animalName: animal.name,
          encounterId: String(lockedEncounter._id),
          captureId: String(createdCapture._id),
        },
      });
      await ActivityLog.appendLog({
        game: game._id,
        team: team._id,
        player: userId,
        eventType: 'CLUE_COMPLETED',
        details: {
          questionId: String(question._id),
          questionNumber: completedCount + 1,
          pointsEarned,
        },
      });
      if (isFinal) {
        await ActivityLog.appendLog({
          game: game._id,
          team: team._id,
          player: userId,
          eventType: 'FINAL_TREASURE_COMPLETED',
          details: {
            teamCode: team.teamCode,
            teamName: team.name,
            totalQuestions: routeQuestionIds.length,
            score: updatedTeam.progress?.score ?? prevScore + pointsEarned,
            completedAt: now.toISOString(),
          },
        });
      }
    } catch (logErr) {
      try {
        await Team.updateOne(
          {
            _id: team._id,
            'progress.completedCount': completedCount + 1,
            completedQuestions: question._id,
          },
          {
            $set: {
              status: prevStatus,
              currentQuestion: prevCurrentQuestion,
              completedAt: prevCompletedAt,
              'progress.completedCount': completedCount,
              'progress.score': prevScore,
              'progress.lastActivityAt': prevLastActivityAt,
            },
            $pull: {
              completedQuestions: question._id,
              questionCompletions: { question: question._id },
            },
          }
        );
        await Capture.deleteOne({ _id: createdCapture._id });
        await Encounter.updateOne(
          { _id: lockedEncounter._id, status: 'CAPTURED' },
          {
            $set: {
              status: 'MARKER_VALIDATED',
              isOpen: true,
              capturedAt: null,
              captureRequestId: null,
            },
          }
        );
      } catch (rbErr) {
        console.error('[arCaptureService] CRITICAL: Failed to rollback capture after ActivityLog error', {
          gameId: String(game._id),
          teamId: String(team._id),
          encounterId: String(lockedEncounter._id),
          captureId: String(createdCapture._id),
          originalError: logErr.message,
          rollbackError: rbErr.message,
        });
        throw createHttpError(
          500,
          'Capture logging failed and state recovery also failed; administrator intervention required'
        );
      }
      throw createHttpError(500, 'Failed to record capture activity log');
    }

    const state = await getGameplayState(gameId, userId);

    const eventTimestamp = now.toISOString();

    emitTeamOnlyEvent(team._id, game._id, 'ANIMAL_CAPTURED', {
      gameId: String(game._id),
      teamId: String(team._id),
      animal: {
        id: String(animal._id),
        code: animal.code || null,
        name: animal.name,
        previewImagePath: animal.previewImagePath,
      },
      captureStatus: 'VALIDATED',
      completedQuestion: {
        id: String(question._id),
        number: completedCount + 1,
      },
      timestamp: eventTimestamp,
    });

    emitTeamOnlyEvent(team._id, game._id, 'TEAM_PROGRESS_UPDATED', {
      gameId: String(game._id),
      teamId: String(team._id),
      currentQuestion: state.currentQuestion,
      completedQuestions: (updatedTeam.completedQuestions || []).map(String),
      progress: state.progress,
      teamStatus: state.team.status,
      completedAt: state.progress.completedAt,
      timestamp: eventTimestamp,
    });

    emitAdminEvent(game._id, 'ADMIN_ANIMAL_CAPTURED', {
      gameId: String(game._id),
      teamId: String(team._id),
      teamName: team.name,
      animalName: animal.name,
      completedQuestionNumber: completedCount + 1,
      timestamp: eventTimestamp,
    });

    emitAdminEvent(game._id, 'ADMIN_TEAM_PROGRESS_UPDATED', {
      gameId: String(game._id),
      teamId: String(team._id),
      teamName: team.name,
      completedCount: state.progress.completedCount,
      totalQuestions: state.progress.totalQuestions,
      teamStatus: state.team.status,
      completedAt: state.progress.completedAt,
      timestamp: eventTimestamp,
    });

    if (isFinal) {
      emitTeamEvent(team._id, game._id, 'TEAM_COMPLETED', {
        gameId: String(game._id),
        teamId: String(team._id),
        teamStatus: 'COMPLETED',
        completedAt: state.progress.completedAt,
        finalProgress: state.progress,
        timestamp: eventTimestamp,
      });
    }

    return {
      captured: true,
      idempotentReplay: false,
      completed: isFinal,
      pointsEarned,
      completedAt: isFinal ? now : null,
      message: isFinal
        ? `${animal.name} captured! Final clue complete — expedition finished!`
        : `${animal.name} captured! Advancing to the next clue.`,
      capture: {
        id: String(createdCapture._id),
        capturedAt: createdCapture.capturedAt,
        animal: {
          id: String(animal._id),
          name: animal.name,
        },
      },
      state,
    };
  } finally {
    await releaseGameLock(gameId, lock).catch(() => {});
  }
};

module.exports = {
  validateGpsLocation,
  recognizeMarker,
  getEncounter,
  captureAnimal,
  haversineDistanceMeters,
};
