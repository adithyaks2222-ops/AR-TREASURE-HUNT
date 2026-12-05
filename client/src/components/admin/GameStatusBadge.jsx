const STATUS_STYLES = {
  DRAFT: 'bg-slate-100 text-slate-700 border-slate-200',
  REGISTRATION: 'bg-sky-50 text-sky-700 border-sky-200',
  READY: 'bg-amber-50 text-amber-800 border-amber-200',
  ACTIVE: 'bg-teal-50 text-teal-800 border-teal-200',
  PAUSED: 'bg-orange-50 text-orange-800 border-orange-200',
  COMPLETED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  CANCELLED: 'bg-rose-50 text-rose-700 border-rose-200',
};

const GameStatusBadge = ({ status }) => {
  const style = STATUS_STYLES[status] || 'bg-slate-100 text-slate-700 border-slate-200';
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold tracking-wide ${style}`}
    >
      {status}
    </span>
  );
};

export default GameStatusBadge;
