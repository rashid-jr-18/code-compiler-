'use client';

import { useEffect, useRef, useState, useCallback } from 'react';

interface UseSessionRecordingOptions {
  sessionId: string;
  learnerId: string;
  webcamStream: MediaStream | null;
  enabled: boolean;
  onPickingScreenChange?: (picking: boolean) => void;
}

export function useSessionRecording({
  sessionId,
  learnerId,
  webcamStream,
  enabled,
  onPickingScreenChange,
}: UseSessionRecordingOptions) {
  const [isRecordingWebcam, setIsRecordingWebcam] = useState(false);
  const [isRecordingScreen, setIsRecordingScreen] = useState(false);

  const webcamRecorderRef = useRef<MediaRecorder | null>(null);
  const screenRecorderRef = useRef<MediaRecorder | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);

  const uploadChunk = useCallback(
    async (kind: 'webcam' | 'screen', blob: Blob) => {
      if (!blob || blob.size === 0) return;
      try {
        const fd = new FormData();
        fd.append('sessionId', sessionId);
        fd.append('kind', kind);
        fd.append('chunk', blob, `${sessionId}_${kind}.webm`);

        await fetch('/compiler/api/proctoring/recording', {
          method: 'POST',
          headers: {
            'x-user-id': learnerId,
          },
          body: fd,
        });
      } catch (err) {
        console.warn(`[Recording] Failed to upload ${kind} chunk:`, err);
      }
    },
    [sessionId, learnerId]
  );

  const stopRecording = useCallback(() => {
    if (webcamRecorderRef.current && webcamRecorderRef.current.state !== 'inactive') {
      webcamRecorderRef.current.stop();
    }
    webcamRecorderRef.current = null;
    setIsRecordingWebcam(false);

    if (screenRecorderRef.current && screenRecorderRef.current.state !== 'inactive') {
      screenRecorderRef.current.stop();
    }
    screenRecorderRef.current = null;

    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    setIsRecordingScreen(false);
  }, []);

  // Start Webcam Recording when webcamStream is ready
  useEffect(() => {
    if (!enabled || !webcamStream || typeof MediaRecorder === 'undefined') return;

    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
      ? 'video/webm;codecs=vp8'
      : 'video/webm';

    try {
      const recorder = new MediaRecorder(webcamStream, {
        mimeType,
        videoBitsPerSecond: 250_000,
      });
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          uploadChunk('webcam', e.data);
        }
      };
      recorder.start(15_000);
      webcamRecorderRef.current = recorder;
      setIsRecordingWebcam(true);
    } catch (err) {
      console.warn('[Recording] Webcam MediaRecorder error:', err);
    }

    return () => {
      if (webcamRecorderRef.current && webcamRecorderRef.current.state !== 'inactive') {
        webcamRecorderRef.current.stop();
      }
      webcamRecorderRef.current = null;
      setIsRecordingWebcam(false);
    };
  }, [enabled, webcamStream, uploadChunk]);

  // Start Exam Screen Recording when proctoring begins
  useEffect(() => {
    if (!enabled || typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
      return;
    }

    let cancelled = false;
    onPickingScreenChange?.(true);

    navigator.mediaDevices
      .getDisplayMedia({ video: true, audio: false })
      .then((displayStream) => {
        setTimeout(() => onPickingScreenChange?.(false), 1200);
        if (cancelled) {
          displayStream.getTracks().forEach((t) => t.stop());
          return;
        }
        screenStreamRef.current = displayStream;

        const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
          ? 'video/webm;codecs=vp8'
          : 'video/webm';

        const recorder = new MediaRecorder(displayStream, {
          mimeType,
          videoBitsPerSecond: 350_000,
        });
        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) {
            uploadChunk('screen', e.data);
          }
        };
        displayStream.getVideoTracks()[0]?.addEventListener('ended', () => {
          setIsRecordingScreen(false);
        });

        recorder.start(15_000);
        screenRecorderRef.current = recorder;
        setIsRecordingScreen(true);
      })
      .catch((err) => {
        setTimeout(() => onPickingScreenChange?.(false), 1200);
        console.warn('[Recording] Screen capture declined or unavailable:', err);
      });

    return () => {
      cancelled = true;
      if (screenRecorderRef.current && screenRecorderRef.current.state !== 'inactive') {
        screenRecorderRef.current.stop();
      }
      screenRecorderRef.current = null;
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach((t) => t.stop());
        screenStreamRef.current = null;
      }
      setIsRecordingScreen(false);
    };
  }, [enabled, uploadChunk]);

  return {
    isRecordingWebcam,
    isRecordingScreen,
    stopRecording,
  };
}
