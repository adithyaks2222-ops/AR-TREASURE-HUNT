import { useState } from 'react';

const formatDateInput = (isoValue) => {
  if (!isoValue) return '';
  const date = new Date(isoValue);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
};

const GameForm = ({
  initialValues = {},
  mode = 'create',
  gameStatus = 'DRAFT',
  submitting = false,
  serverError = '',
  onSubmit,
  onCancel,
}) => {
  const isRegistrationEdit = mode === 'edit' && gameStatus === 'REGISTRATION';

  const [form, setForm] = useState({
    name: initialValues.name || '',
    description: initialValues.description || '',
    gameDate: formatDateInput(initialValues.gameDate),
    startTime: initialValues.startTime || '09:00',
    registrationDeadline: formatDateInput(initialValues.registrationDeadline),
    maxTeams: initialValues.maxTeams ?? 10,
    maxPlayersPerTeam: initialValues.maxPlayersPerTeam ?? 5,
    questionsPerTeam: initialValues.questionsPerTeam ?? 5,
    duration: initialValues.duration ?? 60,
    status: initialValues.status || 'DRAFT',
  });

  const [validationError, setValidationError] = useState('');

  const handleChange = (field) => (e) => {
    setForm((prev) => ({ ...prev, [field]: e.target.value }));
  };

  const validate = () => {
    if (!form.name.trim()) return 'Game name is required.';
    if (!form.gameDate) return 'Game date is required.';
    if (!form.registrationDeadline) return 'Registration deadline is required.';

    const gDate = new Date(form.gameDate);
    const rDate = new Date(form.registrationDeadline);
    if (Number.isNaN(gDate.getTime()) || Number.isNaN(rDate.getTime())) {
      return 'Game date and registration deadline must be valid dates.';
    }
    if (rDate.getTime() > gDate.getTime()) {
      return 'Registration deadline cannot be later than the scheduled game date.';
    }
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(form.startTime.trim())) {
      return 'Start time must be a valid 24-hour time (HH:MM).';
    }

    const intFields = [
      ['maxTeams', 'Maximum teams'],
      ['maxPlayersPerTeam', 'Maximum players per team'],
      ['questionsPerTeam', 'Questions per team'],
      ['duration', 'Duration'],
    ];

    for (const [key, label] of intFields) {
      const val = Number(form[key]);
      if (!Number.isInteger(val) || val < 1) {
        return `${label} must be a positive integer.`;
      }
    }

    return '';
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const err = validate();
    if (err) {
      setValidationError(err);
      return;
    }
    setValidationError('');

    if (isRegistrationEdit) {
      onSubmit({
        name: form.name.trim(),
        description: form.description.trim(),
        registrationDeadline: form.registrationDeadline,
        maxTeams: Number(form.maxTeams),
        duration: Number(form.duration),
      });
      return;
    }

    const payload = {
      name: form.name.trim(),
      description: form.description.trim(),
      gameDate: form.gameDate,
      startTime: form.startTime.trim(),
      registrationDeadline: form.registrationDeadline,
      maxTeams: Number(form.maxTeams),
      maxPlayersPerTeam: Number(form.maxPlayersPerTeam),
      questionsPerTeam: Number(form.questionsPerTeam),
      duration: Number(form.duration),
    };

    if (mode === 'create') {
      payload.status = form.status;
    }

    onSubmit(payload);
  };

  const displayError = validationError || serverError;

  return (
    <form onSubmit={handleSubmit} className="space-y-5" noValidate>
      {displayError && (
        <div
          role="alert"
          className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          {displayError}
        </div>
      )}

      {isRegistrationEdit && (
        <div className="rounded-md border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-800">
          Registration is open. Core schedule, team size, and question count are locked to protect
          existing registrations.
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label htmlFor="game-name" className="block text-sm font-medium text-slate-700">
            Game Name
          </label>
          <input
            id="game-name"
            type="text"
            value={form.name}
            onChange={handleChange('name')}
            placeholder="Spring Campus Expedition"
            className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
          />
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="game-description" className="block text-sm font-medium text-slate-700">
            Description
          </label>
          <textarea
            id="game-description"
            rows={3}
            value={form.description}
            onChange={handleChange('description')}
            placeholder="Brief overview of the hunt area and rules..."
            className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
          />
        </div>

        <div>
          <label htmlFor="game-date" className="block text-sm font-medium text-slate-700">
            Game Date
          </label>
          <input
            id="game-date"
            type="date"
            disabled={isRegistrationEdit}
            value={form.gameDate}
            onChange={handleChange('gameDate')}
            className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100 disabled:text-slate-500 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
          />
        </div>

        <div>
          <label htmlFor="game-start-time" className="block text-sm font-medium text-slate-700">
            Start Time (24h)
          </label>
          <input
            id="game-start-time"
            type="time"
            disabled={isRegistrationEdit}
            value={form.startTime}
            onChange={handleChange('startTime')}
            className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100 disabled:text-slate-500 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
          />
        </div>

        <div>
          <label htmlFor="game-deadline" className="block text-sm font-medium text-slate-700">
            Registration Deadline
          </label>
          <input
            id="game-deadline"
            type="date"
            value={form.registrationDeadline}
            onChange={handleChange('registrationDeadline')}
            className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
          />
        </div>

        <div>
          <label htmlFor="game-duration" className="block text-sm font-medium text-slate-700">
            Duration (minutes)
          </label>
          <input
            id="game-duration"
            type="number"
            min={1}
            value={form.duration}
            onChange={handleChange('duration')}
            className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
          />
        </div>

        <div>
          <label htmlFor="game-max-teams" className="block text-sm font-medium text-slate-700">
            Maximum Teams
          </label>
          <input
            id="game-max-teams"
            type="number"
            min={1}
            value={form.maxTeams}
            onChange={handleChange('maxTeams')}
            className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
          />
        </div>

        <div>
          <label htmlFor="game-max-players" className="block text-sm font-medium text-slate-700">
            Max Players Per Team
          </label>
          <input
            id="game-max-players"
            type="number"
            min={1}
            disabled={isRegistrationEdit}
            value={form.maxPlayersPerTeam}
            onChange={handleChange('maxPlayersPerTeam')}
            className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100 disabled:text-slate-500 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
          />
        </div>

        <div>
          <label htmlFor="game-questions" className="block text-sm font-medium text-slate-700">
            Questions Per Team
          </label>
          <input
            id="game-questions"
            type="number"
            min={1}
            disabled={isRegistrationEdit}
            value={form.questionsPerTeam}
            onChange={handleChange('questionsPerTeam')}
            className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100 disabled:text-slate-500 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
          />
        </div>

        {mode === 'create' && (
          <div>
            <label htmlFor="game-status" className="block text-sm font-medium text-slate-700">
              Initial Status
            </label>
            <select
              id="game-status"
              value={form.status}
              onChange={handleChange('status')}
              className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
            >
              <option value="DRAFT">DRAFT</option>
              <option value="REGISTRATION">REGISTRATION</option>
            </select>
          </div>
        )}
      </div>

      <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={submitting}
          className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting
            ? mode === 'create'
              ? 'Creating Game...'
              : 'Saving Changes...'
            : mode === 'create'
              ? 'Create Game'
              : 'Save Changes'}
        </button>
      </div>
    </form>
  );
};

export default GameForm;
