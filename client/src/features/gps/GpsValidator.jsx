import { useState } from 'react';
import { CheckCircle2, LocateFixed, MapPin, Navigation } from 'lucide-react';
import api from '../../services/api';

const GpsValidator = ({ gameId, question, encounter, onValidated }) => {
  const [status, setStatus] = useState(encounter ? 'VALIDATED' : 'IDLE');
  const [message, setMessage] = useState('');
  const [telemetry, setTelemetry] = useState(null);

  const handleValidateGps = () => {
    if (!navigator.geolocation) {
      setStatus('UNAVAILABLE');
      setMessage('Browser geolocation is unavailable on this device.');
      return;
    }

    setStatus('ACQUIRING');
    setMessage('Requesting GPS permission and acquiring high-accuracy coordinates...');

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const { latitude, longitude, accuracy } = position.coords;
        setStatus('VALIDATING');
        setMessage('Verifying your proximity with the server...');
        try {
          const { data } = await api.post(`/gps/${gameId}/validate`, {
            latitude,
            longitude,
            accuracy,
            timestamp: new Date(position.timestamp).toISOString(),
            questionId: question.id,
          });

          setTelemetry({
            distanceMeters: data.distanceMeters,
            allowedRadiusMeters: data.allowedRadiusMeters,
            accuracyMeters: data.accuracyMeters,
            maximumAccuracyMeters: data.maximumAccuracyMeters,
          });

          if (data.valid && data.encounter) {
            setStatus('VALIDATED');
            setMessage(data.message);
            onValidated(data.encounter);
          } else {
            setStatus(data.reason || 'REJECTED');
            setMessage(data.message || 'Location validation failed.');
          }
        } catch (err) {
          setStatus('ERROR');
          setMessage(
            err.response?.data?.message || 'Unable to validate GPS location with server.'
          );
        }
      },
      (geoErr) => {
        if (geoErr.code === geoErr.PERMISSION_DENIED) {
          setStatus('PERMISSION_REQUIRED');
          setMessage('GPS permission is required. Please allow location access and retry.');
        } else {
          setStatus('UNAVAILABLE');
          setMessage(geoErr.message || 'Unable to acquire GPS signal.');
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      }
    );
  };

  const isValidated = encounter && ['GPS_VALIDATED', 'MARKER_VALIDATED'].includes(encounter.status);
  const needsTokenRevalidation =
    encounter?.status === 'GPS_VALIDATED' && !encounter?.markerAuthToken;

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <MapPin className="h-4 w-4 text-teal-700" />
          <h3 className="text-sm font-semibold text-slate-900">Step 1 · GPS Proximity Check</h3>
        </div>
        {isValidated && !needsTokenRevalidation ? (
          <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800 border border-emerald-200">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Location Validated
          </span>
        ) : (
          <button
            type="button"
            disabled={status === 'ACQUIRING' || status === 'VALIDATING'}
            onClick={handleValidateGps}
            className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-60"
          >
            <LocateFixed className="h-3.5 w-3.5" />
            {status === 'ACQUIRING'
              ? 'Acquiring GPS...'
              : status === 'VALIDATING'
                ? 'Validating...'
                : needsTokenRevalidation
                  ? 'Re-validate My Location'
                  : 'Validate My Location'}
          </button>
        )}
      </div>

      {needsTokenRevalidation && !message && (
        <p className="mt-2 text-xs text-amber-800">
          GPS was validated prior to refresh. Re-validate your location to issue a fresh AR scan token.
        </p>
      )}

      {question?.location && (
        <p className="mt-2 text-xs text-slate-600">
          Target zone: <strong className="text-slate-800">{question.location.name}</strong> ·
          Radius: {question.location.allowedRadiusMeters}m · Max accuracy:{' '}
          {question.location.maximumAccuracyMeters}m
        </p>
      )}

      {message && (
        <div
          className={`mt-3 flex items-start gap-2 rounded-md border px-3 py-2 text-xs ${
            isValidated || status === 'VALIDATED'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : status === 'ACQUIRING' || status === 'VALIDATING'
                ? 'border-sky-200 bg-sky-50 text-sky-900'
                : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <Navigation className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {telemetry && (
        <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-slate-500">
          {telemetry.distanceMeters !== null && (
            <span>Distance: {telemetry.distanceMeters}m</span>
          )}
          {telemetry.accuracyMeters !== null && (
            <span>Accuracy: ±{telemetry.accuracyMeters}m</span>
          )}
        </div>
      )}
    </div>
  );
};

export default GpsValidator;
