const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const Game = require('../models/Game');
const Team = require('../models/Team');
const TeamMember = require('../models/TeamMember');
const Animal = require('../models/Animal');
const Route = require('../models/Route');
const Question = require('../models/Question');
const Encounter = require('../models/Encounter');
const ActivityLog = require('../models/ActivityLog');
const { emitTeamOnlyEvent, emitTeamEvent, emitAdminEvent } = require('../utils/socketRegistry');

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

const serializeEncounter = (enc, animal = null, markerAuthToken = null) => ({
  id: String(enc._id),
  gameId: String(enc.game),
  teamId: String(enc.team),
  questionId: String(enc.question),
  status: enc.status,
  gpsValidatedAt: enc.gpsValidatedAt,
  markerValidatedAt: enc.markerValidatedAt || null,
  expiresAt: enc.expiresAt,
  capturedAt: enc.capturedAt || null,
  distanceMeters: enc.gpsTelemetry?.distanceMeters ?? null,
  ...(markerAuthToken ? { markerAuthToken } : {}),
  animal: animal
    ? {
        id: String(animal._id),
        code: animal.code || null,
        name: animal.name,
        description: animal.description || '',
        modelAssetPath: animal.modelAssetPath,
        previewImagePath: animal.previewImagePath,
      }
    : null,
});

const resolveTeamContext = async (gameId, userId) => {
  assertValidObjectId(gameId, 'game ID');

  const game = await Game.findById(gameId)
    .select('gameId name roomCode status startedAt pausedAt completedAt configuration')
    .lean();
  if (!game) {
    throw createHttpError(404, 'Game not found');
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
    throw createHttpError(
      409,
      'Team registration is not complete; complete registration before entering gameplay'
    );
  }

  const route = await Route.findOne({
    _id: team.assignedRoute,
    game: game._id,
  }).lean();
  if (!route || !Array.isArray(route.questions) || route.questions.length === 0) {
    throw createHttpError(409, 'Assigned route is unavailable or contains no questions');
  }

  return { game, membership, team, route };
};

const buildGameplayPayload = async ({ game, team, route }) => {
  const routeQuestionIds = (route.questions || []).map((id) => String(id));
  const completedIds = (team.completedQuestions || []).map((id) => String(id));
  const completedSet = new Set(completedIds);
  const completionMap = new Map(
    (team.questionCompletions || []).map((entry) => [
      String(entry.question),
      entry.completedAt || null,
    ])
  );

  const totalQuestions = routeQuestionIds.length;
  const completedCount = routeQuestionIds.filter((qId) => completedSet.has(qId)).length;
  const isCompleted = team.status === 'COMPLETED' || completedCount >= totalQuestions;
  const currentIndex = isCompleted ? null : completedCount;
  const currentQuestionId = isCompleted ? null : routeQuestionIds[currentIndex];
  const remainingCount = Math.max(totalQuestions - completedCount, 0);

  const [members, animal, currentQuestionDoc] = await Promise.all([
    TeamMember.find({ team: team._id, status: 'ACTIVE' })
      .populate('user', 'name email role')
      .sort({ joinedAt: 1 })
      .lean(),
    team.assignedAnimal
      ? Animal.findById(team.assignedAnimal)
          .select('code name description modelAssetPath previewImagePath')
          .lean()
      : null,
    currentQuestionId && game.status === 'ACTIVE'
      ? Question.findOne({ _id: currentQuestionId, game: game._id })
          .select('questionId title questionText difficulty status orderIndex location marker')
          .populate('location', 'name allowedRadiusMeters maximumAccuracyMeters status')
          .populate('marker', 'name mindTargetPath referenceImagePath status')
          .lean()
      : null,
  ]);

  if (
    currentQuestionId &&
    game.status === 'ACTIVE' &&
    (!currentQuestionDoc || currentQuestionDoc.status !== 'ACTIVE')
  ) {
    throw createHttpError(409, 'Current question is unavailable or inactive');
  }

  const progression = routeQuestionIds.map((qId, idx) => {
    let state = 'LOCKED';
    if (completedSet.has(qId)) {
      state = 'COMPLETED';
    } else if (!isCompleted && idx === currentIndex) {
      state = 'CURRENT';
    }
    return {
      number: idx + 1,
      status: state,
      completedAt: completionMap.get(qId) || null,
    };
  });

  let activeEncounter = null;
  if (currentQuestionId && game.status === 'ACTIVE') {
    const now = new Date();
    await Encounter.updateMany(
      {
        game: game._id,
        team: team._id,
        question: currentQuestionId,
        isOpen: true,
        expiresAt: { $lte: now },
      },
      { $set: { status: 'EXPIRED', isOpen: false } }
    );

    const openEncounterDoc = await Encounter.findOne({
      game: game._id,
      team: team._id,
      question: currentQuestionId,
      isOpen: true,
      expiresAt: { $gt: now },
      status: { $in: ['GPS_VALIDATED', 'MARKER_VALIDATED'] },
    }).lean();

    if (openEncounterDoc) {
      const encounterAnimal =
        animal && String(animal._id) === String(openEncounterDoc.assignedAnimal)
          ? animal
          : openEncounterDoc.assignedAnimal
            ? await Animal.findById(openEncounterDoc.assignedAnimal)
                .select('code name description modelAssetPath previewImagePath')
                .lean()
            : null;
      activeEncounter = serializeEncounter(openEncounterDoc, encounterAnimal, null);
    }
  }

  return {
    game: {
      id: String(game._id),
      gameId: game.gameId || null,
      name: game.name,
      roomCode: game.roomCode,
      status: game.status,
      requireArCapture: game.configuration?.requireArCapture !== false,
      startedAt: game.startedAt || null,
      pausedAt: game.pausedAt || null,
      completedAt: game.completedAt || null,
    },
    team: {
      id: String(team._id),
      teamCode: team.teamCode || null,
      name: team.name,
      leader: team.leader ? String(team.leader) : null,
      status: team.status,
      registrationStatus: team.registrationStatus,
      assignedAnimal: animal
        ? {
            id: String(animal._id),
            code: animal.code || null,
            name: animal.name,
            previewImagePath: animal.previewImagePath,
          }
        : null,
      assignedRoute: {
        id: String(route._id),
        routeNumber: route.routeNumber || null,
        name: route.name || '',
        totalQuestions,
      },
      members: members.map((m) => ({
        id: String(m._id),
        userId: String(m.user?._id || m.user),
        name: m.user?.name || 'Unknown',
        email: m.user?.email || '',
        role: m.role,
        joinedAt: m.joinedAt,
      })),
    },
    progress: {
      currentQuestionNumber: isCompleted ? null : currentIndex + 1,
      totalQuestions,
      completedCount,
      remainingCount,
      score: team.progress?.score ?? 0,
      isCompleted,
      completedAt: team.completedAt || null,
      lastActivityAt: team.progress?.lastActivityAt || null,
    },
    progression,
    currentQuestion: currentQuestionDoc
      ? {
          id: String(currentQuestionDoc._id),
          questionId: currentQuestionDoc.questionId || null,
          number: currentIndex + 1,
          title: currentQuestionDoc.title || `Clue #${currentIndex + 1}`,
          questionText: currentQuestionDoc.questionText,
          difficulty: currentQuestionDoc.difficulty,
          location: currentQuestionDoc.location
            ? {
                id: String(currentQuestionDoc.location._id),
                name: currentQuestionDoc.location.name,
                allowedRadiusMeters: currentQuestionDoc.location.allowedRadiusMeters,
                maximumAccuracyMeters: currentQuestionDoc.location.maximumAccuracyMeters ?? 30,
              }
            : null,
          marker: currentQuestionDoc.marker
            ? {
                name: currentQuestionDoc.marker.name,
                mindTargetPath: currentQuestionDoc.marker.mindTargetPath,
                referenceImagePath: currentQuestionDoc.marker.referenceImagePath,
              }
            : null,
        }
      : null,
    activeEncounter,
  };
};

const getPlayerDashboard = async (userId) => {
  const memberships = await TeamMember.find({
    user: userId,
    status: 'ACTIVE',
  })
    .select('team game role joinedAt')
    .sort({ joinedAt: -1 })
    .lean();

  if (memberships.length === 0) {
    return { entries: [] };
  }

  const teamIds = memberships.map((m) => m.team);
  const teams = await Team.find({ _id: { $in: teamIds } })
    .sort({ createdAt: -1 })
    .lean();

  const entries = await Promise.all(
    teams.map(async (team) => {
      const [game, members, animal, route] = await Promise.all([
        Game.findById(team.game).select('gameId name roomCode status').lean(),
        TeamMember.find({ team: team._id, status: 'ACTIVE' })
          .populate('user', 'name email role')
          .sort({ joinedAt: 1 })
          .lean(),
        team.assignedAnimal
          ? Animal.findById(team.assignedAnimal)
              .select('code name previewImagePath')
              .lean()
          : null,
        team.assignedRoute
          ? Route.findById(team.assignedRoute).select('routeNumber questions').lean()
          : null,
      ]);

      const totalQuestions = route?.questions?.length ?? team.progress?.totalQuestions ?? 0;
      const completedCount = (team.completedQuestions || []).length;
      const isCompleted =
        team.status === 'COMPLETED' || (totalQuestions > 0 && completedCount >= totalQuestions);
      const remainingCount = Math.max(totalQuestions - completedCount, 0);
      const currentQuestionNumber =
        team.registrationStatus === 'REGISTERED' && !isCompleted && totalQuestions > 0
          ? completedCount + 1
          : null;

      return {
        game: game
          ? {
              id: String(game._id),
              gameId: game.gameId || null,
              name: game.name,
              roomCode: game.roomCode,
              status: game.status,
            }
          : null,
        team: {
          id: String(team._id),
          teamCode: team.teamCode || null,
          name: team.name,
          leader: team.leader ? String(team.leader) : null,
          status: team.status,
          registrationStatus: team.registrationStatus,
          completedAt: team.completedAt || null,
          assignedAnimal: animal
            ? {
                id: String(animal._id),
                code: animal.code || null,
                name: animal.name,
                previewImagePath: animal.previewImagePath,
              }
            : null,
          members: members.map((m) => ({
            id: String(m._id),
            userId: String(m.user?._id || m.user),
            name: m.user?.name || 'Unknown',
            role: m.role,
          })),
        },
        progress: {
          currentQuestionNumber,
          totalQuestions,
          completedCount,
          remainingCount,
          score: team.progress?.score ?? 0,
          isCompleted,
          gameplayStatus: team.status,
        },
      };
    })
  );

  return { entries: entries.filter((e) => e.game !== null) };
};

const getGameplayState = async (gameId, userId) => {
  const ctx = await resolveTeamContext(gameId, userId);
  return buildGameplayPayload(ctx);
};

const getCurrentQuestion = async (gameId, userId) => {
  const ctx = await resolveTeamContext(gameId, userId);
  if (ctx.game.status !== 'ACTIVE' && ctx.team.status !== 'COMPLETED') {
    throw createHttpError(
      409,
      `Gameplay is not active (game status is ${ctx.game.status})`
    );
  }
  const payload = await buildGameplayPayload(ctx);
  return {
    gameStatus: payload.game.status,
    isCompleted: payload.progress.isCompleted,
    progress: payload.progress,
    currentQuestion: payload.currentQuestion,
  };
};

const submitAnswer = async (gameId, payload, userId) => {
  const questionId = payload?.questionId;
  const rawAnswer = payload?.answer;

  assertValidObjectId(gameId, 'game ID');
  assertValidObjectId(questionId, 'question ID');

  if (typeof rawAnswer !== 'string' || !rawAnswer.trim()) {
    throw createHttpError(400, 'Answer is required');
  }
  const normalizedAnswer = rawAnswer.trim().toLowerCase();
  if (normalizedAnswer.length > 500) {
    throw createHttpError(400, 'Answer cannot exceed 500 characters');
  }

  const ctx = await resolveTeamContext(gameId, userId);
  const { game, team, route } = ctx;

  if (game.configuration?.requireArCapture !== false) {
    throw createHttpError(
      409,
      'Direct answer submission is disabled for AR treasure-hunt games; complete GPS validation, marker recognition, and animal capture to advance'
    );
  }

  if (game.status !== 'ACTIVE') {
    throw createHttpError(
      409,
      `Cannot submit answers while game status is ${game.status}`
    );
  }

  if (team.status === 'COMPLETED') {
    throw createHttpError(409, 'Team has already completed all questions');
  }

  const routeQuestionIds = (route.questions || []).map((id) => String(id));
  const completedIds = (team.completedQuestions || []).map((id) => String(id));
  const completedSet = new Set(completedIds);
  const completedCount = routeQuestionIds.filter((qId) => completedSet.has(qId)).length;

  if (completedCount >= routeQuestionIds.length) {
    throw createHttpError(409, 'Team has already completed all questions');
  }

  if (!routeQuestionIds.includes(String(questionId))) {
    throw createHttpError(403, 'Question does not belong to your team’s assigned route');
  }

  if (completedSet.has(String(questionId))) {
    throw createHttpError(409, 'This question has already been completed by your team');
  }

  const expectedQuestionId = routeQuestionIds[completedCount];
  if (String(questionId) !== expectedQuestionId) {
    throw createHttpError(
      400,
      'You must solve the current active question before answering future questions'
    );
  }

  const question = await Question.findOne({
    _id: questionId,
    game: game._id,
  })
    .select('+answerHash')
    .lean();

  if (!question) {
    throw createHttpError(404, 'Question not found in this game');
  }

  if (question.status !== 'ACTIVE') {
    throw createHttpError(409, 'This question is not currently active');
  }

  const isCorrect = await bcrypt.compare(normalizedAnswer, question.answerHash);
  if (!isCorrect) {
    const state = await buildGameplayPayload(ctx);
    return {
      correct: false,
      completed: false,
      message: 'Incorrect answer. Please try again.',
      state,
    };
  }

  // Re-verify game is still ACTIVE right before atomic progression
  const freshGame = await Game.findById(game._id).select('status').lean();
  if (!freshGame || freshGame.status !== 'ACTIVE') {
    throw createHttpError(
      409,
      `Cannot submit answers while game status is ${freshGame ? freshGame.status : 'UNKNOWN'}`
    );
  }

  const isFinal = completedCount + 1 >= routeQuestionIds.length;
  const nextQuestionId = isFinal ? null : routeQuestionIds[completedCount + 1];
  const nextStatus = isFinal ? 'COMPLETED' : 'ACTIVE';
  const pointsEarned = DIFFICULTY_POINTS[question.difficulty] || 100;
  const now = new Date();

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
    const reloaded = await Team.findById(team._id).select('status completedQuestions').lean();
    if (
      reloaded &&
      (reloaded.status === 'COMPLETED' ||
        (reloaded.completedQuestions || []).some((id) => String(id) === String(question._id)))
    ) {
      throw createHttpError(409, 'This question was already completed by your team');
    }
    throw createHttpError(409, 'Team gameplay state changed concurrently; please refresh');
  }

  try {
    await ActivityLog.appendLog({
      game: game._id,
      team: team._id,
      player: userId,
      eventType: 'CLUE_COMPLETED',
      details: {
        questionId: String(question._id),
        questionCode: question.questionId || null,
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
    } catch (rbErr) {
      console.error('[gameplayService] Failed to rollback submitAnswer after ActivityLog error', {
        gameId: String(game._id),
        teamId: String(team._id),
        questionId: String(question._id),
        originalError: logErr.message,
        rollbackError: rbErr.message,
      });
      throw createHttpError(
        500,
        'Gameplay logging failed and state recovery also failed; administrator intervention required'
      );
    }
    throw createHttpError(500, 'Failed to record gameplay completion log');
  }

  const state = await buildGameplayPayload({
    game,
    team: updatedTeam,
    route,
  });

  const eventTimestamp = now.toISOString();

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
    correct: true,
    completed: isFinal,
    pointsEarned,
    completedAt: isFinal ? now : null,
    message: isFinal
      ? 'Final clue solved! Your team has completed the hunt.'
      : 'Correct answer! Advancing to the next clue.',
    state,
  };
};

module.exports = {
  getPlayerDashboard,
  getGameplayState,
  getCurrentQuestion,
  submitAnswer,
  serializeEncounter,
};
