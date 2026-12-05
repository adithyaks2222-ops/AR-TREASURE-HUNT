import { AlertTriangle, CheckCircle2 } from 'lucide-react';

const STATUS_BADGE = {
  DRAFT: 'bg-amber-50 text-amber-800 border-amber-200',
  APPROVED: 'bg-teal-50 text-teal-800 border-teal-200',
  LOCKED: 'bg-slate-100 text-slate-800 border-slate-300',
};

const AllocationSummary = ({ allocation }) => {
  const report = allocation.validationReport || { isValid: true, errors: [] };

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-6 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <div className="flex items-center gap-3">
            <h2 className="text-base font-semibold text-slate-900">{allocation.allocationId}</h2>
            <span
              className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold ${
                STATUS_BADGE[allocation.status] || STATUS_BADGE.DRAFT
              }`}
            >
              {allocation.status}
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Game: <span className="font-medium text-slate-900">{allocation.gameName}</span> · Seed:{' '}
            <span className="font-mono text-xs">{allocation.seed}</span>
          </p>
        </div>

        <div className="flex items-center gap-2 text-sm">
          {report.isValid ? (
            <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-50 px-3 py-1.5 font-medium text-emerald-700">
              <CheckCircle2 className="h-4 w-4" />
              Valid Allocation
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-md bg-rose-50 px-3 py-1.5 font-medium text-rose-700">
              <AlertTriangle className="h-4 w-4" />
              Invalid Allocation
            </span>
          )}
        </div>
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-slate-500">Number of Routes</dt>
          <dd className="mt-1 text-lg font-semibold text-slate-900">{allocation.numberOfRoutes}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Questions / Route</dt>
          <dd className="mt-1 text-lg font-semibold text-slate-900">
            {allocation.questionsPerRoute}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Total Allocated</dt>
          <dd className="mt-1 text-lg font-semibold text-slate-900">
            {allocation.totalAllocatedQuestions}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Generated At</dt>
          <dd className="mt-1 text-sm font-medium text-slate-900">
            {allocation.createdAt ? new Date(allocation.createdAt).toLocaleString() : '—'}
          </dd>
        </div>
      </dl>

      {(report.duplicateQuestionsDetected ||
        (report.missingProgressionReferences && report.missingProgressionReferences.length > 0)) && (
        <div className="mt-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          {report.duplicateQuestionsDetected && <p>Duplicate questions detected across routes.</p>}
          {report.missingProgressionReferences?.length > 0 && (
            <p>
              Missing progression references: {report.missingProgressionReferences.join(', ')}
            </p>
          )}
        </div>
      )}
    </section>
  );
};

export default AllocationSummary;
