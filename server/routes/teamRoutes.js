const express = require('express');
const teamController = require('../controllers/teamController');
const { protect } = require('../middleware/authMiddleware');
const { verifyCsrf } = require('../middleware/csrfMiddleware');
const { createRateLimiter } = require('../middleware/rateLimitMiddleware');

const router = express.Router();

const teamMutationLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 60,
  keyByUser: true,
  message: 'Too many team requests. Please wait before trying again.',
});

router.use(protect, verifyCsrf);

router.post('/validate-room', teamMutationLimiter, teamController.validateRoom);
router.get('/games/:gameId/animals', teamController.listAvailableAnimals);
router.get('/my-teams', teamController.getMyTeams);
router.post('/', teamMutationLimiter, teamController.createTeam);
router.post('/join', teamMutationLimiter, teamController.joinTeam);
router.get('/:teamId', teamController.getTeamDetails);
router.post('/:teamId/animal', teamMutationLimiter, teamController.assignAnimal);
router.post('/:teamId/complete', teamMutationLimiter, teamController.completeRegistration);
router.post('/:teamId/leave', teamMutationLimiter, teamController.leaveTeam);

module.exports = router;
