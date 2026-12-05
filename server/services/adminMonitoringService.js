const mongoose = require('mongoose');
const Game = require('../models/Game');
const Team = require('../models/Team');
const TeamMember = require('../models/TeamMember');
const Capture = require('../models/Capture');
const ActivityLog = require('../models/ActivityLog');

const SENSITIVE_DETAIL_KEYS = new Set([
  'answerhash',
  'passwordhash',
  'joincodehash',
  'markerauthtoken',
  'markerauthtokenhash',
  'password',
  'secret',
  'token',
]);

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

const ensureGameExists = async (gameId) => {
  assertValidObjectId(gameId, 'game ID');
  const game = await Game.findById(gameId)
    .select('gameId name roomCode status startedAt completedAt configuration')
    .lean();
  if (!game) {
    throw createHttpError(404, 'Game not found');
  }
  return game;
};

const sanitizeDetails = (obj) => {
  if (!obj || typeof obj !== 'object') return {};
  if (Array.isArray(obj)) {
    return obj.map((item) => (typeof item === 'object' ? sanitizeDetails(item) : item));
  }
  const out = {};
  for (const [key, val] of Object.entries(obj)) {
    if (SENSITIVE_DETAIL_KEYS.has(key.toLowerCase())) {
      continue;
    }
    out[key] = val && typeof val === 'object' ? sanitizeDetails(val) : val;
  }
  return out;
};

const sanitizeCsvCell = (value) => {
  if (value === null || value === undefined) return '""';
  let str = String(value);
  if (/^[\s]*[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
};

const toCsv = (headers, rows) => {
  const headerLine = headers.map(sanitizeCsvCell).join(',');
  const dataLines = rows.map((row) => row.map(sanitizeCsvCell).join(','));
  return [headerLine, ...dataLines].join('\r\n');
};

const loadGameTeamRecords = async (game) => {
  const teams = await Team.find({ game: game._id })
    .select('-joinCodeHash -idempotencyKey')
    .populate('leader', 'name email')
    .populate('assignedAnimal', 'code name')
    .populate('assignedRoute', 'routeNumber name questions')
    .lean();

  const teamIds = teams.map((t) => t._id);

  const [members, captureCounts] = await Promise.all([
    teamIds.length > 0
      ? TeamMember.find({ game: game._id, team: { $in: teamIds }, status: 'ACTIVE' })
          .populate('user', 'name email role')
          .sort({ joinedAt: 1 })
          .lean()
      : [],
    teamIds.length > 0
      ? Capture.aggregate([
          { $match: { game: game._id, validationStatus: 'VALIDATED' } },
          { $group: { _id: '$team', count: { $sum: 1 } } },
        ])
      : [],
  ]);

  const membersByTeam = new Map();
  for (const m of members) {
    const key = String(m.team);
    if (!membersByTeam.has(key)) membersByTeam.set(key, []);
    membersByTeam.get(key).push({
      userId: String(m.user?._id || m.user),
      name: m.user?.name || 'Unknown',
      role: m.role,
      joinedAt: m.joinedAt,
    });
  }

  const capturesByTeam = new Map(
    captureCounts.map((c) => [String(c._id), c.count])
  );

  const defaultQuestionsPerTeam = game.configuration?.questionsPerTeam ?? 0;

  return teams.map((t) => {
    const tId = String(t._id);
    const totalQuestions =
      t.assignedRoute?.questions?.length ??
      (t.progress?.totalQuestions > 0 ? t.progress.totalQuestions : defaultQuestionsPerTeam);
    const completedQuestions = (t.completedQuestions || []).length;
    const progressPercentage =
      totalQuestions > 0 ? Math.round((completedQuestions / totalQuestions) * 100) : 0;

    return {
      id: tId,
      teamCode: t.teamCode || null,
      name: t.name,
      registrationStatus: t.registrationStatus,
      status: t.status,
      leader: t.leader
        ? { id: String(t.leader._id || t.leader), name: t.leader.name || 'Unknown' }
        : null,
      members: membersByTeam.get(tId) || [],
      memberCount: (membersByTeam.get(tId) || []).length,
      assignedAnimal: t.assignedAnimal
        ? {
            id: String(t.assignedAnimal._id || t.assignedAnimal),
            code: t.assignedAnimal.code || null,
            name: t.assignedAnimal.name,
          }
        : null,
      assignedRoute: t.assignedRoute
        ? {
            id: String(t.assignedRoute._id || t.assignedRoute),
            routeNumber: t.assignedRoute.routeNumber || null,
            name: t.assignedRoute.name || '',
          }
        : null,
      completedQuestions,
      totalQuestions,
      progressPercentage,
      score: t.progress?.score ?? 0,
      lastActivityAt: t.progress?.lastActivityAt || t.updatedAt || t.createdAt,
      completedAt: t.completedAt || null,
      totalCaptures: capturesByTeam.get(tId) || 0,
      createdAt: t.createdAt,
    };
  });
};

const getGameMonitoringStats = async (gameId) => {
  const game = await ensureGameExists(gameId);

  const [teams, totalRegisteredPlayers, totalSuccessfulCaptures] = await Promise.all([
    Team.find({ game: game._id, registrationStatus: 'REGISTERED' })
      .select('status completedQuestions progress')
      .lean(),
    TeamMember.countDocuments({ game: game._id, status: 'ACTIVE' }),
    Capture.countDocuments({ game: game._id, validationStatus: 'VALIDATED' }),
  ]);

  const totalRegisteredTeams = teams.length;
  let teamsPlaying = 0;
  let teamsCompleted = 0;
  let teamsNotStarted = 0;
  let totalCompletedQuestions = 0;
  let totalAssignedQuestions = 0;

  for (const t of teams) {
    const completed = (t.completedQuestions || []).length;
    const total = t.progress?.totalQuestions ?? game.configuration?.questionsPerTeam ?? 0;
    totalCompletedQuestions += completed;
    totalAssignedQuestions += total;

    if (t.status === 'COMPLETED') {
      teamsCompleted += 1;
    } else if (t.status === 'ACTIVE' || completed > 0) {
      teamsPlaying += 1;
    } else {
      teamsNotStarted += 1;
    }
  }

  const overallCompletionPercentage =
    totalAssignedQuestions > 0
      ? Math.round((totalCompletedQuestions / totalAssignedQuestions) * 100)
      : 0;

  return {
    game: {
      id: String(game._id),
      gameId: game.gameId || null,
      name: game.name,
      roomCode: game.roomCode,
      status: game.status,
      startedAt: game.startedAt || null,
      completedAt: game.completedAt || null,
    },
    stats: {
      totalRegisteredTeams,
      totalRegisteredPlayers,
      teamsPlaying,
      teamsCompleted,
      teamsNotStarted,
      totalSuccessfulCaptures,
      totalCompletedQuestions,
      overallCompletionPercentage,
    },
  };
};

const getTeamMonitoringList = async (
  gameId,
  { search = '', status = '', sortBy = 'progress', sortOrder = 'desc', page = 1, limit = 10 } = {}
) => {
  const game = await ensureGameExists(gameId);
  let records = await loadGameTeamRecords(game);

  const cleanSearch = typeof search === 'string' ? search.trim().toLowerCase() : '';
  if (cleanSearch) {
    records = records.filter(
      (r) =>
        r.name.toLowerCase().includes(cleanSearch) ||
        (r.teamCode && r.teamCode.toLowerCase().includes(cleanSearch))
    );
  }

  const cleanStatus = typeof status === 'string' ? status.trim().toUpperCase() : '';
  if (cleanStatus) {
    records = records.filter((r) => r.status === cleanStatus);
  }

  const dir = String(sortOrder).toLowerCase() === 'asc' ? 1 : -1;
  records.sort((a, b) => {
    if (sortBy === 'completionTime') {
      const aTime = a.completedAt ? new Date(a.completedAt).getTime() : Number.MAX_SAFE_INTEGER;
      const bTime = b.completedAt ? new Date(b.completedAt).getTime() : Number.MAX_SAFE_INTEGER;
      if (aTime !== bTime) return (aTime - bTime) * dir;
    } else if (sortBy === 'name') {
      const cmp = a.name.localeCompare(b.name);
      if (cmp !== 0) return cmp * dir;
    } else {
      if (a.completedQuestions !== b.completedQuestions) {
        return (a.completedQuestions - b.completedQuestions) * dir;
      }
    }
    return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
  });

  const safePage = Math.max(Number.parseInt(page, 10) || 1, 1);
  const safeLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 10, 1), 100);
  const total = records.length;
  const totalPages = Math.max(Math.ceil(total / safeLimit), 1);
  const offset = (safePage - 1) * safeLimit;
  const items = records.slice(offset, offset + safeLimit);

  return {
    teams: items,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages,
    },
  };
};

const getGameLeaderboard = async (gameId) => {
  const game = await ensureGameExists(gameId);
  const records = await loadGameTeamRecords(game);

  const registered = records.filter((r) => r.registrationStatus === 'REGISTERED');

  registered.sort((a, b) => {
    const aDone = a.status === 'COMPLETED';
    const bDone = b.status === 'COMPLETED';
    if (aDone !== bDone) return aDone ? -1 : 1;

    if (aDone && bDone) {
      const aTime = a.completedAt ? new Date(a.completedAt).getTime() : Number.MAX_SAFE_INTEGER;
      const bTime = b.completedAt ? new Date(b.completedAt).getTime() : Number.MAX_SAFE_INTEGER;
      if (aTime !== bTime) return aTime - bTime;
    } else {
      if (a.completedQuestions !== b.completedQuestions) {
        return b.completedQuestions - a.completedQuestions;
      }
      if (a.score !== b.score) {
        return b.score - a.score;
      }
    }

    const cCmp = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    if (cCmp !== 0) return cCmp;
    return a.id.localeCompare(b.id);
  });

  const leaderboard = registered.map((r, idx) => ({
    rank: idx + 1,
    teamId: r.id,
    teamName: r.name,
    assignedAnimal: r.assignedAnimal,
    completedQuestions: r.completedQuestions,
    totalQuestions: r.totalQuestions,
    progressPercentage: r.progressPercentage,
    status: r.status,
    completedAt: r.completedAt,
    totalCaptures: r.totalCaptures,
    score: r.score,
  }));

  return { leaderboard };
};

const getGameActivityLogs = async (
  gameId,
  { teamId = '', eventType = '', startDate = '', endDate = '', page = 1, limit = 20 } = {}
) => {
  const game = await ensureGameExists(gameId);
  const filter = { game: game._id };

  if (typeof teamId === 'string' && teamId.trim()) {
    assertValidObjectId(teamId.trim(), 'team ID');
    const teamBelongs = await Team.exists({ _id: teamId.trim(), game: game._id });
    if (!teamBelongs) {
      throw createHttpError(404, 'Team not found in this game');
    }
    filter.team = teamId.trim();
  }

  if (typeof eventType === 'string' && eventType.trim()) {
    filter.eventType = eventType.trim().toUpperCase();
  }

  if ((typeof startDate === 'string' && startDate.trim()) || (typeof endDate === 'string' && endDate.trim())) {
    filter.timestamp = {};
    if (startDate && startDate.trim()) {
      const s = new Date(startDate.trim());
      if (Number.isNaN(s.getTime())) throw createHttpError(400, 'Invalid startDate');
      filter.timestamp.$gte = s;
    }
    if (endDate && endDate.trim()) {
      const e = new Date(endDate.trim());
      if (Number.isNaN(e.getTime())) throw createHttpError(400, 'Invalid endDate');
      filter.timestamp.$lte = e;
    }
  }

  const safePage = Math.max(Number.parseInt(page, 10) || 1, 1);
  const safeLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 20, 1), 100);
  const skip = (safePage - 1) * safeLimit;

  const [logs, total] = await Promise.all([
    ActivityLog.find(filter)
      .sort({ sequenceNumber: -1 })
      .skip(skip)
      .limit(safeLimit)
      .populate('team', 'name teamCode')
      .populate('player', 'name role')
      .lean(),
    ActivityLog.countDocuments(filter),
  ]);

  return {
    logs: logs.map((l) => ({
      id: String(l._id),
      sequenceNumber: l.sequenceNumber,
      eventType: l.eventType,
      timestamp: l.timestamp,
      team: l.team ? { id: String(l.team._id), name: l.team.name, teamCode: l.team.teamCode } : null,
      player: l.player ? { id: String(l.player._id), name: l.player.name, role: l.player.role } : null,
      details: sanitizeDetails(l.details),
    })),
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(Math.ceil(total / safeLimit), 1),
    },
  };
};

const exportTeamPerformanceCsv = async (gameId) => {
  const game = await ensureGameExists(gameId);
  const records = await loadGameTeamRecords(game);

  const headers = [
    'Team Name',
    'Team Members',
    'Assigned Animal',
    'Questions Completed',
    'Total Questions',
    'Completion Percentage',
    'Team Status',
    'Completion Timestamp',
  ];

  const rows = records.map((r) => [
    r.name,
    r.members.map((m) => m.name).join('; '),
    r.assignedAnimal?.name || 'Unassigned',
    r.completedQuestions,
    r.totalQuestions,
    `${r.progressPercentage}%`,
    r.status,
    r.completedAt ? new Date(r.completedAt).toISOString() : '',
  ]);

  return {
    filename: `${game.roomCode || 'game'}-team-performance.csv`,
    csv: toCsv(headers, rows),
  };
};

const exportCapturesCsv = async (gameId) => {
  const game = await ensureGameExists(gameId);
  const captures = await Capture.find({ game: game._id })
    .sort({ capturedAt: -1 })
    .populate('team', 'name')
    .populate('animal', 'name')
    .populate('question', 'title questionId')
    .lean();

  const headers = [
    'Team Name',
    'Animal',
    'Related Question',
    'Capture Timestamp',
    'Capture Status',
  ];

  const rows = captures.map((c) => [
    c.team?.name || 'Unknown Team',
    c.animal?.name || 'Unknown Animal',
    c.question?.title || c.question?.questionId || 'Clue',
    c.capturedAt ? new Date(c.capturedAt).toISOString() : '',
    c.validationStatus,
  ]);

  return {
    filename: `${game.roomCode || 'game'}-captures.csv`,
    csv: toCsv(headers, rows),
  };
};

const exportGameSummaryCsv = async (gameId) => {
  const { game, stats } = await getGameMonitoringStats(gameId);

  const headers = [
    'Game Name',
    'Room Code',
    'Game Status',
    'Total Registered Teams',
    'Total Registered Players',
    'Completed Teams',
    'Incomplete Teams',
    'Total Successful Captures',
    'Total Completed Questions',
    'Overall Completion Percentage',
  ];

  const incompleteTeams = Math.max(stats.totalRegisteredTeams - stats.teamsCompleted, 0);
  const rows = [
    [
      game.name,
      game.roomCode,
      game.status,
      stats.totalRegisteredTeams,
      stats.totalRegisteredPlayers,
      stats.teamsCompleted,
      incompleteTeams,
      stats.totalSuccessfulCaptures,
      stats.totalCompletedQuestions,
      `${stats.overallCompletionPercentage}%`,
    ],
  ];

  return {
    filename: `${game.roomCode || 'game'}-summary.csv`,
    csv: toCsv(headers, rows),
  };
};

module.exports = {
  getGameMonitoringStats,
  getTeamMonitoringList,
  getGameLeaderboard,
  getGameActivityLogs,
  exportTeamPerformanceCsv,
  exportCapturesCsv,
  exportGameSummaryCsv,
  sanitizeCsvCell,
};
