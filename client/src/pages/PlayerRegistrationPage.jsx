import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Compass, KeyRound, PawPrint, Route as RouteIcon, Users } from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/useAuth';

const PlayerRegistrationPage = () => {
  const { user } = useAuth();

  const [myTeams, setMyTeams] = useState([]);
  const [roomCode, setRoomCode] = useState('');
  const [validatedGame, setValidatedGame] = useState(null);
  const [mode, setMode] = useState('create');
  const [teamName, setTeamName] = useState('');
  const [joinTeamCode, setJoinTeamCode] = useState('');
  const [joinPasscode, setJoinPasscode] = useState('');
  const [activeTeam, setActiveTeam] = useState(null);
  const [issuedJoinCode, setIssuedJoinCode] = useState('');
  const [animals, setAnimals] = useState([]);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    const loadMyTeams = async () => {
      try {
        const { data } = await api.get('/teams/my-teams');
        if (active) {
          const list = data.teams || [];
          setMyTeams(list);
          if (list.length > 0) {
            setActiveTeam(list[0]);
          }
        }
      } catch (err) {
        if (active) {
          setError(err.response?.data?.message || 'Failed to load your teams.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    loadMyTeams();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!activeTeam?.game?.id) return undefined;
    let active = true;
    const loadAnimals = async () => {
      try {
        const { data } = await api.get(`/teams/games/${activeTeam.game.id}/animals`);
        if (active) setAnimals(data.animals || []);
      } catch {
        // Handled on action if unavailable
      }
    };
    loadAnimals();
    return () => {
      active = false;
    };
  }, [activeTeam?.game?.id, activeTeam?.assignedAnimal?.id]);

  const handleValidateRoom = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!roomCode.trim()) {
      setError('Please enter a game room code.');
      return;
    }
    setBusy(true);
    try {
      const { data } = await api.post('/teams/validate-room', { roomCode: roomCode.trim() });
      setValidatedGame(data.game);
      setNotice(`Room ${data.game.roomCode} verified for "${data.game.name}".`);
    } catch (err) {
      setValidatedGame(null);
      setError(err.response?.data?.message || 'Unable to validate room code.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateTeam = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (teamName.trim().length < 2) {
      setError('Team name must be at least 2 characters.');
      return;
    }
    setBusy(true);
    try {
      const { data } = await api.post('/teams', {
        roomCode: validatedGame.roomCode,
        teamName: teamName.trim(),
      });
      setActiveTeam(data.team);
      setMyTeams((prev) => [data.team, ...prev]);
      if (data.joinCode) setIssuedJoinCode(data.joinCode);
      setNotice(`Team "${data.team.name}" created. Select an animal to continue.`);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to create team.');
    } finally {
      setBusy(false);
    }
  };

  const handleJoinTeam = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!joinTeamCode.trim() || !joinPasscode.trim()) {
      setError('Please enter both the team code and join code.');
      return;
    }
    setBusy(true);
    try {
      const { data } = await api.post('/teams/join', {
        teamCode: joinTeamCode.trim(),
        joinCode: joinPasscode.trim(),
      });
      setActiveTeam(data.team);
      setMyTeams((prev) => [data.team, ...prev]);
      setNotice(`Joined team "${data.team.name}".`);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to join team.');
    } finally {
      setBusy(false);
    }
  };

  const handleAssignAnimal = async ({ animalId, autoAssign = false }) => {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const { data } = await api.post(`/teams/${activeTeam.id}/animal`, {
        animalId,
        autoAssign,
      });
      setActiveTeam(data.team);
      setNotice(`Assigned ${data.team.assignedAnimal?.name} to your team.`);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to assign animal.');
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteRegistration = async () => {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const { data } = await api.post(`/teams/${activeTeam.id}/complete`);
      setActiveTeam(data.team);
      setNotice('Team registration completed with an approved route.');
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to complete registration.');
    } finally {
      setBusy(false);
    }
  };

  const isLeader = activeTeam && String(activeTeam.leader) === String(user?.id);

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-2.5 text-teal-700">
            <Compass className="h-5 w-5" />
            <h1 className="text-xl font-semibold text-slate-900">Team Registration</h1>
          </div>
          <div className="flex items-center gap-4">
            <Link
              to="/play/dashboard"
              className="text-sm font-medium text-teal-700 hover:text-teal-800"
            >
              Player Dashboard
            </Link>
            <Link to="/profile" className="text-sm font-medium text-teal-700 hover:text-teal-800">
              Back to Profile
            </Link>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
          >
            {error}
          </div>
        )}
        {notice && (
          <div
            role="status"
            className="rounded-md border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-800"
          >
            {notice}
          </div>
        )}

        {loading ? (
          <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            Loading team registration...
          </div>
        ) : activeTeam ? (
          <div className="space-y-6">
            <section className="rounded-lg border border-slate-200 bg-white p-6 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">{activeTeam.name}</h2>
                  <p className="text-sm text-slate-600">
                    Game: {activeTeam.game?.name} · Team Code:{' '}
                    <span className="font-mono font-semibold text-slate-800">
                      {activeTeam.teamCode}
                    </span>
                  </p>
                </div>
                <span
                  className={`inline-flex items-center rounded-md border px-2.5 py-1 text-xs font-semibold ${
                    activeTeam.registrationStatus === 'REGISTERED'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      : 'border-amber-200 bg-amber-50 text-amber-800'
                  }`}
                >
                  {activeTeam.registrationStatus}
                </span>
              </div>

              {issuedJoinCode && (
                <div className="mt-4 flex items-center gap-2 rounded-md border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
                  <KeyRound className="h-4 w-4 shrink-0" />
                  Share Join Code <span className="font-mono font-bold">{issuedJoinCode}</span>{' '}
                  and Team Code <span className="font-mono font-bold">{activeTeam.teamCode}</span>{' '}
                  with teammates.
                </div>
              )}

              <div className="mt-5 grid grid-cols-1 gap-6 md:grid-cols-2">
                <div>
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <Users className="h-4 w-4 text-slate-500" />
                    Members ({activeTeam.memberCount} / {activeTeam.game?.maxPlayersPerTeam})
                  </h3>
                  <ul className="mt-3 divide-y divide-slate-100 text-sm">
                    {activeTeam.members.map((m) => (
                      <li key={m.id} className="flex items-center justify-between py-2">
                        <span className="text-slate-900">{m.name}</span>
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                          {m.role}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-3 text-sm">
                  <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                    <div className="flex items-center gap-2 font-medium text-slate-700">
                      <PawPrint className="h-4 w-4 text-teal-700" />
                      Assigned Animal
                    </div>
                    <p className="mt-1 text-slate-900">
                      {activeTeam.assignedAnimal
                        ? `${activeTeam.assignedAnimal.code || ''} ${activeTeam.assignedAnimal.name}`
                        : 'Not selected yet'}
                    </p>
                  </div>

                  <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                    <div className="flex items-center gap-2 font-medium text-slate-700">
                      <RouteIcon className="h-4 w-4 text-teal-700" />
                      Assigned Route
                    </div>
                    <p className="mt-1 text-slate-900">
                      {activeTeam.assignedRoute
                        ? `Route #${activeTeam.assignedRoute.routeNumber} (${activeTeam.assignedRoute.questionCount} questions)`
                        : 'Assigned upon completing registration'}
                    </p>
                    {activeTeam.registrationStatus === 'REGISTERED' && (
                      <Link
                        to={`/play/game/${activeTeam.game.id}`}
                        className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800"
                      >
                        Enter Gameplay
                      </Link>
                    )}
                  </div>
                </div>
              </div>

              {isLeader && activeTeam.registrationStatus !== 'REGISTERED' && (
                <div className="mt-6 border-t border-slate-200 pt-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h3 className="text-sm font-semibold text-slate-900">Select Team Animal</h3>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleAssignAnimal({ autoAssign: true })}
                      className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      Auto-Assign Available Animal
                    </button>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    {animals.map((a) => {
                      const isSelected = activeTeam.assignedAnimal?.id === a.id;
                      return (
                        <button
                          key={a.id}
                          type="button"
                          disabled={busy || (!a.isAvailableInGame && !isSelected)}
                          onClick={() => handleAssignAnimal({ animalId: a.id })}
                          className={`rounded-md border px-3 py-2 text-left text-xs transition-colors ${
                            isSelected
                              ? 'border-teal-600 bg-teal-50 text-teal-900 font-semibold'
                              : a.isAvailableInGame
                                ? 'border-slate-200 bg-white text-slate-800 hover:border-teal-400'
                                : 'border-slate-100 bg-slate-100 text-slate-400 cursor-not-allowed'
                          }`}
                        >
                          <div className="font-mono text-[11px]">{a.code}</div>
                          <div>{a.name}</div>
                        </button>
                      );
                    })}
                  </div>

                  <div className="mt-6 flex justify-end">
                    <button
                      type="button"
                      disabled={busy || !activeTeam.assignedAnimal}
                      onClick={handleCompleteRegistration}
                      className="inline-flex items-center gap-2 rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      Complete Registration
                    </button>
                  </div>
                </div>
              )}
            </section>

            {myTeams.length > 1 && (
              <div className="text-xs text-slate-500">
                Showing primary team ({myTeams.length} active memberships).
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <section className="rounded-lg border border-slate-200 bg-white p-6 shadow-xs">
              <h2 className="text-base font-semibold text-slate-900">1. Enter Game Room Code</h2>
              <form onSubmit={handleValidateRoom} className="mt-4 space-y-3">
                <div className="flex items-center overflow-hidden rounded-md border border-slate-300 focus-within:border-teal-600">
                  <span className="select-none border-r border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm font-medium text-slate-500">
                    ROOM-
                  </span>
                  <input
                    type="text"
                    aria-label="Game Room ID"
                    value={roomCode}
                    onChange={(e) => setRoomCode(e.target.value.replace(/^room-/i, ''))}
                    placeholder="KO54KO"
                    className="block w-full px-3 py-2 font-mono text-sm uppercase focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
                >
                  Validate Room Code
                </button>
              </form>

              {validatedGame && (
                <div className="mt-4 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 space-y-1">
                  <div className="font-semibold text-slate-900">{validatedGame.name}</div>
                  <div>
                    Teams: {validatedGame.currentTeamCount} / {validatedGame.maxTeams} · Max
                    Players: {validatedGame.maxPlayersPerTeam}
                  </div>
                </div>
              )}
            </section>

            <section className="rounded-lg border border-slate-200 bg-white p-6 shadow-xs">
              <div className="flex gap-2 border-b border-slate-200 pb-3 text-sm">
                <button
                  type="button"
                  onClick={() => setMode('create')}
                  className={`rounded px-3 py-1 font-medium ${
                    mode === 'create'
                      ? 'bg-teal-50 text-teal-800'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Create Team
                </button>
                <button
                  type="button"
                  onClick={() => setMode('join')}
                  className={`rounded px-3 py-1 font-medium ${
                    mode === 'join'
                      ? 'bg-teal-50 text-teal-800'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Join Existing Team
                </button>
              </div>

              {mode === 'create' ? (
                <form onSubmit={handleCreateTeam} className="mt-4 space-y-3">
                  <label className="block text-sm font-medium text-slate-700">
                    Team Name
                    <input
                      type="text"
                      value={teamName}
                      onChange={(e) => setTeamName(e.target.value)}
                      placeholder="Crimson Foxes"
                      className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={busy || !validatedGame}
                    className="w-full rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Create Team
                  </button>
                </form>
              ) : (
                <form onSubmit={handleJoinTeam} className="mt-4 space-y-3">
                  <label className="block text-sm font-medium text-slate-700">
                    Team Code
                    <div className="mt-1 flex items-center overflow-hidden rounded-md border border-slate-300 focus-within:border-teal-600">
                      <span className="select-none border-r border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm font-medium text-slate-500">
                        TEAM-
                      </span>
                      <input
                        type="text"
                        value={joinTeamCode}
                        onChange={(e) => setJoinTeamCode(e.target.value.replace(/^team-/i, ''))}
                        placeholder="XXXXXX"
                        className="block w-full px-3 py-2 font-mono text-sm font-normal uppercase focus:outline-none"
                      />
                    </div>
                  </label>
                  <label className="block text-sm font-medium text-slate-700">
                    Join Code
                    <input
                      type="text"
                      value={joinPasscode}
                      onChange={(e) => setJoinPasscode(e.target.value)}
                      placeholder="6-character join code"
                      className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm uppercase focus:border-teal-600 focus:outline-none"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
                  >
                    Join Team
                  </button>
                </form>
              )}
            </section>
          </div>
        )}
      </div>
    </main>
  );
};

export default PlayerRegistrationPage;
