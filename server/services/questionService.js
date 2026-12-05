const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const Game = require('../models/Game');
const Question = require('../models/Question');
const Location = require('../models/Location');
const Marker = require('../models/Marker');
const RouteAllocation = require('../models/RouteAllocation');
const ActivityLog = require('../models/ActivityLog');
const { acquireGameLock, releaseGameLock } = require('../utils/gameLock');

const QUESTION_DIFFICULTIES = ['EASY', 'MEDIUM', 'HARD'];
const QUESTION_STATUSES = ['DRAFT', 'ACTIVE', 'INACTIVE', 'ARCHIVED'];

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

const assertGameEditableForQuestions = async (gameId) => {
  assertValidObjectId(gameId, 'game ID');
  const game = await Game.findById(gameId).select('status gameId name').lean();
  if (!game) {
    throw createHttpError(404, 'Game not found');
  }
  if (['ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED'].includes(game.status)) {
    throw createHttpError(
      400,
      `Cannot modify questions while game status is ${game.status}`
    );
  }
  const lockedAllocation = await RouteAllocation.exists({
    game: gameId,
    status: { $in: ['APPROVED', 'LOCKED'] },
  });
  if (lockedAllocation) {
    throw createHttpError(
      409,
      'Cannot modify questions after a route allocation has been approved or locked'
    );
  }
  return game;
};

const serializeQuestion = (q) => ({
  id: String(q._id),
  questionId: q.questionId || null,
  title: q.title || '',
  game: String(q.game),
  questionText: q.questionText,
  difficulty: q.difficulty,
  status: q.status,
  orderIndex: q.orderIndex ?? null,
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
  nextQuestion: q.nextQuestion
    ? typeof q.nextQuestion === 'object' && q.nextQuestion._id
      ? {
          id: String(q.nextQuestion._id),
          questionId: q.nextQuestion.questionId || null,
          title: q.nextQuestion.title || '',
          status: q.nextQuestion.status,
        }
      : String(q.nextQuestion)
    : null,
  createdAt: q.createdAt,
  updatedAt: q.updatedAt,
});

const generateNextQuestionId = async (gameId) => {
  const existing = await Question.find({
    game: gameId,
    questionId: /^Q\d+$/,
  })
    .select('questionId')
    .lean();

  let maxNum = 0;
  for (const item of existing) {
    const parsed = Number.parseInt(item.questionId.slice(1), 10);
    if (!Number.isNaN(parsed) && parsed > maxNum) {
      maxNum = parsed;
    }
  }
  return `Q${String(maxNum + 1).padStart(3, '0')}`;
};

const resolveLocation = async (payload, fallbackName) => {
  if (payload.locationId) {
    assertValidObjectId(payload.locationId, 'location ID');
    const loc = await Location.findById(payload.locationId);
    if (!loc || loc.status !== 'ACTIVE') {
      throw createHttpError(400, 'Referenced location does not exist or is not ACTIVE');
    }
    return loc._id;
  }

  const lat = Number(payload.latitude);
  const lng = Number(payload.longitude);
  const radius =
    payload.allowedRadiusMeters !== undefined ? Number(payload.allowedRadiusMeters) : 25;

  if (
    payload.latitude === undefined ||
    payload.longitude === undefined ||
    Number.isNaN(lat) ||
    Number.isNaN(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    throw createHttpError(400, 'Valid latitude (-90..90) and longitude (-180..180) are required');
  }

  if (Number.isNaN(radius) || radius < 1 || radius > 10000) {
    throw createHttpError(400, 'GPS allowedRadiusMeters must be between 1 and 10000');
  }

  const locName =
    typeof payload.locationName === 'string' && payload.locationName.trim()
      ? payload.locationName.trim()
      : `${fallbackName} Location`;

  const createdLoc = await Location.create({
    name: locName.slice(0, 150),
    latitude: lat,
    longitude: lng,
    allowedRadiusMeters: radius,
    status: 'ACTIVE',
  });

  return createdLoc._id;
};

const validateNextQuestionRef = async (gameId, currentQuestionId, nextQuestionId) => {
  if (!nextQuestionId) {
    return null;
  }

  assertValidObjectId(nextQuestionId, 'nextQuestion ID');

  if (currentQuestionId && String(currentQuestionId) === String(nextQuestionId)) {
    throw createHttpError(400, 'A question cannot reference itself as its next question');
  }

  const target = await Question.findById(nextQuestionId).select('game status nextQuestion').lean();
  if (!target) {
    throw createHttpError(400, 'Referenced nextQuestion does not exist');
  }

  if (String(target.game) !== String(gameId)) {
    throw createHttpError(400, 'nextQuestion must belong to the same game');
  }

  if (target.status !== 'ACTIVE') {
    throw createHttpError(400, 'nextQuestion must reference an ACTIVE question');
  }

  // Cycle detection across existing progression links in this game
  if (currentQuestionId) {
    const gameQuestions = await Question.find({ game: gameId })
      .select('_id nextQuestion')
      .lean();
    const nextMap = new Map(
      gameQuestions.map((q) => [String(q._id), q.nextQuestion ? String(q.nextQuestion) : null])
    );

    const visited = new Set([String(currentQuestionId)]);
    let cursor = String(nextQuestionId);

    while (cursor) {
      if (visited.has(cursor)) {
        throw createHttpError(400, 'Circular question progression detected');
      }
      visited.add(cursor);
      cursor = nextMap.get(cursor) || null;
    }
  }

  return target._id;
};

const createQuestion = async (gameId, payload, adminId) => {
  await assertGameEditableForQuestions(gameId);

  const title = typeof payload.title === 'string' ? payload.title.trim() : '';
  if (!title || title.length > 150) {
    throw createHttpError(400, 'Question title is required and cannot exceed 150 characters');
  }

  const questionText =
    typeof payload.questionText === 'string' ? payload.questionText.trim() : '';
  if (!questionText || questionText.length > 2000) {
    throw createHttpError(400, 'Question text is required and cannot exceed 2000 characters');
  }

  const correctAnswer =
    typeof payload.correctAnswer === 'string' ? payload.correctAnswer.trim() : '';
  if (!correctAnswer) {
    throw createHttpError(400, 'Correct answer is required');
  }

  const difficulty = payload.difficulty
    ? String(payload.difficulty).trim().toUpperCase()
    : 'MEDIUM';
  if (!QUESTION_DIFFICULTIES.includes(difficulty)) {
    throw createHttpError(400, 'Difficulty must be EASY, MEDIUM, or HARD');
  }

  const status = payload.status ? String(payload.status).trim().toUpperCase() : 'ACTIVE';
  if (!['ACTIVE', 'INACTIVE'].includes(status)) {
    throw createHttpError(400, 'Initial question status must be ACTIVE or INACTIVE');
  }

  assertValidObjectId(payload.markerId, 'marker ID');
  const marker = await Marker.findById(payload.markerId).lean();
  if (!marker || marker.status !== 'ACTIVE') {
    throw createHttpError(400, 'Referenced marker does not exist or is not ACTIVE');
  }

  const markerInUse = await Question.exists({ game: gameId, marker: marker._id });
  if (markerInUse) {
    throw createHttpError(409, 'This marker is already assigned to another question in this game');
  }

  const locationId = await resolveLocation(payload, title);
  const answerHash = await bcrypt.hash(correctAnswer.toLowerCase(), 10);

  let question;
  const lock = payload.nextQuestion
    ? await acquireGameLock(gameId, 'CREATE_QUESTION_PROGRESSION')
    : null;

  try {
    const nextQuestionId = await validateNextQuestionRef(gameId, null, payload.nextQuestion);
    const questionId = await generateNextQuestionId(gameId);

    if (lock) {
      await lock.assertLockActive();
    }

    question = await Question.create({
      questionId,
      title,
      game: gameId,
      questionText,
      answerHash,
      difficulty,
      location: locationId,
      marker: marker._id,
      nextQuestion: nextQuestionId,
      status,
    });
  } finally {
    if (lock) {
      await releaseGameLock(gameId, lock).catch(() => {});
    }
  }

  await ActivityLog.appendLog({
    game: gameId,
    player: adminId,
    eventType: 'QUESTION_CREATED',
    details: {
      adminId: String(adminId),
      questionObjectId: String(question._id),
      questionId: question.questionId,
      title: question.title,
    },
  });

  const populated = await Question.findById(question._id)
    .populate('location')
    .populate('marker')
    .populate('nextQuestion', 'questionId title status')
    .lean();

  return serializeQuestion(populated);
};

const listQuestions = async (
  gameId,
  { search = '', difficulty = '', status = '', page = 1, limit = 25 } = {}
) => {
  assertValidObjectId(gameId, 'game ID');
  const gameExists = await Game.exists({ _id: gameId });
  if (!gameExists) {
    throw createHttpError(404, 'Game not found');
  }

  const safePage = Math.max(Number.parseInt(page, 10) || 1, 1);
  const safeLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 25, 1), 100);

  const filter = { game: gameId };
  if (difficulty && difficulty !== 'ALL') {
    const normDiff = String(difficulty).trim().toUpperCase();
    if (!QUESTION_DIFFICULTIES.includes(normDiff)) {
      throw createHttpError(400, 'Invalid difficulty filter');
    }
    filter.difficulty = normDiff;
  }

  if (status && status !== 'ALL') {
    const normStatus = String(status).trim().toUpperCase();
    if (!QUESTION_STATUSES.includes(normStatus)) {
      throw createHttpError(400, 'Invalid status filter');
    }
    filter.status = normStatus;
  }

  const trimmed = typeof search === 'string' ? search.trim() : '';
  if (trimmed) {
    const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    filter.$or = [{ title: regex }, { questionId: regex }, { questionText: regex }];
  }

  const [items, total] = await Promise.all([
    Question.find(filter)
      .sort({ questionId: 1, createdAt: 1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .populate('location')
      .populate('marker')
      .populate('nextQuestion', 'questionId title status')
      .lean(),
    Question.countDocuments(filter),
  ]);

  return {
    questions: items.map(serializeQuestion),
    pagination: {
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.max(Math.ceil(total / safeLimit), 1),
    },
  };
};

const getQuestionById = async (gameId, questionId) => {
  assertValidObjectId(gameId, 'game ID');
  assertValidObjectId(questionId, 'question ID');

  const question = await Question.findOne({ _id: questionId, game: gameId })
    .populate('location')
    .populate('marker')
    .populate('nextQuestion', 'questionId title status')
    .lean();

  if (!question) {
    throw createHttpError(404, 'Question not found in this game');
  }

  return serializeQuestion(question);
};

const updateQuestion = async (gameId, questionId, payload, adminId) => {
  await assertGameEditableForQuestions(gameId);
  assertValidObjectId(questionId, 'question ID');

  const question = await Question.findOne({ _id: questionId, game: gameId });
  if (!question) {
    throw createHttpError(404, 'Question not found in this game');
  }

  if (payload.title !== undefined) {
    const cleanTitle = typeof payload.title === 'string' ? payload.title.trim() : '';
    if (!cleanTitle || cleanTitle.length > 150) {
      throw createHttpError(400, 'Question title must be between 1 and 150 characters');
    }
    question.title = cleanTitle;
  }

  if (payload.questionText !== undefined) {
    const cleanText =
      typeof payload.questionText === 'string' ? payload.questionText.trim() : '';
    if (!cleanText || cleanText.length > 2000) {
      throw createHttpError(400, 'Question text must be between 1 and 2000 characters');
    }
    question.questionText = cleanText;
  }

  if (payload.correctAnswer !== undefined) {
    const cleanAns =
      typeof payload.correctAnswer === 'string' ? payload.correctAnswer.trim() : '';
    if (!cleanAns) {
      throw createHttpError(400, 'Correct answer cannot be empty');
    }
    question.answerHash = await bcrypt.hash(cleanAns.toLowerCase(), 10);
  }

  if (payload.difficulty !== undefined) {
    const diff = String(payload.difficulty).trim().toUpperCase();
    if (!QUESTION_DIFFICULTIES.includes(diff)) {
      throw createHttpError(400, 'Difficulty must be EASY, MEDIUM, or HARD');
    }
    question.difficulty = diff;
  }

  if (payload.markerId !== undefined && String(payload.markerId) !== String(question.marker)) {
    assertValidObjectId(payload.markerId, 'marker ID');
    const marker = await Marker.findById(payload.markerId).lean();
    if (!marker || marker.status !== 'ACTIVE') {
      throw createHttpError(400, 'Referenced marker does not exist or is not ACTIVE');
    }
    const markerInUse = await Question.exists({
      game: gameId,
      marker: marker._id,
      _id: { $ne: question._id },
    });
    if (markerInUse) {
      throw createHttpError(409, 'This marker is already assigned to another question in this game');
    }
    question.marker = marker._id;
  }

  if (
    payload.locationId !== undefined ||
    payload.latitude !== undefined ||
    payload.longitude !== undefined
  ) {
    question.location = await resolveLocation(payload, question.title || 'Question');
  }

  if (payload.nextQuestion !== undefined) {
    const lock = await acquireGameLock(gameId, 'QUESTION_PROGRESSION');
    try {
      question.nextQuestion = await validateNextQuestionRef(
        gameId,
        question._id,
        payload.nextQuestion
      );
      await lock.assertLockActive();
      await question.save();
    } finally {
      await releaseGameLock(gameId, lock).catch(() => {});
    }
  } else {
    await question.save();
  }

  await ActivityLog.appendLog({
    game: gameId,
    player: adminId,
    eventType: 'QUESTION_UPDATED',
    details: {
      adminId: String(adminId),
      questionObjectId: String(question._id),
      questionId: question.questionId,
    },
  });

  return getQuestionById(gameId, question._id);
};

const updateQuestionStatus = async (gameId, questionId, status, adminId) => {
  await assertGameEditableForQuestions(gameId);
  assertValidObjectId(questionId, 'question ID');

  const normalized = typeof status === 'string' ? status.trim().toUpperCase() : '';
  if (!['ACTIVE', 'INACTIVE'].includes(normalized)) {
    throw createHttpError(400, 'Status must be ACTIVE or INACTIVE');
  }

  const lock = await acquireGameLock(gameId, 'QUESTION_STATUS');
  let question;
  try {
    question = await Question.findOne({ _id: questionId, game: gameId });
    if (!question) {
      throw createHttpError(404, 'Question not found in this game');
    }

    if (normalized === 'INACTIVE') {
      const referencingQuestions = await Question.find({
        game: gameId,
        status: 'ACTIVE',
        nextQuestion: question._id,
      })
        .select('questionId title')
        .lean();

      if (referencingQuestions.length > 0) {
        const refLabels = referencingQuestions
          .map((q) => q.questionId || q.title || String(q._id))
          .join(', ');
        throw createHttpError(
          409,
          `Cannot deactivate ${question.questionId || question._id}: referenced as nextQuestion by active question(s): ${refLabels}`
        );
      }
    }

    await lock.assertLockActive();
    question.status = normalized;
    await question.save();
  } finally {
    await releaseGameLock(gameId, lock).catch(() => {});
  }

  await ActivityLog.appendLog({
    game: gameId,
    player: adminId,
    eventType: normalized === 'ACTIVE' ? 'QUESTION_ACTIVATED' : 'QUESTION_DEACTIVATED',
    details: {
      adminId: String(adminId),
      questionObjectId: String(question._id),
      questionId: question.questionId,
      status: normalized,
    },
  });

  return getQuestionById(gameId, question._id);
};

const listReferenceOptions = async (gameId) => {
  assertValidObjectId(gameId, 'game ID');
  const [markers, locations, gameQuestions] = await Promise.all([
    Marker.find({ status: 'ACTIVE' }).sort({ name: 1 }).lean(),
    Location.find({ status: 'ACTIVE' }).sort({ name: 1 }).lean(),
    Question.find({ game: gameId }).select('_id questionId title status marker').lean(),
  ]);

  const usedMarkerIds = new Set(gameQuestions.map((q) => String(q.marker)));

  return {
    markers: markers.map((m) => ({
      id: String(m._id),
      name: m.name,
      identifier: m.identifier,
      inUseInGame: usedMarkerIds.has(String(m._id)),
    })),
    locations: locations.map((l) => ({
      id: String(l._id),
      name: l.name,
      latitude: l.latitude,
      longitude: l.longitude,
      allowedRadiusMeters: l.allowedRadiusMeters,
    })),
    questions: gameQuestions.map((q) => ({
      id: String(q._id),
      questionId: q.questionId || null,
      title: q.title || '',
      status: q.status,
    })),
  };
};

module.exports = {
  createQuestion,
  listQuestions,
  getQuestionById,
  updateQuestion,
  updateQuestionStatus,
  listReferenceOptions,
};
