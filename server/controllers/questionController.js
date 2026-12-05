const questionService = require('../services/questionService');

const createQuestion = async (req, res, next) => {
  try {
    const question = await questionService.createQuestion(
      req.params.gameId,
      req.body || {},
      req.user.id
    );
    return res.status(201).json({ success: true, question });
  } catch (error) {
    return next(error);
  }
};

const listQuestions = async (req, res, next) => {
  try {
    const { search, difficulty, status, page, limit } = req.query;
    const result = await questionService.listQuestions(req.params.gameId, {
      search,
      difficulty,
      status,
      page,
      limit,
    });
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    return next(error);
  }
};

const getQuestionById = async (req, res, next) => {
  try {
    const question = await questionService.getQuestionById(
      req.params.gameId,
      req.params.questionId
    );
    return res.status(200).json({ success: true, question });
  } catch (error) {
    return next(error);
  }
};

const updateQuestion = async (req, res, next) => {
  try {
    const question = await questionService.updateQuestion(
      req.params.gameId,
      req.params.questionId,
      req.body || {},
      req.user.id
    );
    return res.status(200).json({ success: true, question });
  } catch (error) {
    return next(error);
  }
};

const updateQuestionStatus = async (req, res, next) => {
  try {
    const question = await questionService.updateQuestionStatus(
      req.params.gameId,
      req.params.questionId,
      req.body?.status,
      req.user.id
    );
    return res.status(200).json({ success: true, question });
  } catch (error) {
    return next(error);
  }
};

const listReferenceOptions = async (req, res, next) => {
  try {
    const references = await questionService.listReferenceOptions(req.params.gameId);
    return res.status(200).json({ success: true, ...references });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  createQuestion,
  listQuestions,
  getQuestionById,
  updateQuestion,
  updateQuestionStatus,
  listReferenceOptions,
};
