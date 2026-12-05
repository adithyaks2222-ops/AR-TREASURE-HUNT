import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Plus, Search } from 'lucide-react';
import api from '../../services/api';
import AdminLayout from '../../components/admin/AdminLayout';
import GameStatusBadge from '../../components/admin/GameStatusBadge';

const STATUS_OPTIONS = [
  'ALL',
  'DRAFT',
  'REGISTRATION',
  'READY',
  'ACTIVE',
  'PAUSED',
  'COMPLETED',
  'CANCELLED',
];

const formatDate = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString();
};

const GamesPage = () => {
  const [games, setGames] = useState([]);
  const [pagination, setPagination] = useState({ total: 0, page: 1, totalPages: 1 });
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    const loadGames = async () => {
      try {
        const { data } = await api.get('/games', {
          params: {
            search: search.trim() || undefined,
            status: statusFilter !== 'ALL' ? statusFilter : undefined,
            page,
            limit: 10,
          },
        });
        if (active) {
          setGames(data.games || []);
          setPagination(data.pagination || { total: 0, page: 1, totalPages: 1 });
          setError('');
        }
      } catch (err) {
        if (active) {
          setError(err.response?.data?.message || 'Failed to fetch games.');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    loadGames();

    return () => {
      active = false;
    };
  }, [search, statusFilter, page]);

  const handleSearchChange = (e) => {
    setLoading(true);
    setSearch(e.target.value);
    setPage(1);
  };

  const handleStatusChange = (e) => {
    setLoading(true);
    setStatusFilter(e.target.value);
    setPage(1);
  };

  return (
    <AdminLayout
      title="Games"
      subtitle="Search, filter, and manage all treasure hunt games"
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
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={handleSearchChange}
            placeholder="Search by name, Game ID, or Room Code..."
            aria-label="Search games"
            className="block w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
          />
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="status-filter" className="text-sm font-medium text-slate-600">
            Status
          </label>
          <select
            id="status-filter"
            value={statusFilter}
            onChange={handleStatusChange}
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
          >
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-5 rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          {error}
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white shadow-xs">
        {loading ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500">Loading games...</div>
        ) : games.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-800">No matching games found</p>
            <p className="mt-1 text-sm text-slate-500">
              Try clearing your filters or create a new game.
            </p>
          </div>
        ) : (
          <>
            <div className="divide-y divide-slate-100 md:hidden">
              {games.map((game) => (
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
                  <div className="grid grid-cols-2 gap-2 text-xs text-slate-600">
                    <div>
                      <span className="font-medium text-slate-700">Date:</span>{' '}
                      {formatDate(game.gameDate)}
                    </div>
                    <div>
                      <span className="font-medium text-slate-700">Start:</span>{' '}
                      {game.startTime || '—'}
                    </div>
                    <div>
                      <span className="font-medium text-slate-700">Max Teams:</span>{' '}
                      {game.maxTeams}
                    </div>
                  </div>
                  <div>
                    <Link
                      to={`/admin/games/${game.id}`}
                      className="inline-flex min-h-11 w-full items-center justify-center rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-teal-700 hover:bg-slate-50 hover:text-teal-800"
                    >
                      Details
                    </Link>
                  </div>
                </div>
              ))}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-5 py-3 font-medium">Game Name</th>
                    <th className="px-5 py-3 font-medium">Game ID</th>
                    <th className="px-5 py-3 font-medium">Room Code</th>
                    <th className="px-5 py-3 font-medium">Game Date</th>
                    <th className="px-5 py-3 font-medium">Start Time</th>
                    <th className="px-5 py-3 font-medium">Max Teams</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {games.map((game) => (
                    <tr key={game.id} className="hover:bg-slate-50">
                      <td className="px-5 py-3 font-medium text-slate-900">{game.name}</td>
                      <td className="px-5 py-3 font-mono text-xs text-slate-600">
                        {game.gameId || '—'}
                      </td>
                      <td className="px-5 py-3 font-mono text-xs text-slate-600">
                        {game.roomCode}
                      </td>
                      <td className="px-5 py-3 text-slate-600">{formatDate(game.gameDate)}</td>
                      <td className="px-5 py-3 text-slate-600">{game.startTime || '—'}</td>
                      <td className="px-5 py-3 text-slate-600">{game.maxTeams}</td>
                      <td className="px-5 py-3">
                        <GameStatusBadge status={game.status} />
                      </td>
                      <td className="px-5 py-3 text-right">
                        <Link
                          to={`/admin/games/${game.id}`}
                          className="inline-flex min-h-11 items-center px-2 font-medium text-teal-700 hover:text-teal-800 lg:min-h-8"
                        >
                          Details
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3 text-sm text-slate-600">
              <span>
                Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(p - 1, 1))}
                  className="inline-flex min-h-11 items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 md:min-h-9 md:px-2.5 md:py-1.5"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Prev
                </button>
                <button
                  type="button"
                  disabled={page >= pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="inline-flex min-h-11 items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 md:min-h-9 md:px-2.5 md:py-1.5"
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </AdminLayout>
  );
};

export default GamesPage;
