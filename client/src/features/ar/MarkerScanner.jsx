import { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, ScanLine, StopCircle } from 'lucide-react';
import api from '../../services/api';

const MarkerScanner = ({ gameId, question, encounter, onRecognized }) => {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const controllerRef = useRef(null);
  const activeRef = useRef(false);
  const startingRef = useRef(false);
  const submittingRef = useRef(false);

  const [scanning, setScanning] = useState(false);
  const [status, setStatus] = useState(
    encounter?.status === 'MARKER_VALIDATED' ? 'RECOGNIZED' : 'IDLE'
  );
  const [message, setMessage] = useState('');

  const stopScanner = async () => {
    activeRef.current = false;
    setScanning(false);

    const controller = controllerRef.current;
    controllerRef.current = null;
    if (controller && typeof controller.stopProcessVideo === 'function') {
      try {
        controller.stopProcessVideo();
      } catch {
        // Ignore stop errors during cleanup
      }
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  useEffect(() => {
    return () => {
      stopScanner();
    };
  }, []);

  const handleMarkerVerification = async () => {
    if (submittingRef.current || !encounter?.id || !encounter?.markerAuthToken) return;
    submittingRef.current = true;
    setStatus('VERIFYING');
    setMessage('Marker detected! Verifying with server...');

    try {
      const { data } = await api.post(`/ar/${gameId}/recognize`, {
        markerAuthToken: encounter.markerAuthToken,
        encounterId: encounter.id,
      });

      if (data.recognized && data.encounter) {
        setStatus('RECOGNIZED');
        setMessage(data.message);
        await stopScanner();
        onRecognized(data.encounter);
      } else {
        setStatus('REJECTED');
        setMessage(data.message || 'Marker rejected by server.');
      }
    } catch (err) {
      setStatus('REJECTED');
      setMessage(
        err.response?.data?.message || 'Marker recognition rejected by server.'
      );
    } finally {
      submittingRef.current = false;
    }
  };

  const startScanner = async () => {
    if (startingRef.current || activeRef.current) {
      return;
    }
    if (!question?.marker?.mindTargetPath) {
      setStatus('ERROR');
      setMessage('No MindAR target file is configured for this clue.');
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setStatus('CAMERA_UNAVAILABLE');
      setMessage('Camera access is unavailable in this browser or non-HTTPS context.');
      return;
    }

    startingRef.current = true;
    await stopScanner();
    setStatus('INITIALIZING');
    setMessage('Requesting camera permission and initializing MindAR scanner...');

    try {
      const targetUrl = question.marker.mindTargetPath;
      const targetProbe = await fetch(targetUrl, { method: 'GET' });
      const contentType = targetProbe.headers.get('content-type') || '';
      if (!targetProbe.ok || contentType.includes('text/html')) {
        throw new Error(`Missing or invalid MindAR target file (${targetUrl})`);
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;

      const video = videoRef.current;
      if (!video) {
        await stopScanner();
        return;
      }

      video.srcObject = stream;
      await new Promise((resolve) => {
        video.onloadedmetadata = () => resolve();
      });
      await video.play();

      const expectedTargetIndex = Number.isInteger(question?.marker?.targetIndex)
        ? question.marker.targetIndex
        : 0;

      const { Controller } = await import('mind-ar/dist/mindar-image.prod.js');
      const controller = new Controller({
        inputWidth: video.videoWidth || 640,
        inputHeight: video.videoHeight || 480,
        onUpdate: (data) => {
          if (!activeRef.current) return;
          if (
            data.type === 'updateMatrix' &&
            data.worldMatrix &&
            data.targetIndex === expectedTargetIndex
          ) {
            handleMarkerVerification();
          }
        },
      });

      controllerRef.current = controller;
      activeRef.current = true;

      await controller.addImageTargets(targetUrl);
      if (!activeRef.current) {
        await stopScanner();
        return;
      }

      controller.processVideo(video);
      setScanning(true);
      setStatus('SCANNING');
      setMessage('Point your camera at the physical clue marker.');
    } catch (err) {
      await stopScanner();
      const msg = err?.message || '';
      if (/permission|NotAllowedError/i.test(msg)) {
        setStatus('PERMISSION_REQUIRED');
        setMessage('Camera permission is required to scan AR markers.');
      } else {
        setStatus('ERROR');
        setMessage(
          `Unable to start MindAR scanner (${msg || 'check target asset and camera access'}).`
        );
      }
    } finally {
      startingRef.current = false;
    }
  };

  const isRecognized = encounter?.status === 'MARKER_VALIDATED';
  const missingScanToken =
    encounter?.status === 'GPS_VALIDATED' && !encounter?.markerAuthToken;

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <ScanLine className="h-4 w-4 text-teal-700" />
          <h3 className="text-sm font-semibold text-slate-900">
            Step 2 · MindAR Marker Recognition
          </h3>
        </div>

        {isRecognized ? (
          <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Marker Recognized
          </span>
        ) : scanning ? (
          <button
            type="button"
            onClick={stopScanner}
            className="inline-flex items-center gap-1.5 rounded-md border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-800 hover:bg-rose-100"
          >
            <StopCircle className="h-3.5 w-3.5" />
            Stop Camera
          </button>
        ) : (
          <button
            type="button"
            disabled={status === 'INITIALIZING' || !encounter || missingScanToken}
            onClick={startScanner}
            className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Camera className="h-3.5 w-3.5" />
            {status === 'INITIALIZING' ? 'Initializing...' : 'Open AR Scanner'}
          </button>
        )}
      </div>

      {!encounter && (
        <p className="mt-2 text-xs text-slate-500">
          Validate your GPS location first to unlock the AR scanner.
        </p>
      )}

      {missingScanToken && (
        <p className="mt-2 text-xs text-amber-800">
          Session refreshed — re-validate GPS above to obtain a fresh AR scan token.
        </p>
      )}

      {message && (
        <div
          className={`mt-3 rounded-md border px-3 py-2 text-xs ${
            isRecognized || status === 'RECOGNIZED'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : status === 'SCANNING' || status === 'INITIALIZING' || status === 'VERIFYING'
                ? 'border-sky-200 bg-sky-50 text-sky-900'
                : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {message}
        </div>
      )}

      <div
        className={`mt-3 overflow-hidden rounded-md border border-slate-200 bg-slate-950 ${
          scanning ? 'h-64 w-full' : 'hidden'
        }`}
      >
        <video
          ref={videoRef}
          playsInline
          muted
          className="h-full w-full object-cover"
        />
      </div>
    </div>
  );
};

export default MarkerScanner;
