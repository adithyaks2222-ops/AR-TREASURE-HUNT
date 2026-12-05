const gameplayService = require('../services/gameplayService');

const getDashboard = async (req, res, next) => {
  try {
    const dashboard = await gameplayService.getPlayerDashboard(req.user.id);
    return res.status(200).json({ success: true, ...dashboard });
  } catch (error) {
    return next(error);
  }
};

const getState = async (req, res, next) => {
  try {
    const state = await gameplayService.getGameplayState(req.params.gameId, req.user.id);
    return res.status(200).json({ success: true, state });
  } catch (error) {
    return next(error);
  }
};

const getCurrentQuestion = async (req, res, next) => {
  try {
    const data = await gameplayService.getCurrentQuestion(req.params.gameId, req.user.id);
    return res.status(200).json({ success: true, ...data });
  } catch (error) {
    return next(error);
  }
};

const submitAnswer = async (req, res, next) => {
  try {
    const result = await gameplayService.submitAnswer(
      req.params.gameId,
      {
        questionId: req.body?.questionId,
        answer: req.body?.answer,
      },
      req.user.id
    );
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    return next(error);
  }
};

const refreshState = async (req, res, next) => {
  try {
    const state = await gameplayService.getGameplayState(req.params.gameId, req.user.id);
    return res.status(200).json({ success: true, state });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  getDashboard,
  getState,
  getCurrentQuestion,
  submitAnswer,
  refreshState,
};
