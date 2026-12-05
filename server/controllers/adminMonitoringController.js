const adminMonitoringService = require('../services/adminMonitoringService');

const getStats = async (req, res, next) => {
  try {
    const data = await adminMonitoringService.getGameMonitoringStats(req.params.gameId);
    return res.status(200).json({ success: true, ...data });
  } catch (error) {
    return next(error);
  }
};

const getTeams = async (req, res, next) => {
  try {
    const data = await adminMonitoringService.getTeamMonitoringList(req.params.gameId, {
      search: req.query.search,
      status: req.query.status,
      sortBy: req.query.sortBy,
      sortOrder: req.query.sortOrder,
      page: req.query.page,
      limit: req.query.limit,
    });
    return res.status(200).json({ success: true, ...data });
  } catch (error) {
    return next(error);
  }
};

const getLeaderboard = async (req, res, next) => {
  try {
    const data = await adminMonitoringService.getGameLeaderboard(req.params.gameId);
    return res.status(200).json({ success: true, ...data });
  } catch (error) {
    return next(error);
  }
};

const getActivityLogs = async (req, res, next) => {
  try {
    const data = await adminMonitoringService.getGameActivityLogs(req.params.gameId, {
      teamId: req.query.teamId,
      eventType: req.query.eventType,
      startDate: req.query.startDate,
      endDate: req.query.endDate,
      page: req.query.page,
      limit: req.query.limit,
    });
    return res.status(200).json({ success: true, ...data });
  } catch (error) {
    return next(error);
  }
};

const exportTeamPerformance = async (req, res, next) => {
  try {
    const { filename, csv } = await adminMonitoringService.exportTeamPerformanceCsv(
      req.params.gameId
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.status(200).send(csv);
  } catch (error) {
    return next(error);
  }
};

const exportCaptures = async (req, res, next) => {
  try {
    const { filename, csv } = await adminMonitoringService.exportCapturesCsv(
      req.params.gameId
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.status(200).send(csv);
  } catch (error) {
    return next(error);
  }
};

const exportGameSummary = async (req, res, next) => {
  try {
    const { filename, csv } = await adminMonitoringService.exportGameSummaryCsv(
      req.params.gameId
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.status(200).send(csv);
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  getStats,
  getTeams,
  getLeaderboard,
  getActivityLogs,
  exportTeamPerformance,
  exportCaptures,
  exportGameSummary,
};
