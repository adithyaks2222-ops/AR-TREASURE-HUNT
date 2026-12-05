const express = require('express');
const adminMonitoringController = require('../controllers/adminMonitoringController');

const router = express.Router({ mergeParams: true });

router.get('/stats', adminMonitoringController.getStats);
router.get('/teams', adminMonitoringController.getTeams);
router.get('/leaderboard', adminMonitoringController.getLeaderboard);
router.get('/logs', adminMonitoringController.getActivityLogs);
router.get('/reports/teams.csv', adminMonitoringController.exportTeamPerformance);
router.get('/reports/captures.csv', adminMonitoringController.exportCaptures);
router.get('/reports/summary.csv', adminMonitoringController.exportGameSummary);

module.exports = router;
