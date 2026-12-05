import { Link } from 'react-router-dom';
import { ArrowRight, Edit3, Power } from 'lucide-react';
import DifficultyBadge from './DifficultyBadge';
import QuestionStatusBadge from './QuestionStatusBadge';

const QuestionTable = ({ gameId, questions, onToggleStatus, busyId }) => {
  if (questions.length === 0) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white px-6 py-12 text-center shadow-xs">
        <p className="text-sm font-medium text-slate-800">No questions found for this game</p>
        <p className="mt-1 text-sm text-slate-500">
          Add questions and link their Next Question progression to enable route allocation.
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="space-y-3 xl:hidden">
        {questions.map((q) => (
          <div
            key={q.id}
            className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs space-y-2.5"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-mono text-xs font-semibold text-slate-600">
                  {q.questionId || '—'}
                </p>
                <p className="text-sm font-medium text-slate-900">{q.title || 'Untitled'}</p>
              </div>
              <QuestionStatusBadge status={q.status} />
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <DifficultyBadge difficulty={q.difficulty} />
              <span>{q.location ? `${q.location.name} (${q.location.allowedRadiusMeters}m)` : '—'}</span>
              <span className="font-mono">{q.marker?.identifier || '—'}</span>
            </div>
            <div className="text-xs text-slate-700">
              <span className="font-medium text-slate-500">Next: </span>
              {q.nextQuestion ? (
                <span className="inline-flex items-center gap-1 font-mono text-teal-800">
                  <ArrowRight className="h-3.5 w-3.5" />
                  {q.nextQuestion.questionId || q.nextQuestion.title}
                </span>
              ) : (
                <span className="text-slate-400">End</span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Link
                to={`/admin/games/${gameId}/questions/${q.id}/edit`}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Edit3 className="h-3.5 w-3.5" />
                Edit
              </Link>
              <button
                type="button"
                disabled={busyId === q.id}
                onClick={() => onToggleStatus(q)}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <Power className="h-3.5 w-3.5" />
                {q.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="hidden xl:block overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-xs">
        <table className="w-full text-left text-sm">
        <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
          <tr>
            <th className="px-4 py-3 font-medium">ID</th>
            <th className="px-4 py-3 font-medium">Title</th>
            <th className="px-4 py-3 font-medium">Difficulty</th>
            <th className="px-4 py-3 font-medium">Location</th>
            <th className="px-4 py-3 font-medium">Marker</th>
            <th className="px-4 py-3 font-medium">Progression</th>
            <th className="px-4 py-3 font-medium">Status</th>
            <th className="px-4 py-3 text-right font-medium">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {questions.map((q) => (
            <tr key={q.id} className="hover:bg-slate-50">
              <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-700">
                {q.questionId || '—'}
              </td>
              <td className="px-4 py-3 font-medium text-slate-900">{q.title || 'Untitled'}</td>
              <td className="px-4 py-3">
                <DifficultyBadge difficulty={q.difficulty} />
              </td>
              <td className="px-4 py-3 text-xs text-slate-600">
                {q.location ? `${q.location.name} (${q.location.allowedRadiusMeters}m)` : '—'}
              </td>
              <td className="px-4 py-3 font-mono text-xs text-slate-600">
                {q.marker?.identifier || '—'}
              </td>
              <td className="px-4 py-3 text-xs text-slate-700">
                {q.nextQuestion ? (
                  <span className="inline-flex items-center gap-1 font-mono text-teal-800">
                    <ArrowRight className="h-3.5 w-3.5" />
                    {q.nextQuestion.questionId || q.nextQuestion.title}
                  </span>
                ) : (
                  <span className="text-slate-400">End</span>
                )}
              </td>
              <td className="px-4 py-3">
                <QuestionStatusBadge status={q.status} />
              </td>
              <td className="px-4 py-3 text-right">
                <div className="inline-flex items-center gap-2">
                  <Link
                    to={`/admin/games/${gameId}/questions/${q.id}/edit`}
                    className="inline-flex min-h-11 items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 lg:min-h-8 lg:py-1"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Edit
                  </Link>
                  <button
                    type="button"
                    disabled={busyId === q.id}
                    onClick={() => onToggleStatus(q)}
                    className="inline-flex min-h-11 items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 lg:min-h-8 lg:py-1"
                  >
                    <Power className="h-3.5 w-3.5" />
                    {q.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </>
  );
};

export default QuestionTable;
