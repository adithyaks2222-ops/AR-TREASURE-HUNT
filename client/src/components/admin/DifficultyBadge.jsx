const STYLES = {
  EASY: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  MEDIUM: 'bg-amber-50 text-amber-800 border-amber-200',
  HARD: 'bg-rose-50 text-rose-700 border-rose-200',
};

const DifficultyBadge = ({ difficulty }) => {
  const style = STYLES[difficulty] || STYLES.MEDIUM;
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold ${style}`}
    >
      {difficulty}
    </span>
  );
};

export default DifficultyBadge;
