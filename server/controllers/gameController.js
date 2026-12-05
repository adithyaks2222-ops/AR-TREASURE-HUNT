const gameService = require('../services/gameService');

const createGame = async (req, res, next) => {
  try {
    const game = await gameService.createGame(req.body || {}, req.user.id);
    return res.status(201).json({ success: true, game });
  } catch (error) {
    return next(error);
  }
};

const listGames = async (req, res, next) => {
  try {
    const { search, status, page, limit } = req.query;
    const result = await gameService.listGames({ search, status, page, limit });
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    return next(error);
  }
};

const getGameById = async (req, res, next) => {
  try {
    const game = await gameService.getGameById(req.params.gameId);
    return res.status(200).json({ success: true, game });
  } catch (error) {
    return next(error);
  }
};

const updateGame = async (req, res, next) => {
  try {
    const game = await gameService.updateGame(
      req.params.gameId,
      req.body || {},
      req.user.id
    );
    return res.status(200).json({ success: true, game });
  } catch (error) {
    return next(error);
  }
};

const openRegistration = async (req, res, next) => {
  try {
    const game = await gameService.transitionGameStatus(
      req.params.gameId,
      'REGISTRATION',
      'GAME_UPDATED',
      req.user.id
    );
    return res.status(200).json({ success: true, game });
  } catch (error) {
    return next(error);
  }
};

const markReady = async (req, res, next) => {
  try {
    const game = await gameService.transitionGameStatus(
      req.params.gameId,
      'READY',
      'GAME_UPDATED',
      req.user.id
    );
    return res.status(200).json({ success: true, game });
  } catch (error) {
    return next(error);
  }
};

const startGame = async (req, res, next) => {
  try {
    const game = await gameService.transitionGameStatus(
      req.params.gameId,
      'ACTIVE',
      'GAME_STARTED',
      req.user.id
    );
    return res.status(200).json({ success: true, game });
  } catch (error) {
    return next(error);
  }
};

const pauseGame = async (req, res, next) => {
  try {
    const game = await gameService.transitionGameStatus(
      req.params.gameId,
      'PAUSED',
      'GAME_PAUSED',
      req.user.id
    );
    return res.status(200).json({ success: true, game });
  } catch (error) {
    return next(error);
  }
};

const resumeGame = async (req, res, next) => {
  try {
    const game = await gameService.transitionGameStatus(
      req.params.gameId,
      'ACTIVE',
      'GAME_RESUMED',
      req.user.id
    );
    return res.status(200).json({ success: true, game });
  } catch (error) {
    return next(error);
  }
};

const completeGame = async (req, res, next) => {
  try {
    const game = await gameService.transitionGameStatus(
      req.params.gameId,
      'COMPLETED',
      'GAME_COMPLETED',
      req.user.id
    );
    return res.status(200).json({ success: true, game });
  } catch (error) {
    return next(error);
  }
};

const cancelGame = async (req, res, next) => {
  try {
    const game = await gameService.transitionGameStatus(
      req.params.gameId,
      'CANCELLED',
      'GAME_CANCELLED',
      req.user.id
    );
    return res.status(200).json({ success: true, game });
  } catch (error) {
    return next(error);
  }
};

const getDashboardStats = async (req, res, next) => {
  try {
    const stats = await gameService.getDashboardStats();
    return res.status(200).json({ success: true, stats });
  } catch (error) {
    return next(error);
  }
};

const getGameActivity = async (req, res, next) => {
  try {
    const logs = await gameService.getGameActivity(req.params.gameId, {
      limit: req.query.limit,
    });
    return res.status(200).json({ success: true, logs });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  createGame,
  listGames,
  getGameById,
  updateGame,
  openRegistration,
  markReady,
  startGame,
  pauseGame,
  resumeGame,
  completeGame,
  cancelGame,
  getDashboardStats,
  getGameActivity,
};
