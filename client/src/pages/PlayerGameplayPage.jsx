import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Lock,
  PawPrint,
  RefreshCw,
  Send,
  Trophy,
} from 'lucide-react';
import api from '../services/api';
import { connectSocket } from '../services/socket';
import GpsValidator from '../features/gps/GpsValidator';
import MarkerScanner from '../features/ar/MarkerScanner';
import AnimalRenderer from '../features/animals/AnimalRenderer';
import CapturePanel from '../features/capture/CapturePanel';

const PlayerGameplayPage = () => {
  const { gameId } = useParams();

  const [state, setState] = useState(null);
  const [encounter, setEncounter] = useState(null);
  const [answer, setAnswer] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState(null);
  const [socketStatus, setSocketStatus] = useState('connecting');
  const hasConnectedOnceRef = useRef(false);

  const loadState = useCallback(
    async (useRefreshEndpoint = false) => {
      if (useRefreshEndpoint) setRefreshing(true);
      try {
        const res = useRefreshEndpoint
          ? await api.post(`/gameplay/${gameId}/refresh-state`)
          : await api.get(`/gameplay/${gameId}/state`);
        setError('');
        setState(res.data.state);
        setEncounter(res.data.state?.activeEncounter || null);
      } catch (err) {
        setError(
          err.response?.data?.message ||
            'Unable to load gameplay state. Check your connection and try again.'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [gameId]
  );

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const res = await api.get(`/gameplay/${gameId}/state`);
        if (active) {
          setError('');
          setState(res.data.state);
          setEncounter(res.data.state?.activeEncounter || null);
        }
      } catch (err) {
        if (active) {
          setError(
            err.response?.data?.message ||
              'Unable to load gameplay state. Check your connection and try again.'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    init();
    return () => {
      active = false;
    };
  }, [gameId]);

  const teamId = state?.team?.id || null;

  useEffect(() => {
    if (!gameId || !teamId) return undefined;

    const socket = connectSocket();

    const joinAuthorizedRooms = () => {
      socket.emit('join_game', gameId);
      socket.emit('join_team', { gameId, teamId });
    };

    const handleConnect = () => {
      setSocketStatus('connected');
      joinAuthorizedRooms();
      if (hasConnectedOnceRef.current) {
        loadState(true);
      } else {
        hasConnectedOnceRef.current = true;
      }
    };

    const handleDisconnect = () => {
      setSocketStatus('reconnecting');
    };

    const handleConnectError = () => {
      setSocketStatus('error');
    };

    const handleAnimalCaptured = (payload) => {
      if (String(payload?.teamId) !== String(teamId)) return;
      setEncounter(null);
      setFeedback({
        type: 'success',
        text: `${payload.animal?.name || 'Animal'} captured! Syncing team progress...`,
      });
    };

    const handleTeamProgressUpdated = (payload) => {
      if (String(payload?.teamId) !== String(teamId)) return;
      setEncounter(null);
      setAnswer('');
      loadState(true);
    };

    const handleTeamCompleted = (payload) => {
      if (String(payload?.teamId) !== String(teamId)) return;
      setEncounter(null);
      setFeedback({
        type: 'success',
        text: 'Your team has completed all clues!',
      });
      loadState(true);
    };

    const handleGameStatusChanged = (payload) => {
      if (String(payload?.gameId) !== String(gameId)) return;
      setState((prev) =>
        prev
          ? {
              ...prev,
              game: {
                ...prev.game,
                status: payload.status,
              },
            }
          : prev
      );
      if (payload.status === 'ACTIVE') {
        loadState(true);
      }
    };

    const handleTeamMemberChanged = (payload) => {
      if (String(payload?.teamId) !== String(teamId)) return;
      loadState(true);
    };

    if (socket.connected) {
      handleConnect();
    }

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('connect_error', handleConnectError);
    socket.on('ANIMAL_CAPTURED', handleAnimalCaptured);
    socket.on('TEAM_PROGRESS_UPDATED', handleTeamProgressUpdated);
    socket.on('TEAM_COMPLETED', handleTeamCompleted);
    socket.on('GAME_STATUS_CHANGED', handleGameStatusChanged);
    socket.on('TEAM_MEMBER_CHANGED', handleTeamMemberChanged);

    return () => {
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('connect_error', handleConnectError);
      socket.off('ANIMAL_CAPTURED', handleAnimalCaptured);
      socket.off('TEAM_PROGRESS_UPDATED', handleTeamProgressUpdated);
      socket.off('TEAM_COMPLETED', handleTeamCompleted);
      socket.off('GAME_STATUS_CHANGED', handleGameStatusChanged);
      socket.off('TEAM_MEMBER_CHANGED', handleTeamMemberChanged);
    };
  }, [gameId, teamId, loadState]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!state?.currentQuestion || submitting) return;

    const trimmed = answer.trim();
    if (!trimmed) {
      setFeedback({ type: 'error', text: 'Please enter an answer before submitting.' });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    setError('');
    try {
      const { data } = await api.post(`/gameplay/${gameId}/submit-answer`, {
        questionId: state.currentQuestion.id,
        answer: trimmed,
      });
      setState(data.state);
      if (data.correct) {
        setAnswer('');
        setEncounter(data.state?.activeEncounter || null);
        setFeedback({ type: 'success', text: data.message });
      } else {
        setFeedback({ type: 'error', text: data.message || 'Incorrect answer.' });
      }
    } catch (err) {
      const msg =
        err.response?.data?.message ||
        'Network failure while submitting answer. Please refresh state.';
      setFeedback({ type: 'error', text: msg });
      if (err.response?.status === 409) {
        await loadState(true);
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <main className="min-h-screen bg-slate-50 px-4 py-10">
        <div className="mx-auto max-w-3xl rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          Loading gameplay arena...
        </div>
      </main>
    );
  }

  if (error && !state) {
    return (
      <main className="min-h-screen bg-slate-50 px-4 py-10">
        <div className="mx-auto max-w-2xl space-y-4 rounded-lg border border-rose-200 bg-white p-6">
          <div className="flex items-start gap-3 text-rose-800">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <h1 className="text-base font-semibold">Unable to Enter Gameplay</h1>
              <p className="mt-1 text-sm">{error}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => loadState(false)}
              className="rounded-md bg-teal-700 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-teal-800"
            >
              Retry
            </button>
            <Link
              to="/play/dashboard"
              className="rounded-md border border-slate-300 bg-white px-3.5 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Back to Player Dashboard
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const { game, team, progress, progression, currentQuestion } = state;
  const pct =
    progress.totalQuestions > 0
      ? Math.round((progress.completedCount / progress.totalQuestions) * 100)
      : 0;

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-6 sm:px-6">
      <div className="mx-auto max-w-4xl space-y-6">
        {/* A. GAME HEADER */}
        <header className="rounded-lg border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
                {game.roomCode} · {game.status}
              </p>
              <h1 className="mt-0.5 text-xl font-semibold text-slate-900 sm:text-2xl">
                {game.name}
              </h1>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
                <span>
                  Team: <strong className="text-slate-900">{team.name}</strong>
                </span>
                {team.assignedAnimal && (
                  <span className="inline-flex items-center gap-1">
                    <PawPrint className="h-4 w-4 text-teal-700" />
                    <strong className="text-slate-900">{team.assignedAnimal.name}</strong>
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded border px-2 py-1 text-[11px] font-medium ${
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
                disabled={refreshing}
                onClick={() => loadState(true)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                Refresh State
              </button>
              <Link
                to="/play/dashboard"
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Dashboard
              </Link>
            </div>
          </div>

          <div className="mt-4">
            <div className="flex items-center justify-between text-xs font-medium text-slate-600">
              <span>
                Progress: {progress.completedCount} of {progress.totalQuestions} clues solved
              </span>
              <span>Score: {progress.score} pts</span>
            </div>
            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full bg-teal-700 transition-all duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        </header>

        {error && (
          <div className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            {error}
          </div>
        )}

        {feedback && (
          <div
            className={`rounded-md border px-4 py-3 text-sm ${
              feedback.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* B. QUESTION CARD / COMPLETION / NON-ACTIVE STATE */}
          <section className="lg:col-span-2 rounded-lg border border-slate-200 bg-white p-6 shadow-xs">
            {progress.isCompleted ? (
              <div className="py-4 text-center">
                <Trophy className="mx-auto h-10 w-10 text-teal-700" />
                <h2 className="mt-3 text-xl font-semibold text-slate-900">
                  Expedition Complete!
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Team <strong className="text-slate-900">{team.name}</strong> solved all{' '}
                  {progress.totalQuestions} clues.
                </p>
                <div className="mt-4 inline-flex flex-wrap justify-center gap-4 rounded-md border border-slate-200 bg-slate-50 px-5 py-3 text-sm">
                  <span>
                    Final Score: <strong className="text-slate-900">{progress.score}</strong>
                  </span>
                  {progress.completedAt && (
                    <span>
                      Completed:{' '}
                      <strong className="text-slate-900">
                        {new Date(progress.completedAt).toLocaleString()}
                      </strong>
                    </span>
                  )}
                </div>
              </div>
            ) : game.status !== 'ACTIVE' ? (
              <div className="rounded-md border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
                <h2 className="font-semibold">Game Is Currently {game.status}</h2>
                <p className="mt-1">
                  {game.status === 'PAUSED'
                    ? 'An administrator has paused the game. Refresh state once resumed.'
                    : game.status === 'READY'
                      ? 'Registration is locked and the game is waiting to start.'
                      : 'Clue submissions are currently closed.'}
                </p>
              </div>
            ) : currentQuestion ? (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <span className="text-xs font-semibold uppercase tracking-wider text-teal-700">
                    Clue {currentQuestion.number} of {progress.totalQuestions}
                  </span>
                  <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-700">
                    {currentQuestion.difficulty}
                  </span>
                </div>

                <h2 className="mt-4 text-lg font-semibold text-slate-900">
                  {currentQuestion.title}
                </h2>
                <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-700">
                  {currentQuestion.questionText}
                </p>

                {game.requireArCapture === false ? (
                  <form onSubmit={handleSubmit} className="mt-6 space-y-3 border-t border-slate-100 pt-5">
                    <label className="block text-sm font-medium text-slate-700">
                      Your Team&apos;s Answer
                      <input
                        type="text"
                        value={answer}
                        disabled={submitting}
                        onChange={(e) => setAnswer(e.target.value)}
                        placeholder="Enter answer..."
                        className="mt-1.5 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none disabled:bg-slate-100"
                      />
                    </label>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-teal-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
                    >
                      <Send className="h-4 w-4" />
                      {submitting ? 'Submitting...' : 'Submit Answer'}
                    </button>
                  </form>
                ) : (
                  <div className="mt-5 rounded-md border border-teal-200 bg-teal-50/70 px-3.5 py-2.5 text-xs text-teal-900">
                    Complete GPS validation, scan the physical AR marker, and capture your team&apos;s animal below to advance.
                  </div>
                )}

                <div key={currentQuestion.id} className="mt-6 space-y-4 border-t border-slate-200 pt-5">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Field AR Encounter Workflow
                  </p>
                  <GpsValidator
                    gameId={gameId}
                    question={currentQuestion}
                    encounter={encounter}
                    onValidated={(enc) => setEncounter(enc)}
                  />
                  <MarkerScanner
                    gameId={gameId}
                    question={currentQuestion}
                    encounter={encounter}
                    onRecognized={(enc) => setEncounter(enc)}
                  />
                  {encounter?.status === 'MARKER_VALIDATED' && encounter?.animal && (
                    <AnimalRenderer animal={encounter.animal} />
                  )}
                  <CapturePanel
                    gameId={gameId}
                    encounter={encounter}
                    onCaptured={(captureData) => {
                      setState(captureData.state);
                      setEncounter(null);
                      setAnswer('');
                      setFeedback({ type: 'success', text: captureData.message });
                    }}
                  />
                </div>
              </div>
            ) : (
              <p className="text-sm text-slate-600">No active clue available.</p>
            )}
          </section>

          {/* D. PROGRESSION */}
          <aside className="rounded-lg border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-700">
              Route Progression
            </h2>
            <ol className="mt-4 space-y-2.5">
              {progression.map((step) => {
                const isDone = step.status === 'COMPLETED';
                const isCurrent = step.status === 'CURRENT';
                return (
                  <li
                    key={step.number}
                    className={`flex items-center justify-between rounded-md border px-3 py-2 text-sm ${
                      isDone
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        : isCurrent
                          ? 'border-teal-600 bg-teal-50 font-medium text-teal-950'
                          : 'border-slate-200 bg-slate-50 text-slate-500'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      {isDone ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                      ) : isCurrent ? (
                        <span className="h-2.5 w-2.5 rounded-full bg-teal-700" />
                      ) : (
                        <Lock className="h-3.5 w-3.5 text-slate-400" />
                      )}
                      <span>Clue #{step.number}</span>
                    </div>
                    <span className="text-xs uppercase">{step.status}</span>
                  </li>
                );
              })}
            </ol>
          </aside>
        </div>
      </div>
    </main>
  );
};

export default PlayerGameplayPage;
