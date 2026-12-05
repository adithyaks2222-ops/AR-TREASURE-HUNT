const express = require('express');
const teamController = require('../controllers/teamController');

const router = express.Router({ mergeParams: true });

router.get('/', teamController.listGameTeams);
router.post('/:teamId/members', teamController.adminAssignPlayer);
router.delete('/:teamId/members/:userId', teamController.adminRemovePlayer);
router.post('/:teamId/animal', teamController.adminAssignAnimal);

module.exports = router;
