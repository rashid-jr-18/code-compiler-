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

  const uploadChunk = useCallback(
    async (kind: 'webcam' | 'screen', blob: Blob, isFirstChunk: boolean) => {
      if (!blob || blob.size === 0) return;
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

    if (screenStream) {
      screenStream.getTracks().forEach((t) => t.stop());
    }
    setIsRecordingScreen(false);
  }, [screenStream]);

  // Start Webcam Recording when webcamStream is ready
  useEffect(() => {
    if (!enabled || !webcamStream || typeof MediaRecorder === 'undefined') return;

    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
      ? 'video/webm;codecs=vp8'
      : 'video/webm';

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
          uploadChunk('webcam', e.data, isFirst);
        }
      };
      recorder.start(5_000);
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

  // Start Screen Recording from pre-approved screenStream (obtained in PreCheckModal)
  useEffect(() => {
    if (!enabled || !screenStream || typeof MediaRecorder === 'undefined') return;

    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
      ? 'video/webm;codecs=vp8'
      : 'video/webm';

    const videoTrack = screenStream.getVideoTracks()[0];
    const handleEnded = () => {
      setIsRecordingScreen(false);
      onScreenShareStopped?.();
    };
    videoTrack?.addEventListener('ended', handleEnded);

    try {
      screenChunkCountRef.current = 0;
      const recorder = new MediaRecorder(screenStream, {
        mimeType,
        videoBitsPerSecond: 200_000,
      });
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          const isFirst = screenChunkCountRef.current === 0;
          screenChunkCountRef.current += 1;
          uploadChunk('screen', e.data, isFirst);
        }
      };
      recorder.start(5_000);
      screenRecorderRef.current = recorder;
      setIsRecordingScreen(true);
    } catch (err) {
      console.warn('[Recording] Screen MediaRecorder error:', err);
    }

    return () => {
      videoTrack?.removeEventListener('ended', handleEnded);
      if (screenRecorderRef.current && screenRecorderRef.current.state !== 'inactive') {
        screenRecorderRef.current.stop();
      }
      screenRecorderRef.current = null;
      setIsRecordingScreen(false);
    };
  }, [enabled, screenStream, uploadChunk, onScreenShareStopped]);

  return {
    isRecordingWebcam,
    isRecordingScreen,
    stopRecording,
  };
}
