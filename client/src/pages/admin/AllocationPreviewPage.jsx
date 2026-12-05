import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import api from '../../services/api';
import AdminLayout from '../../components/admin/AdminLayout';
import AllocationSummary from '../../components/admin/AllocationSummary';
import RoutePreviewCard from '../../components/admin/RoutePreviewCard';

const AllocationPreviewPage = () => {
  const { gameId, allocationId } = useParams();

  const [allocation, setAllocation] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;

    const loadAllocation = async () => {
      try {
        const { data } = await api.get(`/games/${gameId}/allocations/${allocationId}`);
        if (active) {
          setAllocation(data.allocation);
        }
      } catch (err) {
        if (active) {
          setError(err.response?.data?.message || 'Failed to load allocation preview.');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    loadAllocation();
    return () => {
      active = false;
    };
  }, [gameId, allocationId]);

  const handleApprove = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const { data } = await api.post(
        `/games/${gameId}/allocations/${allocationId}/approve`
      );
      setAllocation(data.allocation);
      setNotice('Allocation approved.');
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to approve allocation.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminLayout
      title="Allocation Preview"
      subtitle="Inspect ordered routes, progression chains, locations, and markers"
      actions={
        <Link
          to={`/admin/games/${gameId}/allocations`}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Allocations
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
          Loading allocation preview...
        </div>
      ) : !allocation ? null : (
        <div className="space-y-6">
          <AllocationSummary allocation={allocation} />

          {allocation.status === 'DRAFT' && (
            <div className="flex justify-end">
              <button
                type="button"
                disabled={busy}
                onClick={handleApprove}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                <CheckCircle2 className="h-4 w-4" />
                {busy ? 'Approving...' : 'Approve Allocation'}
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {allocation.routes.map((route) => (
              <RoutePreviewCard key={route.id} route={route} />
            ))}
          </div>
        </div>
      )}
    </AdminLayout>
  );
};

export default AllocationPreviewPage;
