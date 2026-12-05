import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { UserMinus, UserPlus } from 'lucide-react';
import api from '../../services/api';
import AdminLayout from '../../components/admin/AdminLayout';

const AdminTeamsPage = () => {
  const { gameId: routeGameId } = useParams();
  const navigate = useNavigate();

  const [games, setGames] = useState([]);
  const [selectedGameId, setSelectedGameId] = useState(routeGameId || '');
  const [teams, setTeams] = useState([]);
  const [animals, setAnimals] = useState([]);
  const [playerEmailByTeam, setPlayerEmailByTeam] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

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

  useEffect(() => {
    if (!selectedGameId) return undefined;
    let active = true;
    const loadTeams = async () => {
      try {
        const [teamsRes, animalsRes] = await Promise.all([
          api.get(`/games/${selectedGameId}/teams`),
          api.get(`/teams/games/${selectedGameId}/animals`),
        ]);
        if (active) {
          setTeams(teamsRes.data.teams || []);
          setAnimals(animalsRes.data.animals || []);
          setError('');
        }
      } catch (err) {
        if (active) {
          setError(err.response?.data?.message || 'Failed to load teams.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    loadTeams();
    return () => {
      active = false;
    };
  }, [selectedGameId]);

  const handleAssignPlayer = async (teamId) => {
    const email = (playerEmailByTeam[teamId] || '').trim();
    if (!email) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const { data } = await api.post(`/games/${selectedGameId}/teams/${teamId}/members`, {
        email,
      });
      setTeams((prev) => prev.map((t) => (t.id === teamId ? data.team : t)));
      setPlayerEmailByTeam((prev) => ({ ...prev, [teamId]: '' }));
      setNotice(`Assigned ${email} to ${data.team.name}.`);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to assign player.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemovePlayer = async (teamId, userId) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const { data } = await api.delete(
        `/games/${selectedGameId}/teams/${teamId}/members/${userId}`
      );
      setTeams((prev) => prev.map((t) => (t.id === teamId ? data.team : t)));
      setNotice('Player removed from team.');
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to remove player.');
    } finally {
      setBusy(false);
    }
  };

  const handleAssignAnimal = async (teamId, animalId) => {
    if (!animalId) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const { data } = await api.post(`/games/${selectedGameId}/teams/${teamId}/animal`, {
        animalId,
      });
      setTeams((prev) => prev.map((t) => (t.id === teamId ? data.team : t)));
      const animalsRes = await api.get(`/teams/games/${selectedGameId}/animals`);
      setAnimals(animalsRes.data.animals || []);
      setNotice(`Assigned ${data.team.assignedAnimal?.name} to ${data.team.name}.`);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to assign animal.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminLayout
      title="Teams"
      subtitle="Monitor registered teams, capacity, animals, routes, and player memberships"
    >
      <div className="mb-5 max-w-sm">
        <label htmlFor="teams-game" className="block text-xs font-medium text-slate-600">
          Selected Game
        </label>
        <select
          id="teams-game"
          value={selectedGameId}
          onChange={(e) => {
            setLoading(true);
            setSelectedGameId(e.target.value);
            if (routeGameId) navigate(`/admin/games/${e.target.value}/teams`);
          }}
          className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
        >
          {games.length === 0 && <option value="">No games available</option>}
          {games.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name} ({g.roomCode})
            </option>
          ))}
        </select>
      </div>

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
          Loading teams...
        </div>
      ) : teams.length === 0 ? (
        <div className="rounded-lg border border-slate-200 bg-white px-6 py-12 text-center shadow-xs">
          <p className="text-sm font-medium text-slate-800">No teams registered for this game</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {teams.map((team) => (
            <section
              key={team.id}
              className="rounded-lg border border-slate-200 bg-white p-5 shadow-xs space-y-4"
            >
              <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">{team.name}</h2>
                  <p className="font-mono text-xs text-slate-500">{team.teamCode}</p>
                </div>
                <span
                  className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${
                    team.registrationStatus === 'REGISTERED'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      : 'border-amber-200 bg-amber-50 text-amber-800'
                  }`}
                >
                  {team.registrationStatus}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-slate-500">Capacity:</span>{' '}
                  <span className="font-semibold text-slate-900">
                    {team.memberCount} / {team.game?.maxPlayersPerTeam}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Animal:</span>{' '}
                  <span className="font-semibold text-slate-900">
                    {team.assignedAnimal ? team.assignedAnimal.name : 'Unassigned'}
                  </span>
                </div>
                <div className="col-span-2">
                  <span className="text-slate-500">Assigned Route:</span>{' '}
                  <span className="font-semibold text-slate-900">
                    {team.assignedRoute
                      ? `Route #${team.assignedRoute.routeNumber} (${team.assignedRoute.questionCount} questions)`
                      : 'Pending registration completion'}
                  </span>
                </div>
              </div>

              {team.registrationStatus !== 'REGISTERED' && (
                <div className="flex items-center gap-2">
                  <select
                    aria-label={`Assign animal to ${team.name}`}
                    value={team.assignedAnimal?.id || ''}
                    disabled={busy}
                    onChange={(e) => handleAssignAnimal(team.id, e.target.value)}
                    className="flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="">Select animal...</option>
                    {animals.map((a) => (
                      <option
                        key={a.id}
                        value={a.id}
                        disabled={!a.isAvailableInGame && team.assignedAnimal?.id !== a.id}
                      >
                        {a.code} {a.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Members
                </h3>
                <ul className="mt-2 divide-y divide-slate-100 text-xs">
                  {team.members.map((m) => (
                    <li key={m.id} className="flex items-center justify-between py-1.5">
                      <span>
                        {m.name} ({m.email}) · <span className="font-medium">{m.role}</span>
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRemovePlayer(team.id, m.userId)}
                        className="inline-flex min-h-11 items-center gap-1 rounded px-2 text-rose-700 hover:bg-rose-50 hover:text-rose-800 lg:min-h-8 lg:px-1.5"
                      >
                        <UserMinus className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>

                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <label htmlFor={`assign-player-${team.id}`} className="sr-only">
                    Player email to assign to {team.name}
                  </label>
                  <input
                    id={`assign-player-${team.id}`}
                    type="email"
                    aria-label={`Player email to assign to ${team.name}`}
                    value={playerEmailByTeam[team.id] || ''}
                    onChange={(e) =>
                      setPlayerEmailByTeam((prev) => ({ ...prev, [team.id]: e.target.value }))
                    }
                    placeholder="Player email to assign..."
                    className="min-h-11 flex-1 rounded-md border border-slate-300 px-2.5 py-2 text-xs md:min-h-9 md:py-1.5"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleAssignPlayer(team.id)}
                    className="inline-flex min-h-11 items-center justify-center gap-1 rounded-md bg-teal-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 md:min-h-9 md:px-3 md:py-1.5"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    Assign
                  </button>
                </div>
              </div>
            </section>
          ))}
        </div>
      )}
    </AdminLayout>
  );
};

export default AdminTeamsPage;
