import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Edit3, Pause, Play, RotateCcw, XCircle } from 'lucide-react';
import api from '../../services/api';
import AdminLayout from '../../components/admin/AdminLayout';
import GameStatusBadge from '../../components/admin/GameStatusBadge';
import GameForm from '../../components/admin/GameForm';

const formatDateTime = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
};

const formatDate = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString();
};

const GameDetailsPage = () => {
  const { gameId } = useParams();
  const [game, setGame] = useState(null);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [pendingAction, setPendingAction] = useState(null);

  useEffect(() => {
    let active = true;

    const loadGame = async () => {
      try {
        const [gameRes, logsRes] = await Promise.all([
          api.get(`/games/${gameId}`),
          api.get(`/games/${gameId}/activity`, { params: { limit: 20 } }),
        ]);
        if (active) {
          setGame(gameRes.data.game);
          setLogs(logsRes.data.logs || []);
          setError('');
        }
      } catch (err) {
        if (active) {
          setError(err.response?.data?.message || 'Failed to load game details.');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    loadGame();

    return () => {
      active = false;
    };
  }, [gameId]);

  const handleEditSubmit = async (payload) => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const { data } = await api.put(`/games/${gameId}`, payload);
      setGame(data.game);
      setEditing(false);
      setNotice('Game details updated.');
      const logsRes = await api.get(`/games/${gameId}/activity`, { params: { limit: 20 } });
      setLogs(logsRes.data.logs || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to update game.');
    } finally {
      setSaving(false);
    }
  };

  const executeLifecycleAction = async (endpoint, label) => {
    setActionBusy(true);
    setError('');
    setNotice('');
    try {
      const { data } = await api.post(`/games/${gameId}/${endpoint}`);
      setGame(data.game);
      setNotice(`${label} completed.`);
      const logsRes = await api.get(`/games/${gameId}/activity`, { params: { limit: 20 } });
      setLogs(logsRes.data.logs || []);
    } catch (err) {
      setError(err.response?.data?.message || `Failed to ${label.toLowerCase()}.`);
    } finally {
      setActionBusy(false);
      setPendingAction(null);
    }
  };

  const canEdit = game && ['DRAFT', 'REGISTRATION'].includes(game.status);

  const lifecycleButtons = () => {
    if (!game) return [];
    switch (game.status) {
      case 'DRAFT':
        return [
          {
            endpoint: 'open-registration',
            label: 'Open Registration',
            confirm: false,
            style: 'bg-sky-700 text-white hover:bg-sky-800',
            icon: Play,
          },
          {
            endpoint: 'cancel',
            label: 'Cancel Game',
            confirm: true,
            confirmMessage: 'Cancel this draft game? Cancelled games cannot be reopened.',
            style: 'border border-rose-300 bg-white text-rose-700 hover:bg-rose-50',
            icon: XCircle,
          },
        ];
      case 'REGISTRATION':
        return [
          {
            endpoint: 'ready',
            label: 'Mark Ready',
            confirm: true,
            confirmMessage: 'Mark this game as READY? Configuration will be locked.',
            style: 'bg-amber-600 text-white hover:bg-amber-700',
            icon: CheckCircle2,
          },
          {
            endpoint: 'cancel',
            label: 'Cancel Game',
            confirm: true,
            confirmMessage: 'Cancel this game? Cancelled games cannot be reopened.',
            style: 'border border-rose-300 bg-white text-rose-700 hover:bg-rose-50',
            icon: XCircle,
          },
        ];
      case 'READY':
        return [
          {
            endpoint: 'start',
            label: 'Start Game',
            confirm: true,
            confirmMessage: 'Start this game now? Status will transition to ACTIVE.',
            style: 'bg-teal-700 text-white hover:bg-teal-800',
            icon: Play,
          },
          {
            endpoint: 'cancel',
            label: 'Cancel Game',
            confirm: true,
            confirmMessage: 'Cancel this game? Cancelled games cannot be reopened.',
            style: 'border border-rose-300 bg-white text-rose-700 hover:bg-rose-50',
            icon: XCircle,
          },
        ];
      case 'ACTIVE':
        return [
          {
            endpoint: 'pause',
            label: 'Pause Game',
            confirm: false,
            style: 'border border-orange-300 bg-white text-orange-700 hover:bg-orange-50',
            icon: Pause,
          },
          {
            endpoint: 'complete',
            label: 'Complete Game',
            confirm: true,
            confirmMessage: 'Complete this game? Completed games become read-only.',
            style: 'bg-emerald-700 text-white hover:bg-emerald-800',
            icon: CheckCircle2,
          },
        ];
      case 'PAUSED':
        return [
          {
            endpoint: 'resume',
            label: 'Resume Game',
            confirm: false,
            style: 'bg-teal-700 text-white hover:bg-teal-800',
            icon: RotateCcw,
          },
          {
            endpoint: 'cancel',
            label: 'Cancel Game',
            confirm: true,
            confirmMessage: 'Cancel this paused game? Cancelled games cannot be reopened.',
            style: 'border border-rose-300 bg-white text-rose-700 hover:bg-rose-50',
            icon: XCircle,
          },
        ];
      default:
        return [];
    }
  };

  return (
    <AdminLayout
      title={game ? game.name : 'Game Details'}
      subtitle={game ? `${game.gameId || ''} · Room ${game.roomCode}` : 'Inspect and manage game'}
      actions={
        <Link
          to="/admin/games"
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Games
        </Link>
      }
    >
      {error && (
        <div
          role="alert"
          className="mb-5 rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="mb-5 rounded-md border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-800"
        >
          {notice}
        </div>
      )}

      {loading ? (
        <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading game details...
        </div>
      ) : !game ? null : (
        <div className="space-y-6">
          <section className="rounded-lg border border-slate-200 bg-white p-6 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
              <div className="flex items-center gap-3">
                <GameStatusBadge status={game.status} />
                <span className="font-mono text-xs text-slate-600">{game.gameId}</span>
                <span className="font-mono text-xs text-slate-600">{game.roomCode}</span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Link
                  to={`/admin/games/${game.id}/questions`}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 md:min-h-9 md:py-1.5"
                >
                  Question Bank
                </Link>
                <Link
                  to={`/admin/games/${game.id}/allocations`}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 md:min-h-9 md:py-1.5"
                >
                  Route Allocation
                </Link>
                {canEdit && !editing && (
                  <button
                    type="button"
                    onClick={() => setEditing(true)}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 md:min-h-9 md:py-1.5"
                  >
                    <Edit3 className="h-4 w-4" />
                    Edit
                  </button>
                )}

                {lifecycleButtons().map((btn) => {
                  const Icon = btn.icon;
                  return (
                    <button
                      key={btn.endpoint}
                      type="button"
                      disabled={actionBusy}
                      onClick={() =>
                        btn.confirm
                          ? setPendingAction(btn)
                          : executeLifecycleAction(btn.endpoint, btn.label)
                      }
                      className={`inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium disabled:opacity-60 md:min-h-9 md:py-1.5 ${btn.style}`}
                    >
                      <Icon className="h-4 w-4" />
                      {btn.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {editing ? (
              <div className="mt-5">
                <GameForm
                  mode="edit"
                  gameStatus={game.status}
                  initialValues={game}
                  submitting={saving}
                  serverError={error}
                  onSubmit={handleEditSubmit}
                  onCancel={() => setEditing(false)}
                />
              </div>
            ) : (
              <div className="mt-5 grid grid-cols-1 gap-6 md:grid-cols-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Schedule & Rules</h2>
                  <dl className="mt-3 divide-y divide-slate-100 text-sm">
                    <div className="flex justify-between py-2">
                      <dt className="text-slate-500">Description</dt>
                      <dd className="max-w-xs text-right text-slate-900">
                        {game.description || '—'}
                      </dd>
                    </div>
                    <div className="flex justify-between py-2">
                      <dt className="text-slate-500">Game Date</dt>
                      <dd className="text-slate-900">{formatDate(game.gameDate)}</dd>
                    </div>
                    <div className="flex justify-between py-2">
                      <dt className="text-slate-500">Start Time</dt>
                      <dd className="text-slate-900">{game.startTime || '—'}</dd>
                    </div>
                    <div className="flex justify-between py-2">
                      <dt className="text-slate-500">Registration Deadline</dt>
                      <dd className="text-slate-900">{formatDate(game.registrationDeadline)}</dd>
                    </div>
                    <div className="flex justify-between py-2">
                      <dt className="text-slate-500">Duration</dt>
                      <dd className="text-slate-900">{game.duration} minutes</dd>
                    </div>
                  </dl>
                </div>

                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Capacity & Timestamps</h2>
                  <dl className="mt-3 divide-y divide-slate-100 text-sm">
                    <div className="flex justify-between py-2">
                      <dt className="text-slate-500">Maximum Teams</dt>
                      <dd className="text-slate-900">{game.maxTeams}</dd>
                    </div>
                    <div className="flex justify-between py-2">
                      <dt className="text-slate-500">Max Players / Team</dt>
                      <dd className="text-slate-900">{game.maxPlayersPerTeam}</dd>
                    </div>
                    <div className="flex justify-between py-2">
                      <dt className="text-slate-500">Questions / Team</dt>
                      <dd className="text-slate-900">{game.questionsPerTeam}</dd>
                    </div>
                    <div className="flex justify-between py-2">
                      <dt className="text-slate-500">Started At</dt>
                      <dd className="text-slate-900">{formatDateTime(game.startedAt)}</dd>
                    </div>
                    <div className="flex justify-between py-2">
                      <dt className="text-slate-500">Ended At</dt>
                      <dd className="text-slate-900">{formatDateTime(game.endedAt)}</dd>
                    </div>
                  </dl>
                </div>
              </div>
            )}
          </section>

          <section className="rounded-lg border border-slate-200 bg-white p-6 shadow-xs">
            <h2 className="text-base font-semibold text-slate-900">Activity Log</h2>
            {logs.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">No activity recorded yet.</p>
            ) : (
              <ul className="mt-4 divide-y divide-slate-100 text-sm">
                {logs.map((entry) => (
                  <li key={entry.id} className="flex items-center justify-between gap-4 py-2.5">
                    <div>
                      <span className="font-mono text-xs font-semibold text-slate-800">
                        #{entry.sequenceNumber} · {entry.eventType}
                      </span>
                      {entry.actor && (
                        <span className="ml-2 text-xs text-slate-500">by {entry.actor.name}</span>
                      )}
                    </div>
                    <span className="text-xs text-slate-500">
                      {formatDateTime(entry.timestamp)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {pendingAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-lg">
            <h2 className="text-base font-semibold text-slate-900">
              Confirm {pendingAction.label}
            </h2>
            <p className="mt-2 text-sm text-slate-600">{pendingAction.confirmMessage}</p>
            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => setPendingAction(null)}
                className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() =>
                  executeLifecycleAction(pendingAction.endpoint, pendingAction.label)
                }
                className="rounded-md bg-teal-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
              >
                {actionBusy ? 'Processing...' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </AdminLayout>
  );
};

export default GameDetailsPage;
