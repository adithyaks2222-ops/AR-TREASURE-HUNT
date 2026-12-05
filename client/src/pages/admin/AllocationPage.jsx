import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { CheckCircle2, Eye, GitBranch, RefreshCw } from 'lucide-react';
import api from '../../services/api';
import AdminLayout from '../../components/admin/AdminLayout';
import AllocationSummary from '../../components/admin/AllocationSummary';

const AllocationPage = () => {
  const { gameId: routeGameId } = useParams();
  const navigate = useNavigate();

  const [games, setGames] = useState([]);
  const [selectedGameId, setSelectedGameId] = useState(routeGameId || '');
  const [allocations, setAllocations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmAction, setConfirmAction] = useState(null);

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

    const loadAllocations = async () => {
      try {
        const { data } = await api.get(`/games/${selectedGameId}/allocations`);
        if (active) {
          setAllocations(data.allocations || []);
          setError('');
        }
      } catch (err) {
        if (active) {
          setError(err.response?.data?.message || 'Failed to load allocations.');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    loadAllocations();
    return () => {
      active = false;
    };
  }, [selectedGameId]);

  const handleGenerate = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const { data } = await api.post(`/games/${selectedGameId}/allocations/generate`, {});
      setAllocations([data.allocation]);
      setNotice(`Draft allocation ${data.allocation.allocationId} generated.`);
    } catch (err) {
      setError(err.response?.data?.message || 'Allocation generation failed.');
    } finally {
      setBusy(false);
      setConfirmAction(null);
    }
  };

  const handleApprove = async (allocationId) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const { data } = await api.post(
        `/games/${selectedGameId}/allocations/${allocationId}/approve`
      );
      setAllocations([data.allocation]);
      setNotice(`Allocation ${data.allocation.allocationId} approved.`);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to approve allocation.');
    } finally {
      setBusy(false);
      setConfirmAction(null);
    }
  };

  const currentAllocation = allocations[0] || null;
  const isLockedOrApproved =
    currentAllocation && ['APPROVED', 'LOCKED'].includes(currentAllocation.status);

  return (
    <AdminLayout
      title="Route Allocation"
      subtitle="Generate, preview, regenerate, and approve non-overlapping question routes"
      actions={
        selectedGameId &&
        !isLockedOrApproved && (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              currentAllocation
                ? setConfirmAction({ type: 'regenerate' })
                : handleGenerate()
            }
            className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
          >
            {currentAllocation ? (
              <>
                <RefreshCw className="h-4 w-4" />
                Regenerate Draft
              </>
            ) : (
              <>
                <GitBranch className="h-4 w-4" />
                Generate Allocation
              </>
            )}
          </button>
        )
      }
    >
      <div className="mb-5 max-w-sm">
        <label htmlFor="alloc-game" className="block text-xs font-medium text-slate-600">
          Selected Game
        </label>
        <select
          id="alloc-game"
          value={selectedGameId}
          onChange={(e) => {
            setLoading(true);
            setSelectedGameId(e.target.value);
            if (routeGameId) {
              navigate(`/admin/games/${e.target.value}/allocations`);
            }
          }}
          className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
        >
          {games.length === 0 && <option value="">No games available</option>}
          {games.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name} ({g.maxTeams} teams × {g.questionsPerTeam} questions)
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
          Loading allocations...
        </div>
      ) : !currentAllocation ? (
        <div className="rounded-lg border border-slate-200 bg-white px-6 py-12 text-center shadow-xs">
          <p className="text-sm font-medium text-slate-800">No route allocation generated yet</p>
          <p className="mt-1 text-sm text-slate-500">
            Ensure active questions and Next Question links are configured, then click Generate
            Allocation.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          <AllocationSummary allocation={currentAllocation} />

          <div className="flex flex-wrap items-center gap-3">
            <Link
              to={`/admin/games/${selectedGameId}/allocations/${currentAllocation.id}`}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Eye className="h-4 w-4" />
              Preview Routes ({currentAllocation.routes.length})
            </Link>

            {currentAllocation.status === 'DRAFT' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  setConfirmAction({ type: 'approve', allocationId: currentAllocation.id })
                }
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                <CheckCircle2 className="h-4 w-4" />
                Approve Allocation
              </button>
            )}
          </div>
        </div>
      )}

      {confirmAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-lg">
            <h2 className="text-base font-semibold text-slate-900">
              {confirmAction.type === 'approve'
                ? 'Approve Route Allocation?'
                : 'Regenerate Draft Allocation?'}
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              {confirmAction.type === 'approve'
                ? 'Once approved, this allocation cannot be regenerated and routes will lock when the game starts.'
                : 'This will replace the current DRAFT routes with a newly generated allocation.'}
            </p>
            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmAction(null)}
                className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  confirmAction.type === 'approve'
                    ? handleApprove(confirmAction.allocationId)
                    : handleGenerate()
                }
                className="rounded-md bg-teal-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
              >
                {busy ? 'Processing...' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </AdminLayout>
  );
};

export default AllocationPage;
