import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  Compass,
  Play,
  RefreshCw,
  Shield,
  Users,
} from 'lucide-react';
import api from '../services/api';

const STATUS_BADGE = {
  DRAFT: 'bg-slate-100 text-slate-700 border-slate-200',
  REGISTRATION: 'bg-sky-50 text-sky-800 border-sky-200',
  READY: 'bg-amber-50 text-amber-800 border-amber-200',
  ACTIVE: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  PAUSED: 'bg-amber-50 text-amber-800 border-amber-200',
  COMPLETED: 'bg-teal-50 text-teal-800 border-teal-200',
  CANCELLED: 'bg-rose-50 text-rose-800 border-rose-200',
};

const PlayerDashboardPage = () => {
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const loadDashboard = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      const { data } = await api.get('/gameplay/dashboard');
      setError('');
      setEntries(data.entries || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to load your player dashboard.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const { data } = await api.get('/gameplay/dashboard');
        if (active) {
          setError('');
          setEntries(data.entries || []);
        }
      } catch (err) {
        if (active) {
          setError(err.response?.data?.message || 'Unable to load your player dashboard.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    init();
    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
              AR Treasure Hunt · Player Hub
            </p>
            <h1 className="mt-1 text-2xl font-semibold text-slate-900">Player Dashboard</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={refreshing || loading}
              onClick={() => loadDashboard(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <Link
              to="/play"
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Team Registration
            </Link>
            <Link
              to="/profile"
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Profile
            </Link>
          </div>
        </header>

        {error && (
          <div className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            {error}
          </div>
        )}

        {loading ? (
          <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            Loading your expedition status...
          </div>
        ) : entries.length === 0 ? (
          <section className="rounded-lg border border-slate-200 bg-white p-8 text-center">
            <Compass className="mx-auto h-8 w-8 text-teal-700" />
            <h2 className="mt-3 text-base font-semibold text-slate-900">No Active Teams Yet</h2>
            <p className="mt-1 text-sm text-slate-600">
              Enter a game room code to create or join a team before starting gameplay.
            </p>
            <Link
              to="/play"
              className="mt-4 inline-flex items-center gap-2 rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
            >
              Go to Team Registration
            </Link>
          </section>
        ) : (
          <div className="space-y-5">
            {entries.map((entry) => {
              const { game, team, progress } = entry;
              const leaderMember = team.members.find((m) => m.userId === team.leader);
              const badgeStyle =
                STATUS_BADGE[game.status] || 'bg-slate-100 text-slate-700 border-slate-200';

              return (
                <section
                  key={team.id}
                  className="rounded-lg border border-slate-200 bg-white p-5 shadow-xs sm:p-6"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-semibold text-slate-900">{game.name}</h2>
                        <span
                          className={`rounded border px-2 py-0.5 text-xs font-medium ${badgeStyle}`}
                        >
                          Game: {game.status}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-slate-600">
                        Room Code:{' '}
                        <span className="font-mono font-semibold text-slate-900">
                          {game.roomCode}
                        </span>{' '}
                        · Team:{' '}
                        <span className="font-semibold text-slate-900">{team.name}</span>
                      </p>
                    </div>

                    {team.registrationStatus === 'REGISTERED' ? (
                      <Link
                        to={`/play/game/${game.id}`}
                        className="inline-flex items-center gap-2 rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
                      >
                        <Play className="h-4 w-4" />
                        {progress.isCompleted ? 'View Completed Hunt' : 'Enter Gameplay'}
                      </Link>
                    ) : (
                      <Link
                        to="/play"
                        className="inline-flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-900 hover:bg-amber-100"
                      >
                        Complete Registration
                      </Link>
                    )}
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
                    <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                      <div className="text-xs text-slate-500">Registration</div>
                      <div className="mt-0.5 text-sm font-semibold text-slate-900">
                        {team.registrationStatus}
                      </div>
                    </div>
                    <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                      <div className="text-xs text-slate-500">Gameplay Status</div>
                      <div className="mt-0.5 text-sm font-semibold text-slate-900">
                        {progress.gameplayStatus}
                      </div>
                    </div>
                    <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                      <div className="text-xs text-slate-500">Current Clue</div>
                      <div className="mt-0.5 text-sm font-semibold text-slate-900">
                        {progress.isCompleted
                          ? 'Done'
                          : progress.currentQuestionNumber
                            ? `#${progress.currentQuestionNumber}`
                            : '—'}
                      </div>
                    </div>
                    <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                      <div className="text-xs text-slate-500">Completed / Total</div>
                      <div className="mt-0.5 text-sm font-semibold text-slate-900">
                        {progress.completedCount} / {progress.totalQuestions}
                      </div>
                    </div>
                    <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                      <div className="text-xs text-slate-500">Remaining</div>
                      <div className="mt-0.5 text-sm font-semibold text-slate-900">
                        {progress.remainingCount}
                      </div>
                    </div>
                  </div>

                  <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="rounded-md border border-slate-200 p-3.5">
                      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-600">
                        <Users className="h-3.5 w-3.5 text-teal-700" />
                        Team Members ({team.members.length})
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        Leader: {leaderMember ? leaderMember.name : 'Unassigned'}
                      </p>
                      <ul className="mt-2 space-y-1.5 text-sm">
                        {team.members.map((m) => (
                          <li
                            key={m.id}
                            className="flex items-center justify-between rounded bg-slate-50 px-2.5 py-1"
                          >
                            <span className="text-slate-900">{m.name}</span>
                            <span className="rounded bg-white px-2 py-0.5 text-xs font-medium text-slate-700 border border-slate-200">
                              {m.role}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="rounded-md border border-slate-200 p-3.5">
                      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-600">
                        <Shield className="h-3.5 w-3.5 text-teal-700" />
                        Assigned Animal
                      </div>
                      <p className="mt-2 text-sm font-medium text-slate-900">
                        {team.assignedAnimal
                          ? `${team.assignedAnimal.code ? `${team.assignedAnimal.code} · ` : ''}${team.assignedAnimal.name}`
                          : 'Not assigned yet'}
                      </p>
                      {progress.isCompleted && (
                        <div className="mt-3 flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                          <CheckCircle2 className="h-4 w-4" />
                          Hunt completed · Score: {progress.score}
                        </div>
                      )}
                    </div>
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
};

export default PlayerDashboardPage;
