import { useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import api from '../../services/api';

const CapturePanel = ({ gameId, encounter, onCaptured }) => {
  const requestIdRef = useRef(null);
  const [capturing, setCapturing] = useState(false);
  const [feedback, setFeedback] = useState(null);

  if (!encounter || encounter.status !== 'MARKER_VALIDATED') {
    return null;
  }

  const handleCapture = async () => {
    if (capturing) return;
    if (!requestIdRef.current) {
      requestIdRef.current =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `cap-${Date.now()}`;
    }
    setCapturing(true);
    setFeedback(null);
    try {
      const { data } = await api.post(`/capture/${gameId}`, {
        encounterId: encounter.id,
        captureRequestId: requestIdRef.current,
      });
      setFeedback({ type: 'success', text: data.message });
      onCaptured(data);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Capture rejected by server.',
      });
    } finally {
      setCapturing(false);
    }
  };

  return (
    <div className="rounded-lg border border-teal-200 bg-teal-50/60 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Step 3 · Capture {encounter.animal?.name || 'Team Animal'}
          </h3>
          <p className="mt-0.5 text-xs text-slate-600">
            Confirm capture to advance your entire team to the next clue.
          </p>
        </div>
        <button
          type="button"
          disabled={capturing}
          onClick={handleCapture}
          className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Sparkles className="h-4 w-4" />
          {capturing ? 'Capturing...' : 'Capture Animal'}
        </button>
      </div>

      {feedback && (
        <div
          className={`mt-3 rounded-md border px-3 py-2 text-xs ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {feedback.text}
        </div>
      )}
    </div>
  );
};

export default CapturePanel;
