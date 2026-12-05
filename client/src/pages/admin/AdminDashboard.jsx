import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  FolderKanban,
  HelpCircle,
  PlayCircle,
  Plus,
  Users,
  UsersRound,
} from 'lucide-react';
import api from '../../services/api';
import AdminLayout from '../../components/admin/AdminLayout';
import DashboardStatCard from '../../components/admin/DashboardStatCard';
import GameStatusBadge from '../../components/admin/GameStatusBadge';

const formatDate = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString();
};

const AdminDashboard = () => {
  const [stats, setStats] = useState(null);
  const [recentGames, setRecentGames] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    const loadOverview = async () => {
      try {
        const [statsRes, gamesRes] = await Promise.all([
          api.get('/games/stats'),
          api.get('/games', { params: { limit: 5, page: 1 } }),
        ]);

        if (active) {
          setStats(statsRes.data.stats);
          setRecentGames(gamesRes.data.games || []);
        }
      } catch (err) {
        if (active) {
          setError(err.response?.data?.message || 'Failed to load dashboard overview.');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    loadOverview();

    return () => {
      active = false;
    };
  }, []);

  return (
    <AdminLayout
      title="Overview"
      subtitle="Live database summary of games, teams, players, and question bank"
      actions={
        <Link
          to="/admin/games/new"
          className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-teal-800"
        >
          <Plus className="h-4 w-4" />
          Create Game
        </Link>
      }
    >
      {error && (
        <div
          role="alert"
          className="mb-6 rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 7 }).map((_, idx) => (
            <div
              key={idx}
              className="h-28 animate-pulse rounded-lg border border-slate-200 bg-white p-5"
            />
          ))}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <DashboardStatCard label="Total Games" value={stats?.totalGames} icon={FolderKanban} />
            <DashboardStatCard label="Active Games" value={stats?.activeGames} icon={PlayCircle} />
            <DashboardStatCard
              label="Total Teams"
              value={stats?.totalTeams}
              icon={UsersRound}
              note="Populated as teams register"
            />
            <DashboardStatCard label="Total Players" value={stats?.totalPlayers} icon={Users} />
            <DashboardStatCard
              label="Question Bank"
              value={stats?.questionBankCount}
              icon={HelpCircle}
              note="Populated in Question module"
            />
            <DashboardStatCard
              label="Active Teams"
              value={stats?.activeTeams}
              icon={UsersRound}
            />
            <DashboardStatCard
              label="Completed Teams"
              value={stats?.completedTeams}
              icon={CheckCircle2}
            />
          </div>

          <section className="mt-8 rounded-lg border border-slate-200 bg-white shadow-xs">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-semibold text-slate-900">Recent Games</h2>
              <Link
                to="/admin/games"
                className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-teal-700 hover:text-teal-800 md:min-h-9"
              >
                View all games
              </Link>
            </div>

            {recentGames.length === 0 ? (
              <div className="px-5 py-10 text-center text-sm text-slate-500">
                No games created yet. Create your first game to get started.
              </div>
            ) : (
              <>
                <div className="divide-y divide-slate-100 md:hidden">
                  {recentGames.map((game) => (
                    <div key={game.id} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-medium text-slate-900">{game.name}</p>
                          <p className="font-mono text-xs text-slate-500">
                            {game.gameId || '—'} · {game.roomCode}
                          </p>
                        </div>
                        <GameStatusBadge status={game.status} />
                      </div>
                      <div className="text-xs text-slate-600">
                        <span className="font-medium text-slate-700">Date:</span>{' '}
                        {formatDate(game.gameDate)}
                      </div>
                      <div>
                        <Link
                          to={`/admin/games/${game.id}`}
                          className="inline-flex min-h-11 w-full items-center justify-center rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-teal-700 hover:bg-slate-50 hover:text-teal-800"
                        >
                          Manage
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-5 py-3 font-medium">Game</th>
                      <th className="px-5 py-3 font-medium">Game ID</th>
                      <th className="px-5 py-3 font-medium">Room Code</th>
                      <th className="px-5 py-3 font-medium">Date</th>
                      <th className="px-5 py-3 font-medium">Status</th>
                      <th className="px-5 py-3 text-right font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {recentGames.map((game) => (
                      <tr key={game.id} className="hover:bg-slate-50">
                        <td className="px-5 py-3 font-medium text-slate-900">{game.name}</td>
                        <td className="px-5 py-3 font-mono text-xs text-slate-600">
                          {game.gameId || '—'}
                        </td>
                        <td className="px-5 py-3 font-mono text-xs text-slate-600">
                          {game.roomCode}
                        </td>
                        <td className="px-5 py-3 text-slate-600">{formatDate(game.gameDate)}</td>
                        <td className="px-5 py-3">
                          <GameStatusBadge status={game.status} />
                        </td>
                        <td className="px-5 py-3 text-right">
                          <Link
                            to={`/admin/games/${game.id}`}
                            className="inline-flex min-h-11 items-center px-2 font-medium text-teal-700 hover:text-teal-800 lg:min-h-8"
                          >
                            Manage
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              </>
            )}
          </section>
        </>
      )}
    </AdminLayout>
  );
};

export default AdminDashboard;
