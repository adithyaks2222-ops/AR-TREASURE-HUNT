import { useState } from 'react';
import ProgressionEditor from './ProgressionEditor';

const QuestionForm = ({
  initialValues = {},
  mode = 'create',
  references = { markers: [], locations: [], questions: [] },
  submitting = false,
  serverError = '',
  onSubmit,
  onCancel,
}) => {
  const [form, setForm] = useState({
    title: initialValues.title || '',
    questionText: initialValues.questionText || '',
    correctAnswer: '',
    difficulty: initialValues.difficulty || 'MEDIUM',
    status: initialValues.status || 'ACTIVE',
    markerId: initialValues.marker?.id || '',
    locationMode: initialValues.location?.id ? 'existing' : 'coordinates',
    locationId: initialValues.location?.id || '',
    locationName: initialValues.location?.name || '',
    latitude: initialValues.location?.latitude ?? '',
    longitude: initialValues.location?.longitude ?? '',
    allowedRadiusMeters: initialValues.location?.allowedRadiusMeters ?? 25,
    nextQuestion: initialValues.nextQuestion?.id || initialValues.nextQuestion || '',
  });

  const [validationError, setValidationError] = useState('');

  const handleChange = (field) => (e) => {
    setForm((prev) => ({ ...prev, [field]: e.target.value }));
  };

  const validate = () => {
    if (!form.title.trim()) return 'Question title is required.';
    if (!form.questionText.trim()) return 'Question text is required.';
    if (mode === 'create' && !form.correctAnswer.trim()) {
      return 'Correct answer is required.';
    }
    if (!form.markerId) return 'An AR marker reference is required.';

    if (form.locationMode === 'existing') {
      if (!form.locationId) return 'Please select a location.';
    } else {
      const lat = Number(form.latitude);
      const lng = Number(form.longitude);
      const rad = Number(form.allowedRadiusMeters);
      if (form.latitude === '' || Number.isNaN(lat) || lat < -90 || lat > 90) {
        return 'Latitude must be between -90 and 90.';
      }
      if (form.longitude === '' || Number.isNaN(lng) || lng < -180 || lng > 180) {
        return 'Longitude must be between -180 and 180.';
      }
      if (Number.isNaN(rad) || rad < 1 || rad > 10000) {
        return 'GPS radius must be between 1 and 10000 metres.';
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

    const payload = {
      title: form.title.trim(),
      questionText: form.questionText.trim(),
      difficulty: form.difficulty,
      markerId: form.markerId,
      nextQuestion: form.nextQuestion || null,
    };

    if (mode === 'create') {
      payload.status = form.status;
      payload.correctAnswer = form.correctAnswer.trim();
    } else if (form.correctAnswer.trim()) {
      payload.correctAnswer = form.correctAnswer.trim();
    }

    if (form.locationMode === 'existing') {
      payload.locationId = form.locationId;
    } else {
      payload.locationName = form.locationName.trim();
      payload.latitude = Number(form.latitude);
      payload.longitude = Number(form.longitude);
      payload.allowedRadiusMeters = Number(form.allowedRadiusMeters);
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

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label htmlFor="q-title" className="block text-sm font-medium text-slate-700">
            Question Title
          </label>
          <input
            id="q-title"
            type="text"
            value={form.title}
            onChange={handleChange('title')}
            placeholder="Sundial Courtyard Clue"
            className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
          />
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="q-text" className="block text-sm font-medium text-slate-700">
            Question Text
          </label>
          <textarea
            id="q-text"
            rows={3}
            value={form.questionText}
            onChange={handleChange('questionText')}
            placeholder="Find the bronze plaque near the sundial..."
            className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
          />
        </div>

        <div>
          <label htmlFor="q-answer" className="block text-sm font-medium text-slate-700">
            Correct Answer {mode === 'edit' && '(leave blank to keep existing)'}
          </label>
          <input
            id="q-answer"
            type="text"
            value={form.correctAnswer}
            onChange={handleChange('correctAnswer')}
            placeholder={mode === 'edit' ? 'Enter new answer to replace' : 'Expected answer'}
            className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
          />
        </div>

        <div>
          <label htmlFor="q-difficulty" className="block text-sm font-medium text-slate-700">
            Difficulty
          </label>
          <select
            id="q-difficulty"
            value={form.difficulty}
            onChange={handleChange('difficulty')}
            className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
          >
            <option value="EASY">EASY</option>
            <option value="MEDIUM">MEDIUM</option>
            <option value="HARD">HARD</option>
          </select>
        </div>

        <div>
          <label htmlFor="q-marker" className="block text-sm font-medium text-slate-700">
            AR Marker Reference
          </label>
          <select
            id="q-marker"
            value={form.markerId}
            onChange={handleChange('markerId')}
            className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
          >
            <option value="">Select an active marker</option>
            {references.markers.map((m) => (
              <option
                key={m.id}
                value={m.id}
                disabled={m.inUseInGame && m.id !== initialValues.marker?.id}
              >
                {m.name} ({m.identifier})
                {m.inUseInGame && m.id !== initialValues.marker?.id ? ' — In use' : ''}
              </option>
            ))}
          </select>
        </div>

        {mode === 'create' && (
          <div>
            <label htmlFor="q-status" className="block text-sm font-medium text-slate-700">
              Status
            </label>
            <select
              id="q-status"
              value={form.status}
              onChange={handleChange('status')}
              className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
            >
              <option value="ACTIVE">ACTIVE</option>
              <option value="INACTIVE">INACTIVE</option>
            </select>
          </div>
        )}

        <div className="sm:col-span-2 border-t border-slate-200 pt-4">
          <div className="flex items-center gap-4 text-sm">
            <span className="font-medium text-slate-700">GPS Location Source:</span>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="radio"
                name="locationMode"
                checked={form.locationMode === 'coordinates'}
                onChange={() => setForm((p) => ({ ...p, locationMode: 'coordinates' }))}
              />
              Enter Coordinates
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="radio"
                name="locationMode"
                checked={form.locationMode === 'existing'}
                onChange={() => setForm((p) => ({ ...p, locationMode: 'existing' }))}
              />
              Existing Location
            </label>
          </div>
        </div>

        {form.locationMode === 'existing' ? (
          <div className="sm:col-span-2">
            <label htmlFor="q-location" className="block text-sm font-medium text-slate-700">
              Existing Location
            </label>
            <select
              id="q-location"
              value={form.locationId}
              onChange={handleChange('locationId')}
              className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
            >
              <option value="">Select a location</option>
              {references.locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} ({l.latitude}, {l.longitude} · {l.allowedRadiusMeters}m)
                </option>
              ))}
            </select>
          </div>
        ) : (
          <>
            <div>
              <label htmlFor="q-loc-name" className="block text-sm font-medium text-slate-700">
                Location Name
              </label>
              <input
                id="q-loc-name"
                type="text"
                value={form.locationName}
                onChange={handleChange('locationName')}
                placeholder="Main Courtyard"
                className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>

            <div>
              <label htmlFor="q-radius" className="block text-sm font-medium text-slate-700">
                GPS Radius (metres)
              </label>
              <input
                id="q-radius"
                type="number"
                min={1}
                max={10000}
                value={form.allowedRadiusMeters}
                onChange={handleChange('allowedRadiusMeters')}
                className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>

            <div>
              <label htmlFor="q-lat" className="block text-sm font-medium text-slate-700">
                Latitude (-90 to 90)
              </label>
              <input
                id="q-lat"
                type="number"
                step="any"
                value={form.latitude}
                onChange={handleChange('latitude')}
                placeholder="12.9716"
                className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>

            <div>
              <label htmlFor="q-lng" className="block text-sm font-medium text-slate-700">
                Longitude (-180 to 180)
              </label>
              <input
                id="q-lng"
                type="number"
                step="any"
                value={form.longitude}
                onChange={handleChange('longitude')}
                placeholder="77.5946"
                className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>
          </>
        )}

        <div className="sm:col-span-2">
          <ProgressionEditor
            value={form.nextQuestion}
            onChange={(val) => setForm((p) => ({ ...p, nextQuestion: val || '' }))}
            questions={references.questions}
            currentQuestionId={initialValues.id || null}
          />
        </div>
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
            ? 'Saving...'
            : mode === 'create'
              ? 'Create Question'
              : 'Save Changes'}
        </button>
      </div>
    </form>
  );
};

export default QuestionForm;
