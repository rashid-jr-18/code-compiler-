'use client';

import { useEffect, useRef, useState, useCallback } from 'react';

interface UseSessionRecordingOptions {
  sessionId: string;
  learnerId: string;
  webcamStream: MediaStream | null;
  screenStream: MediaStream | null;
  enabled: boolean;
  onScreenShareStopped?: () => void;
}

function getPreferredWebmMimeType(): string {
  const candidates = [
    'video/webm;codecs=vp8',
    'video/webm;codecs=vp9',
    'video/webm',
  ];
  for (const type of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type)) {
      return type;
    }
  }
  return 'video/webm';
}

export function useSessionRecording({
  sessionId,
  learnerId,
  webcamStream,
  screenStream,
  enabled,
  onScreenShareStopped,
}: UseSessionRecordingOptions) {
  const [isRecordingWebcam, setIsRecordingWebcam] = useState(false);
  const [isRecordingScreen, setIsRecordingScreen] = useState(false);

  const webcamRecorderRef = useRef<MediaRecorder | null>(null);
  const screenRecorderRef = useRef<MediaRecorder | null>(null);
  const webcamChunkCountRef = useRef(0);
  const screenChunkCountRef = useRef(0);

  // Serialize chunk uploads per stream so isFirstChunk=true never arrives after later chunks
  const webcamUploadChainRef = useRef<Promise<void>>(Promise.resolve());
  const screenUploadChainRef = useRef<Promise<void>>(Promise.resolve());

  // Keep latest callback in a ref so parent re-renders NEVER restart active MediaRecorders
  const onScreenShareStoppedRef = useRef(onScreenShareStopped);
  onScreenShareStoppedRef.current = onScreenShareStopped;

  const enqueueChunkUpload = useCallback(
    (kind: 'webcam' | 'screen', blob: Blob, isFirstChunk: boolean) => {
      if (!blob || blob.size === 0) return;

      const chainRef = kind === 'webcam' ? webcamUploadChainRef : screenUploadChainRef;
      chainRef.current = chainRef.current.then(async () => {
        try {
          const fd = new FormData();
          fd.append('sessionId', sessionId);
          fd.append('kind', kind);
          fd.append('isFirstChunk', String(isFirstChunk));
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
      });
    },
    [sessionId, learnerId]
  );

  const stopRecording = useCallback(() => {
    const webcamRec = webcamRecorderRef.current;
    if (webcamRec && webcamRec.state !== 'inactive') {
      try {
        webcamRec.requestData();
      } catch {}
      webcamRec.stop();
    }
    webcamRecorderRef.current = null;
    setIsRecordingWebcam(false);

    const screenRec = screenRecorderRef.current;
    if (screenRec && screenRec.state !== 'inactive') {
      screenRec.onstop = () => {
        // Stop display tracks only after final dataavailable chunk has been queued
        if (screenStream) {
          screenStream.getTracks().forEach((t) => t.stop());
        }
      };
      try {
        screenRec.requestData();
      } catch {}
      screenRec.stop();
    } else if (screenStream) {
      screenStream.getTracks().forEach((t) => t.stop());
    }
    screenRecorderRef.current = null;
    setIsRecordingScreen(false);
  }, [screenStream]);

  // Start Webcam Recording when webcamStream is ready
  useEffect(() => {
    if (!enabled || !webcamStream || typeof MediaRecorder === 'undefined') return;

    const mimeType = getPreferredWebmMimeType();

    try {
      webcamChunkCountRef.current = 0;
      const recorder = new MediaRecorder(webcamStream, {
        mimeType,
        videoBitsPerSecond: 180_000,
      });
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          const isFirst = webcamChunkCountRef.current === 0;
          webcamChunkCountRef.current += 1;
          enqueueChunkUpload('webcam', e.data, isFirst);
        }
      };
      recorder.start(3_000);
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
  }, [enabled, webcamStream, enqueueChunkUpload]);

  // Start Screen Recording from pre-approved screenStream (obtained in PreCheckModal)
  useEffect(() => {
    if (!enabled || !screenStream || typeof MediaRecorder === 'undefined') return;

    const mimeType = getPreferredWebmMimeType();
    const videoTrack = screenStream.getVideoTracks()[0];
    if (!videoTrack || videoTrack.readyState === 'ended') return;

    const handleEnded = () => {
      setIsRecordingScreen(false);
      onScreenShareStoppedRef.current?.();
    };
    videoTrack.addEventListener('ended', handleEnded);

    try {
      screenChunkCountRef.current = 0;
      const recorder = new MediaRecorder(screenStream, {
        mimeType,
        videoBitsPerSecond: 250_000,
      });
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          const isFirst = screenChunkCountRef.current === 0;
          screenChunkCountRef.current += 1;
          enqueueChunkUpload('screen', e.data, isFirst);
        }
      };
      recorder.start(3_000);
      screenRecorderRef.current = recorder;
      setIsRecordingScreen(true);
    } catch (err) {
      console.warn('[Recording] Screen MediaRecorder error:', err);
    }

    return () => {
      videoTrack.removeEventListener('ended', handleEnded);
      if (screenRecorderRef.current && screenRecorderRef.current.state !== 'inactive') {
        screenRecorderRef.current.stop();
      }
      screenRecorderRef.current = null;
      setIsRecordingScreen(false);
    };
  }, [enabled, screenStream, enqueueChunkUpload]);

  return {
    isRecordingWebcam,
    isRecordingScreen,
    stopRecording,
  };
}
