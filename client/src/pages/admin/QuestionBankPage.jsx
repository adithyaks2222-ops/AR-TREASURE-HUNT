import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Plus, Search } from 'lucide-react';
import api from '../../services/api';
import AdminLayout from '../../components/admin/AdminLayout';
import QuestionTable from '../../components/admin/QuestionTable';

const QuestionBankPage = () => {
  const { gameId: routeGameId } = useParams();
  const navigate = useNavigate();

  const [games, setGames] = useState([]);
  const [selectedGameId, setSelectedGameId] = useState(routeGameId || '');
  const [questions, setQuestions] = useState([]);
  const [search, setSearch] = useState('');
  const [difficulty, setDifficulty] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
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

  useEffect(() => {
    if (!selectedGameId) return undefined;
    let active = true;

    const loadQuestions = async () => {
      try {
        const { data } = await api.get(`/games/${selectedGameId}/questions`, {
          params: {
            search: search.trim() || undefined,
            difficulty: difficulty !== 'ALL' ? difficulty : undefined,
            status: status !== 'ALL' ? status : undefined,
            limit: 100,
          },
        });
        if (active) {
          setQuestions(data.questions || []);
          setError('');
        }
      } catch (err) {
        if (active) {
          setError(err.response?.data?.message || 'Failed to load questions.');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    loadQuestions();
    return () => {
      active = false;
    };
  }, [selectedGameId, search, difficulty, status]);

  const handleToggleStatus = async (q) => {
    const nextStatus = q.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    setBusyId(q.id);
    setError('');
    try {
      const { data } = await api.patch(
        `/games/${selectedGameId}/questions/${q.id}/status`,
        { status: nextStatus }
      );
      setQuestions((prev) =>
        prev.map((item) => (item.id === q.id ? data.question : item))
      );
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to update question status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleGameSelect = (e) => {
    const nextId = e.target.value;
    setLoading(true);
    setSelectedGameId(nextId);
    if (routeGameId) {
      navigate(`/admin/games/${nextId}/questions`);
    }
  };

  return (
    <AdminLayout
      title="Question Bank"
      subtitle="Manage clues, GPS coordinates, AR markers, and progression chains"
      actions={
        selectedGameId && (
          <Link
            to={`/admin/games/${selectedGameId}/questions/new`}
            className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-teal-800"
          >
            <Plus className="h-4 w-4" />
            Add Question
          </Link>
        )
      }
    >
      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label htmlFor="qb-game" className="block text-xs font-medium text-slate-600">
            Selected Game
          </label>
          <select
            id="qb-game"
            value={selectedGameId}
            onChange={handleGameSelect}
            className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
          >
            {games.length === 0 && <option value="">No games available</option>}
            {games.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} ({g.gameId || g.roomCode})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="qb-search" className="block text-xs font-medium text-slate-600">
            Search
          </label>
          <div className="relative mt-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              id="qb-search"
              type="search"
              value={search}
              onChange={(e) => {
                setLoading(true);
                setSearch(e.target.value);
              }}
              placeholder="Title, ID, or text..."
              className="block w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label htmlFor="qb-diff" className="block text-xs font-medium text-slate-600">
            Difficulty
          </label>
          <select
            id="qb-diff"
            value={difficulty}
            onChange={(e) => {
              setLoading(true);
              setDifficulty(e.target.value);
            }}
            className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
          >
            <option value="ALL">ALL</option>
            <option value="EASY">EASY</option>
            <option value="MEDIUM">MEDIUM</option>
            <option value="HARD">HARD</option>
          </select>
        </div>

        <div>
          <label htmlFor="qb-status" className="block text-xs font-medium text-slate-600">
            Status
          </label>
          <select
            id="qb-status"
            value={status}
            onChange={(e) => {
              setLoading(true);
              setStatus(e.target.value);
            }}
            className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
          >
            <option value="ALL">ALL</option>
            <option value="ACTIVE">ACTIVE</option>
            <option value="INACTIVE">INACTIVE</option>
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

      {loading ? (
        <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading questions...
        </div>
      ) : (
        <QuestionTable
          gameId={selectedGameId}
          questions={questions}
          onToggleStatus={handleToggleStatus}
          busyId={busyId}
        />
      )}
    </AdminLayout>
  );
};

export default QuestionBankPage;
