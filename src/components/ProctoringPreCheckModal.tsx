'use client';

import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ShieldAlert, Camera, Lock, Clock, CheckCircle2, AlertTriangle, Eye, ArrowRight, Monitor } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ProctoringConfig } from '@/types';

interface ProctoringPreCheckModalProps {
  isOpen: boolean;
  assignmentTitle: string;
  config: ProctoringConfig;
  stream?: MediaStream | null;
  videoRef?: React.RefObject<HTMLVideoElement | null>;
  isStreaming: boolean;
  cameraError: string | null;
  onStartCamera: () => Promise<boolean>;
  screenStream?: MediaStream | null;
  onScreenStreamGranted?: (stream: MediaStream | null) => void;
  onConsentAndStart: () => void;
  onCancel: () => void;
  durationMinutes?: number;
}

export default function ProctoringPreCheckModal({
  isOpen,
  assignmentTitle,
  config,
  stream,
  videoRef,
  isStreaming,
  cameraError,
  onStartCamera,
  screenStream,
  onScreenStreamGranted,
  onConsentAndStart,
  onCancel,
  durationMinutes
}: ProctoringPreCheckModalProps) {
  const [consentGiven, setConsentGiven] = useState(false);
  const [isRequestingCamera, setIsRequestingCamera] = useState(false);
  const [isRequestingScreen, setIsRequestingScreen] = useState(false);
  const [screenError, setScreenError] = useState<string | null>(null);
  const internalPreviewRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (internalPreviewRef.current && stream) {
      internalPreviewRef.current.srcObject = stream;
      internalPreviewRef.current.play().catch(e => console.warn('[PreCheckModal] Video play error:', e));
    }
  }, [stream, isStreaming]);

  if (!isOpen) return null;

  const handleTestCamera = async () => {
    setIsRequestingCamera(true);
    await onStartCamera();
    setIsRequestingCamera(false);
  };

  const handleRequestScreenShare = async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
      setScreenError('Screen sharing is not supported in this browser.');
      return;
    }
    setIsRequestingScreen(true);
    setScreenError(null);
    try {
      const display = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: 6, max: 10 },
          width: { ideal: 1280, max: 1280 },
          height: { ideal: 720, max: 720 },
        },
        audio: false,
      });
      const track = display.getVideoTracks()[0];
      if (track?.applyConstraints) {
        await track.applyConstraints({ frameRate: { max: 10 }, width: { max: 1280 }, height: { max: 720 } }).catch(() => {});
      }
      const surface = track?.getSettings?.()?.displaySurface;
      if (surface && surface !== 'monitor') {
        display.getTracks().forEach((t) => t.stop());
        onScreenStreamGranted?.(null);
        setScreenError('Please select "Entire Screen" (not just a tab or window) to continue.');
        setIsRequestingScreen(false);
        return;
      }
      track?.addEventListener('ended', () => {
        onScreenStreamGranted?.(null);
      });
      onScreenStreamGranted?.(display);
    } catch {
      onScreenStreamGranted?.(null);
      setScreenError('Screen sharing is mandatory. Click "Share Entire Screen" and allow access.');
    } finally {
      setIsRequestingScreen(false);
    }
  };

  const requiresScreenShare = Boolean(config.requireScreenShare);
  const isScreenReady = Boolean(screenStream && screenStream.getVideoTracks().some((t) => t.readyState === 'live'));

  const isReadyToStart =
    consentGiven &&
    (!config.enableCamera || isStreaming) &&
    (!requiresScreenShare || isScreenReady);

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/80 backdrop-blur-md overflow-hidden">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-2xl shadow-2xl max-w-2xl w-full overflow-hidden flex flex-col max-h-[94vh]"
        >
          {/* Header Banner */}
          <div className="bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 px-4 sm:px-6 py-3 sm:py-4 text-white flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5 sm:gap-3">
              <div className="p-2 bg-white/15 rounded-xl backdrop-blur-xs">
                <ShieldAlert className="w-5 h-5 sm:w-6 sm:h-6 text-white" />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-bold">Secure Exam Pre-Check Gate</h2>
                <p className="text-xs text-blue-100 opacity-90 truncate max-w-[240px] sm:max-w-md">{assignmentTitle}</p>
              </div>
            </div>
            <span className="text-[11px] sm:text-xs font-semibold px-2 sm:px-2.5 py-0.5 sm:py-1 bg-white/20 rounded-full border border-white/30 uppercase tracking-wider">
              Verification
            </span>
          </div>

          <div className="p-4 sm:p-5 space-y-3 sm:space-y-4 overflow-y-auto flex-1 min-h-0">
            {/* Exam Security Policies Explained */}
            {(config.enableKiosk || config.enableCamera || Boolean(durationMinutes && durationMinutes > 0)) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                {config.enableKiosk && (
                  <div className="p-3.5 rounded-xl border border-indigo-200 dark:border-indigo-900/50 bg-indigo-50/50 dark:bg-indigo-950/30 flex items-start gap-2.5">
                    <Lock className="w-4 h-4 text-indigo-600 dark:text-indigo-400 mt-0.5 shrink-0" />
                    <div>
                      <h4 className="font-semibold text-slate-900 dark:text-slate-100">Kiosk Mode Enforced</h4>
                      <p className="text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                        Runs in full screen. Tab switches, minimizing windows, and copy-pasting are strictly recorded.
                      </p>
                    </div>
                  </div>
                )}

                {config.enableCamera && (
                  <div className="p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/50 dark:bg-emerald-950/30 flex items-start gap-2.5">
                    <Camera className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                    <div>
                      <h4 className="font-semibold text-slate-900 dark:text-slate-100">Camera Proctoring</h4>
                      <p className="text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                        Periodic verification snapshots are captured automatically. Audio is NOT recorded.
                      </p>
                    </div>
                  </div>
                )}

                {durationMinutes && durationMinutes > 0 && (
                  <div className="p-3.5 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/50 dark:bg-amber-950/30 flex items-start gap-2.5">
                    <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                    <div>
                      <h4 className="font-semibold text-slate-900 dark:text-slate-100">Timed Exam: {durationMinutes} Minutes</h4>
                      <p className="text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                        Countdown timer begins as soon as you start. Auto-submits when time expires.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Violation Policy Info */}
            <div className="p-3 bg-amber-50 dark:bg-amber-950/30 rounded-xl border border-amber-200 dark:border-amber-900/60 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
              <div>
                <span className="font-semibold">Violation Threshold: </span>
                <span>
                  Maximum {config.violationLimit} warnings permitted. Exceeding this limit will trigger{' '}
                  <strong>
                    {config.actionOnLimit === 'AUTO_SUBMIT'
                      ? 'Immediate Auto-Submission of your test'
                      : config.actionOnLimit === 'FLAG_REVIEW'
                      ? 'Flagging your attempt for Faculty Review'
                      : 'Security Warning Logs'}
                  </strong>
                  .
                </span>
              </div>
            </div>

            {/* Camera Preview Section */}
            {config.enableCamera && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Eye className="w-3.5 h-3.5 text-blue-500" />
                    Webcam Alignment & Lighting Check
                  </label>
                  {isStreaming ? (
                    <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Camera Ready
                    </span>
                  ) : (
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      Permission Required
                    </span>
                  )}
                </div>

                <div className="relative aspect-video w-full max-w-sm mx-auto max-h-[170px] bg-slate-950 rounded-xl overflow-hidden border-2 border-dashed border-slate-300 dark:border-slate-800 flex items-center justify-center">
                  <video
                    ref={internalPreviewRef}
                    autoPlay
                    playsInline
                    muted
                    className={`w-full h-full object-cover mirror-mode ${isStreaming ? 'block' : 'hidden'}`}
                    style={{ transform: 'scaleX(-1)' }}
                  />

                  {!isStreaming && (
                    <div className="text-center p-3 sm:p-4 space-y-2">
                      <Camera className="w-8 h-8 text-slate-500 mx-auto animate-pulse" />
                      <p className="text-[11px] sm:text-xs text-slate-400 max-w-xs">
                        Click below to grant camera access and align your face in frame before proceeding.
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        onClick={handleTestCamera}
                        disabled={isRequestingCamera}
                        className="bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold px-4 h-7"
                      >
                        {isRequestingCamera ? 'Requesting...' : 'Grant Camera Access'}
                      </Button>
                    </div>
                  )}

                  {isStreaming && (
                    <div className="absolute top-2 right-2 px-2 py-0.5 bg-emerald-500/80 backdrop-blur-xs text-white text-[10px] font-bold rounded-full flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping" />
                      LIVE
                    </div>
                  )}
                </div>

                {cameraError && (
                  <div className="p-3.5 bg-rose-50 dark:bg-rose-950/40 rounded-xl border border-rose-200 dark:border-rose-900/60 text-xs text-rose-800 dark:text-rose-200 space-y-2">
                    <p className="font-semibold flex items-center gap-1.5 text-rose-700 dark:text-rose-300">
                      ⚠️ Camera Access Restricted by Browser Security (HTTP)
                    </p>
                    <p className="leading-relaxed">
                      Chrome, Edge, and Firefox strictly require <strong>HTTPS (SSL)</strong> or <strong>localhost</strong> to show the Camera permission popup. On plain HTTP IP addresses (e.g. <code>http://IP:4000</code>), browsers automatically disable webcam APIs.
                    </p>
                    <div className="bg-white/80 dark:bg-slate-900/80 p-2.5 rounded-lg border border-rose-200 dark:border-rose-800 text-[11px] space-y-1.5">
                      <p className="font-bold text-slate-800 dark:text-slate-200">How to enable Camera for testing on HTTP:</p>
                      <ol className="list-decimal pl-4 space-y-1 text-slate-600 dark:text-slate-300">
                        <li>In your Chrome address bar, open: <br/><code className="bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded text-blue-600 dark:text-blue-400 font-mono text-[10px]">chrome://flags/#unsafely-treat-insecure-origin-as-secure</code></li>
                        <li>Paste your current URL: <code className="bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded text-blue-600 dark:text-blue-400 font-mono text-[10px]">{typeof window !== 'undefined' ? window.location.origin : 'http://<IP>:4000'}</code></li>
                        <li>Set to <strong>Enabled</strong> and click <strong>Relaunch</strong>.</li>
                        <li>Or access directly via <strong>http://localhost:4000</strong> or your HTTPS domain!</li>
                      </ol>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Screen Share Section (Only when Mandatory Screen Share is enabled) */}
            {requiresScreenShare && (
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                    <Monitor className="w-4 h-4 text-indigo-500" />
                    <span>Entire Screen Share (Mandatory)</span>
                  </div>
                  {isScreenReady ? (
                    <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400 font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Screen Shared
                    </span>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleRequestScreenShare}
                      disabled={isRequestingScreen}
                      className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold px-3 h-7 cursor-pointer"
                    >
                      {isRequestingScreen ? 'Waiting...' : 'Share Entire Screen'}
                    </Button>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  All learners must share their <strong>Entire Screen</strong> before {config.enableKiosk ? 'entering Kiosk Mode' : 'starting the exam'}. You cannot start the exam if cancelled.
                </p>
                {screenError && (
                  <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                    {screenError}
                  </p>
                )}
              </div>
            )}

            {/* Consent Agreement */}
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={consentGiven}
                  onChange={e => setConsentGiven(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500 h-4 w-4 cursor-pointer"
                />
                {(() => {
                  const activeConditions = [
                    config.enableKiosk ? 'fullscreen lockdown and tab activity tracking' : null,
                    config.enableCamera ? 'periodic camera verification snapshots' : null,
                    requiresScreenShare ? 'mandatory entire screen sharing' : null,
                  ].filter(Boolean) as string[];
                  const summary =
                    activeConditions.length > 1
                      ? `${activeConditions.slice(0, -1).join(', ')}, and ${activeConditions[activeConditions.length - 1]}`
                      : activeConditions[0] || 'exam proctoring policies';
                  return (
                    <span className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                      I acknowledge and consent to the automated exam proctoring conditions, including {summary}.
                    </span>
                  );
                })()}
              </label>
            </div>
          </div>

          {/* Action Footer */}
          <div className="px-4 sm:px-6 py-3 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={onCancel}
              className="text-xs border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Exit to Dashboard
            </Button>

            <Button
              size="sm"
              disabled={!isReadyToStart}
              onClick={onConsentAndStart}
              className={`text-xs font-semibold px-5 flex items-center gap-2 ${
                isReadyToStart
                  ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-md'
                  : 'bg-slate-300 dark:bg-slate-800 text-slate-500 cursor-not-allowed'
              }`}
            >
              <span>Consent & Enter Assessment</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
