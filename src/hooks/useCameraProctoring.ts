'use client';

import { useState, useRef, useCallback, useEffect } from 'react';

interface UseCameraProctoringOptions {
  assignmentId: string;
  learnerId: string;
  enabled: boolean;
  snapshotIntervalSeconds?: number;
  enableAttentionMonitoring?: boolean;
  onSnapshotTaken?: (evidenceUrl?: string) => void;
}

export function useCameraProctoring({
  assignmentId,
  learnerId,
  enabled,
  snapshotIntervalSeconds = 30,
  enableAttentionMonitoring = true,
  onSnapshotTaken
}: UseCameraProctoringOptions) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [hasPermission, setHasPermission] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  // Acquire camera stream
  const startCamera = useCallback(async (): Promise<boolean> => {
    try {
      setCameraError(null);

      // Check for Secure Context (HTTPS or localhost)
      const isSecure = typeof window !== 'undefined' && (
        window.isSecureContext ||
        window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1'
      );

      if (!isSecure && (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia)) {
        throw new Error(
          'INSECURE_HTTP: Browsers require HTTPS (or localhost) to grant camera access. If you are testing over an HTTP IP address, please see the quick instructions below to allow camera testing.'
        );
      }

      let stream: MediaStream | null = null;

      // Standard modern API
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 640 },
            height: { ideal: 480 },
            facingMode: 'user'
          },
          audio: false // Privacy: audio is strictly excluded
        });
      } else {
        // Fallback for older browser APIs
        const legacyGetUserMedia =
          (navigator as any).getUserMedia ||
          (navigator as any).webkitGetUserMedia ||
          (navigator as any).mozGetUserMedia ||
          (navigator as any).msGetUserMedia;

        if (legacyGetUserMedia) {
          stream = await new Promise<MediaStream>((resolve, reject) => {
            legacyGetUserMedia.call(
              navigator,
              { video: true, audio: false },
              resolve,
              reject
            );
          });
        } else {
          throw new Error('Camera access is not supported by your browser.');
        }
      }

      if (!stream) {
        throw new Error('Unable to start camera stream.');
      }

      streamRef.current = stream;
      setStream(stream);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(e => console.warn('[Proctoring] Video play warning:', e));
      }
      setIsStreaming(true);
      setHasPermission(true);
      return true;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to access camera';
      setCameraError(msg);
      setIsStreaming(false);
      setHasPermission(false);
      return false;
    }
  }, []);

  // Ensure persistent video element always stays bound to the active MediaStream
  useEffect(() => {
    if (videoRef.current && stream) {
      if (videoRef.current.srcObject !== stream) {
        videoRef.current.srcObject = stream;
      }
      videoRef.current.play().catch(e => console.warn('[Proctoring] Stream sync play warning:', e));
    }
  }, [stream]);

  // Stop camera stream
  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    setStream(null);
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsStreaming(false);
  }, []);

  // Capture current frame as low-bandwidth JPEG Base64
  const captureFrame = useCallback((): string | null => {
    if (!videoRef.current || !streamRef.current) return null;
    try {
      const video = videoRef.current;
      if (!video.srcObject && streamRef.current) {
        video.srcObject = streamRef.current;
        video.play().catch(() => {});
      }
      if (video.videoWidth === 0 || video.videoHeight === 0) {
        console.warn('[Proctoring] captureFrame skipped: video dimensions are 0x0');
        return null;
      }

      const canvas = document.createElement('canvas');
      canvas.width = 480;
      canvas.height = 360;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      // High-efficiency JPEG at 0.6 quality gives crisp evidence at ~20-25KB
      return canvas.toDataURL('image/jpeg', 0.6);
    } catch (err) {
      console.warn('[Proctoring] Failed to capture frame:', err);
      return null;
    }
  }, []);

  // Periodic heartbeat snapshot capture + optional browser-native AI face/attention check
  useEffect(() => {
    if (!enabled || !isStreaming || snapshotIntervalSeconds <= 0) return;

    const intervalMs = Math.max(5, snapshotIntervalSeconds) * 1000;
    const intervalTimer = setInterval(async () => {
      const frameBase64 = captureFrame();
      if (!frameBase64) return;

      let eventType: 'PERIODIC_SNAPSHOT' | 'NO_FACE_DETECTED' | 'MULTIPLE_FACES' | 'LOOKING_AWAY' = 'PERIODIC_SNAPSHOT';
      let severity: 'INFO' | 'WARNING' = 'INFO';
      let notes = 'Automated periodic heartbeat verification frame';

      if (enableAttentionMonitoring && typeof window !== 'undefined' && 'FaceDetector' in window && videoRef.current) {
        try {
          const video = videoRef.current;
          if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
            const FaceDetectorCtor = (window as unknown as {
              FaceDetector: new (opts?: { fastMode?: boolean; maxDetectedFaces?: number }) => {
                detect: (image: HTMLVideoElement) => Promise<Array<{ boundingBox: { x: number; y: number; width: number; height: number } }>>;
              };
            }).FaceDetector;
            const detector = new FaceDetectorCtor({ fastMode: true, maxDetectedFaces: 3 });
            const faces = await detector.detect(video);

            if (faces.length === 0) {
              eventType = 'NO_FACE_DETECTED';
              severity = 'INFO';
              notes = 'Attention flag: Face not clearly visible in frame';
            } else if (faces.length > 1) {
              eventType = 'MULTIPLE_FACES';
              severity = 'WARNING';
              notes = `Attention flag: Multiple faces (${faces.length}) detected in frame`;
            } else {
              const box = faces[0].boundingBox;
              const centerX = (box.x + box.width / 2) / video.videoWidth;
              if (centerX < 0.25 || centerX > 0.75) {
                eventType = 'LOOKING_AWAY';
                severity = 'INFO';
                notes = 'Attention flag: Student looking away from screen';
              }
            }
          }
        } catch (err) {
          console.warn('[Proctoring] FaceDetector check skipped:', err);
        }
      }

      try {
        const res = await fetch('/compiler/api/proctoring/violation', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            assignmentId,
            learnerId,
            eventType,
            severity,
            snapshotBase64: frameBase64,
            notes
          })
        });

        const data = await res.json();
        if (data.success && onSnapshotTaken) {
          onSnapshotTaken(data.event?.evidenceImageUrl);
        }
      } catch (err) {
        console.warn('[Proctoring] Periodic snapshot sync error:', err);
      }
    }, intervalMs);

    return () => clearInterval(intervalTimer);
  }, [enabled, isStreaming, assignmentId, learnerId, snapshotIntervalSeconds, enableAttentionMonitoring, captureFrame, onSnapshotTaken]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  return {
    videoRef,
    stream,
    isStreaming,
    hasPermission,
    cameraError,
    startCamera,
    stopCamera,
    captureFrame
  };
}
