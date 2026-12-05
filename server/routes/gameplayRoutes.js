const express = require('express');
const gameplayController = require('../controllers/gameplayController');
const { protect } = require('../middleware/authMiddleware');
const { verifyCsrf } = require('../middleware/csrfMiddleware');
const { createRateLimiter } = require('../middleware/rateLimitMiddleware');

const router = express.Router();

const answerLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 30,
  keyByUser: true,
  message: 'Too many answer submissions. Please slow down.',
});

const refreshLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 60,
  keyByUser: true,
  message: 'Too many state refresh requests. Please wait a moment.',
});

router.use(protect, verifyCsrf);

router.get('/dashboard', gameplayController.getDashboard);
router.get('/:gameId/state', gameplayController.getState);
router.get('/:gameId/current-question', gameplayController.getCurrentQuestion);
router.post('/:gameId/submit-answer', answerLimiter, gameplayController.submitAnswer);
router.post('/:gameId/refresh-state', refreshLimiter, gameplayController.refreshState);

module.exports = router;
