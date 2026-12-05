const STYLES = {
  ACTIVE: 'bg-teal-50 text-teal-800 border-teal-200',
  INACTIVE: 'bg-slate-100 text-slate-600 border-slate-200',
  DRAFT: 'bg-amber-50 text-amber-800 border-amber-200',
  ARCHIVED: 'bg-rose-50 text-rose-700 border-rose-200',
};

const QuestionStatusBadge = ({ status }) => {
  const style = STYLES[status] || STYLES.INACTIVE;
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold ${style}`}
    >
      {status}
    </span>
  );
};

export default QuestionStatusBadge;
