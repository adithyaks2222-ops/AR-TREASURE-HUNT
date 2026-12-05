const ProgressionEditor = ({
  value,
  onChange,
  questions = [],
  currentQuestionId = null,
  disabled = false,
}) => {
  const options = questions.filter(
    (q) => q.id !== currentQuestionId && q.status === 'ACTIVE'
  );

  return (
    <div>
      <label htmlFor="next-question-select" className="block text-sm font-medium text-slate-700">
        Next Question (Progression)
      </label>
      <select
        id="next-question-select"
        disabled={disabled}
        value={value || ''}
        onChange={(e) => onChange(e.target.value || null)}
        className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
      >
        <option value="">None (End of chain)</option>
        {options.map((q) => (
          <option key={q.id} value={q.id}>
            {q.questionId ? `${q.questionId} — ` : ''}
            {q.title || 'Untitled Question'}
          </option>
        ))}
      </select>
      <p className="mt-1 text-xs text-slate-500">
        Defines the directed next-question edge used by the Route Allocation Engine.
      </p>
    </div>
  );
};

export default ProgressionEditor;
