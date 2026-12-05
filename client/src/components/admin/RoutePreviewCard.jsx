import { ArrowRight, MapPin } from 'lucide-react';
import DifficultyBadge from './DifficultyBadge';

const RoutePreviewCard = ({ route }) => {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-xs">
      <div className="flex items-center justify-between border-b border-slate-200 pb-3">
        <h3 className="text-sm font-semibold text-slate-900">
          Route #{route.routeNumber} · {route.name}
        </h3>
        <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
          {route.questions.length} questions
        </span>
      </div>

      <ol className="mt-4 space-y-3">
        {route.questions.map((q, idx) => (
          <li
            key={q.id}
            className="flex flex-col gap-1 rounded-md border border-slate-100 bg-slate-50 p-3 text-sm sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-semibold text-teal-800">
                  Step {idx + 1} · {q.questionId || q.id}
                </span>
                <span className="font-medium text-slate-900">{q.title || 'Untitled'}</span>
                <DifficultyBadge difficulty={q.difficulty} />
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-slate-400" />
                  {q.location
                    ? `${q.location.name} (${q.location.latitude}, ${q.location.longitude}, ${q.location.allowedRadiusMeters}m)`
                    : '—'}
                </span>
                <span className="font-mono">Marker: {q.marker?.identifier || '—'}</span>
              </div>
            </div>

            {idx < route.questions.length - 1 && (
              <div className="flex items-center gap-1 text-xs font-medium text-teal-700">
                <span>Next</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </div>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
};

export default RoutePreviewCard;
