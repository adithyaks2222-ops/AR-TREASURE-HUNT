import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Activity,
  Award,
  Download,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react';
import api from '../../services/api';
import { connectSocket, getSocket } from '../../services/socket';
import AdminLayout from '../../components/admin/AdminLayout';

const EVENT_TYPE_OPTIONS = [
  '',
  'GAME_CREATED',
  'GAME_STARTED',
  'GAME_PAUSED',
  'GAME_RESUMED',
  'GAME_COMPLETED',
  'TEAM_CREATED',
  'PLAYER_JOINED',
  'PLAYER_LEFT',
  'TEAM_LEADER_TRANSFERRED',
  'ANIMAL_ASSIGNED',
  'TEAM_REGISTERED',
  'LOCATION_VALIDATED',
  'MARKER_RECOGNIZED',
  'ANIMAL_ENCOUNTERED',
  'ANIMAL_CAPTURED',
  'CLUE_COMPLETED',
  'FINAL_TREASURE_COMPLETED',
];

const AdminMonitoringPage = () => {
  const { gameId: routeGameId } = useParams();
  const navigate = useNavigate();

  const [games, setGames] = useState([]);
  const [selectedGameId, setSelectedGameId] = useState(routeGameId || '');
  const [gameInfo, setGameInfo] = useState(null);
  const [stats, setStats] = useState(null);
  const [teams, setTeams] = useState([]);
  const [teamsPagination, setTeamsPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [leaderboard, setLeaderboard] = useState([]);
  const [logs, setLogs] = useState([]);
  const [logsPagination, setLogsPagination] = useState({ page: 1, totalPages: 1, total: 0 });

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [sortBy, setSortBy] = useState('progress');
  const [sortOrder, setSortOrder] = useState('desc');
  const [teamPage, setTeamPage] = useState(1);

  const [logTeamFilter, setLogTeamFilter] = useState('');
  const [logEventFilter, setLogEventFilter] = useState('');
  const [logStartDate, setLogStartDate] = useState('');
  const [logEndDate, setLogEndDate] = useState('');
  const [logPage, setLogPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [downloading, setDownloading] = useState('');
  const [socketStatus, setSocketStatus] = useState(() =>
    getSocket()?.connected ? 'connected' : 'connecting'
  );
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const loadGames = async () => {
      try {
        const { data } = await api.get('/games', { params: { limit: 50 } });
        if (!active) return;
        const list = data.games || [];
        setGames(list);
        if (!routeGameId && list.length > 0) {
          setSelectedGameId(list[0].id);
        } else if (routeGameId) {
          setSelectedGameId(routeGameId);
        } else {
          setLoading(false);
        }
      } catch (err) {
        if (active) {
          setError(err.response?.data?.message || 'Failed to load games.');
          setLoading(false);
        }
      }
    };
    loadGames();
    return () => {
      active = false;
    };
  }, [routeGameId]);

  const fetchMonitoringData = useCallback(
    async (isManualRefresh = false) => {
      if (!selectedGameId) return;
      if (isManualRefresh) setRefreshing(true);
      try {
        const [statsRes, teamsRes, lbRes, logsRes] = await Promise.all([
          api.get(`/games/${selectedGameId}/monitoring/stats`),
          api.get(`/games/${selectedGameId}/monitoring/teams`, {
            params: {
              search: search.trim() || undefined,
              status: statusFilter || undefined,
              sortBy,
              sortOrder,
              page: teamPage,
              limit: 8,
            },
          }),
          api.get(`/games/${selectedGameId}/monitoring/leaderboard`),
          api.get(`/games/${selectedGameId}/monitoring/logs`, {
            params: {
              teamId: logTeamFilter || undefined,
              eventType: logEventFilter || undefined,
              startDate: logStartDate || undefined,
              endDate: logEndDate || undefined,
              page: logPage,
              limit: 10,
            },
          }),
        ]);
        setGameInfo(statsRes.data.game);
        setStats(statsRes.data.stats);
        setTeams(teamsRes.data.teams || []);
        setTeamsPagination(teamsRes.data.pagination || { page: 1, totalPages: 1, total: 0 });
        setLeaderboard(lbRes.data.leaderboard || []);
        setLogs(logsRes.data.logs || []);
        setLogsPagination(logsRes.data.pagination || { page: 1, totalPages: 1, total: 0 });
        setError('');
      } catch (err) {
        setError(err.response?.data?.message || 'Failed to load monitoring data.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [
      selectedGameId,
      search,
      statusFilter,
      sortBy,
      sortOrder,
      teamPage,
      logTeamFilter,
      logEventFilter,
      logStartDate,
      logEndDate,
      logPage,
    ]
  );

  useEffect(() => {
    if (!selectedGameId) return undefined;
    let active = true;
    const init = async () => {
      if (active) await fetchMonitoringData(false);
    };
    init();
    return () => {
      active = false;
    };
  }, [selectedGameId, fetchMonitoringData]);

  useEffect(() => {
    if (!selectedGameId) return undefined;

    const socket = connectSocket();

    const joinRooms = () => {
      socket.emit('join_game', selectedGameId);
      socket.emit('join_admin_room', selectedGameId);
    };

    const handleConnect = () => {
      setSocketStatus('connected');
      joinRooms();
      fetchMonitoringData(false);
    };

    const handleDisconnect = () => setSocketStatus('reconnecting');
    const handleConnectError = () => setSocketStatus('error');

    const handleMonitoringUpdate = (payload) => {
      if (payload?.gameId && String(payload.gameId) !== String(selectedGameId)) return;
      fetchMonitoringData(false);
    };

    if (socket.connected) {
      joinRooms();
    }

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('connect_error', handleConnectError);
    socket.on('ADMIN_TEAM_PROGRESS_UPDATED', handleMonitoringUpdate);
    socket.on('ADMIN_ANIMAL_CAPTURED', handleMonitoringUpdate);
    socket.on('TEAM_COMPLETED', handleMonitoringUpdate);
    socket.on('TEAM_MEMBER_CHANGED', handleMonitoringUpdate);
    socket.on('GAME_STATUS_CHANGED', handleMonitoringUpdate);

    return () => {
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('connect_error', handleConnectError);
      socket.off('ADMIN_TEAM_PROGRESS_UPDATED', handleMonitoringUpdate);
      socket.off('ADMIN_ANIMAL_CAPTURED', handleMonitoringUpdate);
      socket.off('TEAM_COMPLETED', handleMonitoringUpdate);
      socket.off('TEAM_MEMBER_CHANGED', handleMonitoringUpdate);
      socket.off('GAME_STATUS_CHANGED', handleMonitoringUpdate);
    };
  }, [selectedGameId, fetchMonitoringData]);

  const handleDownloadCsv = async (reportType, defaultFilename) => {
    if (!selectedGameId || downloading) return;
    setDownloading(reportType);
    setError('');
    try {
      const response = await api.get(
        `/games/${selectedGameId}/monitoring/reports/${reportType}.csv`,
        { responseType: 'blob' }
      );
      const blob = new Blob([response.data], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `${gameInfo?.roomCode || 'game'}-${defaultFilename}`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to download CSV report.');
    } finally {
      setDownloading('');
    }
  };

  return (
    <AdminLayout
      title="Live Monitoring & Reports"
      subtitle="Real-time game telemetry, authoritative leaderboard, activity logs, and CSV exports"
      actions={
        <div className="flex items-center gap-2">
          <span
            className={`rounded border px-2 py-1 text-xs font-medium ${
              socketStatus === 'connected'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : socketStatus === 'error'
                  ? 'border-rose-200 bg-rose-50 text-rose-800'
                  : 'border-amber-200 bg-amber-50 text-amber-800'
            }`}
          >
            {socketStatus === 'connected'
              ? 'Live Sync'
              : socketStatus === 'error'
                ? 'Sync Offline'
                : 'Syncing...'}
          </span>
          <button
            type="button"
            disabled={!selectedGameId || refreshing}
            onClick={() => fetchMonitoringData(true)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 md:min-h-9 md:py-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      }
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 rounded-lg border border-slate-200 bg-white p-4">
          <div className="w-full max-w-sm">
            <label htmlFor="monitor-game" className="block text-xs font-medium text-slate-600">
              Selected Game
            </label>
            <select
              id="monitor-game"
              value={selectedGameId}
              onChange={(e) => {
                setLoading(true);
                setTeamPage(1);
                setLogPage(1);
                setSelectedGameId(e.target.value);
                if (routeGameId) navigate(`/admin/games/${e.target.value}/monitoring`);
              }}
              className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            >
              {games.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} ({g.roomCode}) — {g.status}
                </option>
              ))}
            </select>
          </div>

          {selectedGameId && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={Boolean(downloading)}
                onClick={() => handleDownloadCsv('teams', 'team-performance.csv')}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 md:min-h-9 md:py-1.5"
              >
                <Download className="h-3.5 w-3.5" />
                Team Performance CSV
              </button>
              <button
                type="button"
                disabled={Boolean(downloading)}
                onClick={() => handleDownloadCsv('captures', 'captures.csv')}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 md:min-h-9 md:py-1.5"
              >
                <Download className="h-3.5 w-3.5" />
                Captures CSV
              </button>
              <button
                type="button"
                disabled={Boolean(downloading)}
                onClick={() => handleDownloadCsv('summary', 'summary.csv')}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-md bg-teal-700 px-3 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 md:min-h-9 md:py-1.5"
              >
                <Download className="h-3.5 w-3.5" />
                Game Summary CSV
              </button>
            </div>
          )}
        </div>

        {error && (
          <div className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            {error}
          </div>
        )}

        {loading ? (
          <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            Loading live monitoring data...
          </div>
        ) : !selectedGameId || !stats ? (
          <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            Create or select a game to monitor live progress and reports.
          </div>
        ) : (
          <>
            {/* Statistics Overview */}
            <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { label: 'Registered Teams', value: stats.totalRegisteredTeams },
                { label: 'Registered Players', value: stats.totalRegisteredPlayers },
                { label: 'Teams Playing', value: stats.teamsPlaying },
                { label: 'Teams Completed', value: stats.teamsCompleted },
                { label: 'Teams Not Started', value: stats.teamsNotStarted },
                { label: 'Successful Captures', value: stats.totalSuccessfulCaptures },
                { label: 'Completed Questions', value: stats.totalCompletedQuestions },
                { label: 'Overall Completion', value: `${stats.overallCompletionPercentage}%` },
              ].map((card) => (
                <div
                  key={card.label}
                  className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs"
                >
                  <div className="text-xs font-medium text-slate-500">{card.label}</div>
                  <div className="mt-1 text-2xl font-semibold text-slate-900">{card.value}</div>
                </div>
              ))}
            </section>

            {/* Live Team Monitoring Table */}
            <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-teal-700" />
                  <h2 className="text-base font-semibold text-slate-900">Team Monitoring</h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      aria-label="Search teams"
                      value={search}
                      onChange={(e) => {
                        setTeamPage(1);
                        setSearch(e.target.value);
                      }}
                      placeholder="Search team..."
                      className="min-h-11 rounded-md border border-slate-300 py-2 pl-8 pr-3 text-xs focus:border-teal-600 focus:outline-none md:min-h-9 md:py-1.5"
                    />
                  </div>
                  <select
                    aria-label="Filter teams by status"
                    value={statusFilter}
                    onChange={(e) => {
                      setTeamPage(1);
                      setStatusFilter(e.target.value);
                    }}
                    className="min-h-11 rounded-md border border-slate-300 px-2.5 py-2 text-xs focus:border-teal-600 focus:outline-none md:min-h-9 md:py-1.5"
                  >
                    <option value="">All Statuses</option>
                    <option value="WAITING">WAITING</option>
                    <option value="ACTIVE">ACTIVE</option>
                    <option value="COMPLETED">COMPLETED</option>
                    <option value="DISQUALIFIED">DISQUALIFIED</option>
                  </select>
                  <select
                    aria-label="Sort teams by"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value)}
                    className="min-h-11 rounded-md border border-slate-300 px-2.5 py-2 text-xs focus:border-teal-600 focus:outline-none md:min-h-9 md:py-1.5"
                  >
                    <option value="progress">Sort: Progress</option>
                    <option value="completionTime">Sort: Completion Time</option>
                    <option value="name">Sort: Team Name</option>
                  </select>
                  <select
                    aria-label="Sort order"
                    value={sortOrder}
                    onChange={(e) => setSortOrder(e.target.value)}
                    className="min-h-11 rounded-md border border-slate-300 px-2.5 py-2 text-xs focus:border-teal-600 focus:outline-none md:min-h-9 md:py-1.5"
                  >
                    <option value="desc">Desc</option>
                    <option value="asc">Asc</option>
                  </select>
                </div>
              </div>

              {teams.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">
                  No teams match the current filter.
                </p>
              ) : (
                <>
                  <div className="mt-4 space-y-3 md:hidden">
                    {teams.map((t) => (
                      <div
                        key={t.id}
                        className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">{t.name}</span>
                          <span className="rounded bg-white px-2 py-0.5 font-medium text-slate-700 border border-slate-200">
                            {t.status}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-slate-600">
                          <div>
                            <span className="font-medium text-slate-700">Leader:</span>{' '}
                            {t.leader?.name || '—'}
                          </div>
                          <div>
                            <span className="font-medium text-slate-700">Animal:</span>{' '}
                            {t.assignedAnimal?.name || 'Unassigned'}
                          </div>
                          <div className="col-span-2">
                            <span className="font-medium text-slate-700">Progress:</span>{' '}
                            {t.completedQuestions} / {t.totalQuestions} ({t.progressPercentage}%)
                          </div>
                          <div className="col-span-2">
                            <span className="font-medium text-slate-700">Members:</span>{' '}
                            {t.members.map((m) => m.name).join(', ') || '—'}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-4 hidden md:block overflow-x-auto">
                    <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Team</th>
                        <th className="px-3 py-2 font-semibold">Leader</th>
                        <th className="px-3 py-2 font-semibold">Members</th>
                        <th className="px-3 py-2 font-semibold">Animal</th>
                        <th className="px-3 py-2 font-semibold">Progress</th>
                        <th className="px-3 py-2 font-semibold">Status</th>
                        <th className="px-3 py-2 font-semibold">Last Activity</th>
                        <th className="px-3 py-2 font-semibold">Completion Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {teams.map((t) => (
                        <tr key={t.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2.5 font-medium text-slate-900">{t.name}</td>
                          <td className="px-3 py-2.5 text-slate-700">{t.leader?.name || '—'}</td>
                          <td className="px-3 py-2.5 text-slate-700">
                            {t.members.map((m) => m.name).join(', ') || '—'}
                          </td>
                          <td className="px-3 py-2.5 text-slate-700">
                            {t.assignedAnimal?.name || 'Unassigned'}
                          </td>
                          <td className="px-3 py-2.5 font-medium text-slate-900">
                            {t.completedQuestions} / {t.totalQuestions} ({t.progressPercentage}%)
                          </td>
                          <td className="px-3 py-2.5">{t.status}</td>
                          <td className="px-3 py-2.5 text-slate-500">
                            {t.lastActivityAt
                              ? new Date(t.lastActivityAt).toLocaleString()
                              : '—'}
                          </td>
                          <td className="px-3 py-2.5 text-slate-500">
                            {t.completedAt ? new Date(t.completedAt).toLocaleString() : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                </>
              )}

              <div className="mt-4 flex items-center justify-between text-xs text-slate-600">
                <span>
                  Page {teamsPagination.page} of {teamsPagination.totalPages} ({teamsPagination.total}{' '}
                  teams)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={teamPage <= 1}
                    onClick={() => setTeamPage((p) => Math.max(p - 1, 1))}
                    className="inline-flex min-h-11 items-center rounded border border-slate-300 px-3 py-2 disabled:opacity-40 lg:min-h-8 lg:px-2.5 lg:py-1"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={teamPage >= teamsPagination.totalPages}
                    onClick={() => setTeamPage((p) => p + 1)}
                    className="inline-flex min-h-11 items-center rounded border border-slate-300 px-3 py-2 disabled:opacity-40 lg:min-h-8 lg:px-2.5 lg:py-1"
                  >
                    Next
                  </button>
                </div>
              </div>
            </section>

            {/* Authoritative Leaderboard */}
            <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <Award className="h-4 w-4 text-teal-700" />
                <h2 className="text-base font-semibold text-slate-900">Leaderboard</h2>
              </div>

              {leaderboard.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">
                  No registered teams on the leaderboard yet.
                </p>
              ) : (
                <>
                  <div className="mt-4 space-y-3 md:hidden">
                    {leaderboard.map((row) => (
                      <div
                        key={row.teamId}
                        className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-teal-800">
                            #{row.rank} {row.teamName}
                          </span>
                          <span className="rounded bg-white px-2 py-0.5 font-medium text-slate-700 border border-slate-200">
                            {row.status}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-slate-600">
                          <div>
                            <span className="font-medium text-slate-700">Animal:</span>{' '}
                            {row.assignedAnimal?.name || '—'}
                          </div>
                          <div>
                            <span className="font-medium text-slate-700">Captures:</span>{' '}
                            {row.totalCaptures}
                          </div>
                          <div>
                            <span className="font-medium text-slate-700">Clues:</span>{' '}
                            {row.completedQuestions} / {row.totalQuestions}
                          </div>
                          <div>
                            <span className="font-medium text-slate-700">Progress:</span>{' '}
                            {row.progressPercentage}%
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-4 hidden md:block overflow-x-auto">
                    <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Rank</th>
                        <th className="px-3 py-2 font-semibold">Team</th>
                        <th className="px-3 py-2 font-semibold">Animal</th>
                        <th className="px-3 py-2 font-semibold">Clues</th>
                        <th className="px-3 py-2 font-semibold">Progress</th>
                        <th className="px-3 py-2 font-semibold">Status</th>
                        <th className="px-3 py-2 font-semibold">Captures</th>
                        <th className="px-3 py-2 font-semibold">Completion Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {leaderboard.map((row) => (
                        <tr key={row.teamId} className="hover:bg-slate-50">
                          <td className="px-3 py-2.5 font-semibold text-teal-800">#{row.rank}</td>
                          <td className="px-3 py-2.5 font-medium text-slate-900">{row.teamName}</td>
                          <td className="px-3 py-2.5 text-slate-700">
                            {row.assignedAnimal?.name || '—'}
                          </td>
                          <td className="px-3 py-2.5">
                            {row.completedQuestions} / {row.totalQuestions}
                          </td>
                          <td className="px-3 py-2.5">{row.progressPercentage}%</td>
                          <td className="px-3 py-2.5">{row.status}</td>
                          <td className="px-3 py-2.5">{row.totalCaptures}</td>
                          <td className="px-3 py-2.5 text-slate-500">
                            {row.completedAt ? new Date(row.completedAt).toLocaleString() : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                </>
              )}
            </section>

            {/* Activity Logs */}
            <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div className="flex items-center gap-2">
                  <Activity className="h-4 w-4 text-teal-700" />
                  <h2 className="text-base font-semibold text-slate-900">Activity Logs</h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Filter activity logs by team"
                    value={logTeamFilter}
                    onChange={(e) => {
                      setLogPage(1);
                      setLogTeamFilter(e.target.value);
                    }}
                    className="min-h-11 rounded-md border border-slate-300 px-2.5 py-2 text-xs focus:border-teal-600 focus:outline-none md:min-h-9 md:py-1.5"
                  >
                    <option value="">All Teams</option>
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Filter activity logs by event type"
                    value={logEventFilter}
                    onChange={(e) => {
                      setLogPage(1);
                      setLogEventFilter(e.target.value);
                    }}
                    className="min-h-11 rounded-md border border-slate-300 px-2.5 py-2 text-xs focus:border-teal-600 focus:outline-none md:min-h-9 md:py-1.5"
                  >
                    {EVENT_TYPE_OPTIONS.map((ev) => (
                      <option key={ev || 'ALL'} value={ev}>
                        {ev || 'All Activity Types'}
                      </option>
                    ))}
                  </select>
                  <input
                    type="date"
                    aria-label="Activity log start date"
                    value={logStartDate}
                    onChange={(e) => {
                      setLogPage(1);
                      setLogStartDate(e.target.value);
                    }}
                    className="min-h-11 rounded-md border border-slate-300 px-2 py-2 text-xs md:min-h-9 md:py-1"
                  />
                  <input
                    type="date"
                    aria-label="Activity log end date"
                    value={logEndDate}
                    onChange={(e) => {
                      setLogPage(1);
                      setLogEndDate(e.target.value);
                    }}
                    className="min-h-11 rounded-md border border-slate-300 px-2 py-2 text-xs md:min-h-9 md:py-1"
                  />
                </div>
              </div>

              {logs.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">
                  No activity logs match the selected filters.
                </p>
              ) : (
                <div className="mt-4 space-y-2">
                  {logs.map((log) => (
                    <div
                      key={log.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-semibold text-teal-800">
                            #{log.sequenceNumber}
                          </span>
                          <span className="rounded bg-white px-2 py-0.5 font-medium text-slate-800 border border-slate-200">
                            {log.eventType}
                          </span>
                          {log.team && (
                            <span className="font-medium text-slate-700">{log.team.name}</span>
                          )}
                          {log.player && (
                            <span className="text-slate-500">by {log.player.name}</span>
                          )}
                        </div>
                        {Object.keys(log.details || {}).length > 0 && (
                          <div className="break-all font-mono text-[11px] text-slate-500">
                            {JSON.stringify(log.details)}
                          </div>
                        )}
                      </div>
                      <div className="text-slate-500">
                        {new Date(log.timestamp).toLocaleString()}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="mt-4 flex items-center justify-between text-xs text-slate-600">
                <span>
                  Page {logsPagination.page} of {logsPagination.totalPages} ({logsPagination.total}{' '}
                  entries)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={logPage <= 1}
                    onClick={() => setLogPage((p) => Math.max(p - 1, 1))}
                    className="inline-flex min-h-11 items-center rounded border border-slate-300 px-3 py-2 disabled:opacity-40 lg:min-h-8 lg:px-2.5 lg:py-1"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={logPage >= logsPagination.totalPages}
                    onClick={() => setLogPage((p) => p + 1)}
                    className="inline-flex min-h-11 items-center rounded border border-slate-300 px-3 py-2 disabled:opacity-40 lg:min-h-8 lg:px-2.5 lg:py-1"
                  >
                    Next
                  </button>
                </div>
              </div>
            </section>
          </>
        )}
      </div>
    </AdminLayout>
  );
};

export default AdminMonitoringPage;
