const express = require('express');
const gameController = require('../controllers/gameController');
const questionRoutes = require('./questionRoutes');
const allocationRoutes = require('./allocationRoutes');
const adminTeamRoutes = require('./adminTeamRoutes');
const adminMonitoringRoutes = require('./adminMonitoringRoutes');
const { protect, authorizeRoles } = require('../middleware/authMiddleware');
const { verifyCsrf } = require('../middleware/csrfMiddleware');
const { createRateLimiter } = require('../middleware/rateLimitMiddleware');

const router = express.Router();

const adminMutationLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 120,
  keyByUser: true,
  message: 'Too many administrative write requests. Please slow down.',
});

router.use(protect, authorizeRoles('ADMIN'), verifyCsrf, (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return next();
  }
  return adminMutationLimiter(req, res, next);
});

router.use('/:gameId/questions', questionRoutes);
router.use('/:gameId/allocations', allocationRoutes);
router.use('/:gameId/teams', adminTeamRoutes);
router.use('/:gameId/monitoring', adminMonitoringRoutes);

router.get('/stats', gameController.getDashboardStats);
router.post('/', gameController.createGame);
router.get('/', gameController.listGames);
router.get('/:gameId', gameController.getGameById);
router.put('/:gameId', gameController.updateGame);
router.get('/:gameId/activity', gameController.getGameActivity);

router.post('/:gameId/open-registration', gameController.openRegistration);
router.post('/:gameId/ready', gameController.markReady);
router.post('/:gameId/start', gameController.startGame);
router.post('/:gameId/pause', gameController.pauseGame);
router.post('/:gameId/resume', gameController.resumeGame);
router.post('/:gameId/complete', gameController.completeGame);
router.post('/:gameId/cancel', gameController.cancelGame);

module.exports = router;
