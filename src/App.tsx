import React, { Suspense, lazy, useEffect, useRef, useState } from "react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { ToastProvider, ToastViewport } from "./components/ui/toast"
import StartupSequence from "./components/StartupSequence"
import { AnimatePresence, motion } from "framer-motion"
import UpdateBanner from "./components/UpdateBanner"
import Maintenance from "./components/Maintenance"
import AuthScreen from "./components/AuthScreen"
import ForceUpdateScreen from "./components/ForceUpdateScreen"
import PaywallScreen from "./components/PaywallScreen"
import { analytics } from "./lib/analytics/analytics.service"
import { ErrorBoundary } from "./components/ErrorBoundary"
import ScreenshotFeedback from "./components/ScreenshotFeedback"
import { reconcileOnboardingFlag, shouldRequireAuthGate, shouldShowSetupWizard } from "./lib/onboardingSetup"
import type { AppAccessState, AuthState } from "../shared/ipcTypes"
import { WebAudioFallback } from "./lib/audio/WebAudioFallback"
import type { MeetingAudioMode, MeetingStartMetadata } from "../shared/meetingTypes"
import { migrateLegacyRendererSettings } from "./lib/appSettingsClient"
import { createRendererLogger } from './lib/logger';
const log = createRendererLogger('App');

const queryClient = new QueryClient()
const GhostWriterInterface = lazy(() => import("./components/GhostWriterInterface"))
const SettingsPopup = lazy(() => import("./components/SettingsPopup"))
const Launcher = lazy(() => import("./components/Launcher"))
const SettingsOverlay = lazy(() => import("./components/SettingsOverlay"))
const SetupWizard = lazy(() => import("./components/SetupWizard"))
const MeetingStartModal = lazy(() => import("./components/MeetingStartModal"))

const LazyFallback: React.FC<{ label?: string }> = ({ label = "Loading Ghost Writer..." }) => (
  <div className="flex h-full min-h-[240px] w-full items-center justify-center text-sm text-text-secondary">
    {label}
  </div>
)

const App: React.FC = () => {
  const isSettingsWindow = new URLSearchParams(window.location.search).get('window') === 'settings';
  const isLauncherWindow = new URLSearchParams(window.location.search).get('window') === 'launcher';
  const isOverlayWindow = new URLSearchParams(window.location.search).get('window') === 'overlay';

  // Default to launcher if not specified (dev mode safety)
  const isDefault = !isSettingsWindow && !isOverlayWindow;

  const [telemetryEnabled, setTelemetryEnabled] = useState(false);
  const telemetrySessionStarted = useRef(false);

  useEffect(() => {
    migrateLegacyRendererSettings(localStorage).catch((error) => {
      log.error('Failed to migrate legacy renderer preferences:', error);
    });
  }, []);

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let mounted = true;

    const loadTelemetry = async () => {
      if (!window.electronAPI) {
        if (mounted) {
          setTelemetryEnabled(false);
        }
        return;
      }
      try {
        const settings = await window.electronAPI.getTelemetrySettings();
        if (mounted) {
          setTelemetryEnabled(!!settings.enabled);
        }
      } catch (error) {
        log.error('Failed to load telemetry settings:', error);
      }
    };

    loadTelemetry();

    if (window.electronAPI?.onTelemetrySettingsChanged) {
      unsubscribe = window.electronAPI.onTelemetrySettingsChanged(({ enabled }) => {
        setTelemetryEnabled(enabled);
      });
    }

    return () => {
      mounted = false;
      unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    if (!telemetryEnabled) {
      return;
    }

    analytics.initAnalytics();

    if (!telemetrySessionStarted.current) {
      if (isLauncherWindow || isDefault) {
        analytics.trackAppOpen();
      }

      if (isOverlayWindow) {
        analytics.trackAssistantStart();
      }

      telemetrySessionStarted.current = true;
    }

    const handleUnload = () => {
      if (isOverlayWindow) {
        analytics.trackAssistantStop();
      }
      if (isLauncherWindow || isDefault) {
        analytics.trackAppClose();
      }
    };

    window.addEventListener('beforeunload', handleUnload);
    return () => {
      window.removeEventListener('beforeunload', handleUnload);
    };
  }, [telemetryEnabled, isLauncherWindow, isOverlayWindow, isDefault]);

  // State
  const [showStartup, setShowStartup] = useState(true);
  const [showSetupWizard, setShowSetupWizard] = useState<boolean>(
    () => (isLauncherWindow || isDefault) && localStorage.getItem('setupComplete') !== 'true'
  );
  const [initialGateLoaded, setInitialGateLoaded] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [showMeetingStart, setShowMeetingStart] = useState(false);
  const [meetingStartError, setMeetingStartError] = useState('');
  const [pendingMeetingMetadata, setPendingMeetingMetadata] = useState<MeetingStartMetadata | undefined>();
  const [settingsInitialTab, setSettingsInitialTab] = useState<'general' | 'audio'>('general');
  const [resumeMeetingSetupAfterSettings, setResumeMeetingSetupAfterSettings] = useState(false);

  useEffect(() => {
    if (!window.electronAPI?.onAudioCaptureFallback) return;
    const fallback = WebAudioFallback.getInstance();
    const unsubscribeStart = window.electronAPI.onAudioCaptureFallback(async ({ source, mode, inputDeviceId, inputDeviceName }) => {
      try {
        const roomMicrophoneOnly = mode === 'room-mic';
        if (!roomMicrophoneOnly && (source === 'system' || source === 'both')) {
          await fallback.startSystemCapture();
        }
        if (roomMicrophoneOnly || source === 'microphone' || source === 'both') {
          await fallback.startMicCapture(inputDeviceId, inputDeviceName);
        }
      } catch (error) {
        log.error('Web Audio fallback failed:', error);
      }
    });
    const unsubscribeStop = window.electronAPI.onStopAudioCaptureFallback?.(() => fallback.stop());
    return () => {
      unsubscribeStart();
      unsubscribeStop?.();
      fallback.stop();
    };
  }, []);

  // Service, Auth & Entitlement availability state
  const [authState, setAuthState] = useState<AuthState | null>(null);
  const [accessState, setAccessState] = useState<AppAccessState | null>(null);
  const [profileHint, setProfileHint] = useState<{ email?: string; fullName?: string }>({});

  const refreshAccessAndAuth = async () => {
    try {
      const [nextAuth, nextAccess] = await Promise.all([
        window.electronAPI.getAuthState(),
        window.electronAPI.refreshAccessState(),
      ]);
      setAuthState(nextAuth);
      setAccessState(nextAccess);
    } catch (err) {
      log.error('Status check failed:', err);
    }
  };

  useEffect(() => {
    let active = true;
    const loadInitialGates = async () => {
      try {
        const [profile, initialAuth, initialAccess] = await Promise.all([
          window.electronAPI.getUserProfile().catch(() => null),
          window.electronAPI.getAuthState(),
          window.electronAPI.getAccessState(),
        ]);
        if (!active) return;

        setProfileHint({
          email: profile?.email || initialAuth.email || '',
          fullName: profile?.fullName || initialAuth.fullName || '',
        });
        setAuthState(initialAuth);
        setAccessState(initialAccess);

        if (isLauncherWindow || isDefault) {
          const setupComplete = localStorage.getItem('setupComplete');
          const needsWizard = shouldShowSetupWizard(profile, setupComplete, initialAuth);
          setShowSetupWizard(needsWizard);
          if (needsWizard) {
            reconcileOnboardingFlag(profile);
          }
        }
      } catch (err) {
        log.error('Initial auth/access check failed:', err);
      } finally {
        if (active) {
          setInitialGateLoaded(true);
        }
      }
    };

    void loadInitialGates();

    const unsubAuth = window.electronAPI.onAuthStateChanged?.((nextAuth) => {
      if (!active) return;
      setAuthState(nextAuth);
    });
    const unsubAccess = window.electronAPI.onAccessStateChanged?.((nextAccess) => {
      if (!active) return;
      setAccessState(nextAccess);
    });

    return () => {
      active = false;
      unsubAuth?.();
      unsubAccess?.();
    };
  }, [isLauncherWindow, isDefault]);

  const handleSetupComplete = async () => {
    setShowSetupWizard(false);
    await refreshAccessAndAuth();
  };

  const handleSignOut = async () => {
    try {
      const res = await window.electronAPI.authSignOut();
      if (res.authState) {
        setAuthState(res.authState);
      }
      const nextAccess = await window.electronAPI.refreshAccessState();
      setAccessState(nextAccess);
    } catch (err) {
      log.error('Sign out failed:', err);
    }
  };

  const handleAuthenticated = async (nextAuth?: AuthState) => {
    if (nextAuth) {
      setAuthState(nextAuth);
    } else {
      const loadedAuth = await window.electronAPI.getAuthState();
      setAuthState(loadedAuth);
    }
    const nextAccess = await window.electronAPI.refreshAccessState();
    setAccessState(nextAccess);
  };

  useEffect(() => {
    const restartOnboarding = () => {
      if (!isLauncherWindow && !isDefault) return;
      setIsSettingsOpen(false);
      setShowMeetingStart(false);
      setShowSetupWizard(true);
    };

    window.addEventListener('ghost-writer:restart-onboarding', restartOnboarding as EventListener);
    return () => {
      window.removeEventListener('ghost-writer:restart-onboarding', restartOnboarding as EventListener);
    };
  }, [isDefault, isLauncherWindow]);

  // Handlers
  const handleStartMeetingTrigger = (metadata?: MeetingStartMetadata) => {
    setMeetingStartError('');
    setPendingMeetingMetadata(metadata);
    setIsSettingsOpen(false);
    setShowMeetingStart(true);
  };

  useEffect(() => {
    if (!isLauncherWindow && !isDefault) return;
    if (!window.electronAPI?.onMeetingStartRequested) return;

    const openPendingMeetingSetup = async () => {
      const metadata = await window.electronAPI.takePendingMeetingStartRequest();
      if (metadata) handleStartMeetingTrigger(metadata);
    };
    const unsubscribe = window.electronAPI.onMeetingStartRequested(() => {
      void openPendingMeetingSetup();
    });
    void openPendingMeetingSetup();
    return unsubscribe;
  }, [isDefault, isLauncherWindow]);

  const handleStartMeeting = async (audioMode: MeetingAudioMode) => {
    setMeetingStartError('');
    try {
      const modeResult = await window.electronAPI.setMeetingMode(true);
      if (!modeResult.success) {
        setMeetingStartError(modeResult.error || 'Could not enable meeting mode.');
        return;
      }

      const settings = await window.electronAPI.getAppSettings();
      const inputDeviceId = settings.preferredInputDeviceId;
      const outputDeviceId = settings.preferredOutputDeviceId;
      const diarizationMode = settings.diarizationMode;
      const voiceProfile = audioMode === 'room-mic'
        ? await window.electronAPI.getVoiceEnrollmentProfile()
        : null;

      const result = await window.electronAPI.startMeeting({
        ...(pendingMeetingMetadata || {}),
        audio: {
          mode: audioMode,
          diarizationMode,
          inputDeviceId: inputDeviceId || undefined,
          outputDeviceId: audioMode === 'same-device-dual-stream' ? outputDeviceId : undefined,
          enrolledProfileId: voiceProfile?.id,
        }
      });
      if (result.success) {
        setShowMeetingStart(false);
        setPendingMeetingMetadata(undefined);
        analytics.trackMeetingStarted();
        // Switch to Overlay Mode via IPC
        // The main process handles window switching, but we can reinforce it or just trust main.
        // Actually, main process startMeeting triggers nothing UI-wise unless we tell it to switch window
        // But we configured main.ts to not auto-switch?
        // Let's explicitly request mode change.
        await window.electronAPI.setWindowMode('overlay');
      } else {
        log.error("Failed to start meeting:", result.error);
        setMeetingStartError(result.error || 'Meeting preflight failed.');
        setShowMeetingStart(true);
      }
    } catch (err) {
      log.error("Failed to start meeting:", err);
      setMeetingStartError(err instanceof Error ? err.message : String(err));
      setShowMeetingStart(true);
    }
  };

  const closeMeetingStart = () => {
    setShowMeetingStart(false);
    setMeetingStartError('');
    setPendingMeetingMetadata(undefined);
  };

  const openAudioSettingsFromMeeting = () => {
    setShowMeetingStart(false);
    setSettingsInitialTab('audio');
    setResumeMeetingSetupAfterSettings(true);
    setIsSettingsOpen(true);
  };

  const closeSettings = () => {
    setIsSettingsOpen(false);
    if (resumeMeetingSetupAfterSettings) {
      setResumeMeetingSetupAfterSettings(false);
      setShowMeetingStart(true);
    }
  };

  const handleEndMeeting = async () => {
    log.info("[App.tsx] handleEndMeeting triggered");
    analytics.trackMeetingEnded();
    try {
      await window.electronAPI.endMeeting();
      log.info("[App.tsx] endMeeting IPC completed");
      // Switch back to Native Launcher Mode
      await window.electronAPI.setWindowMode('launcher');
    } catch (err) {
      log.error("Failed to end meeting:", err);
      window.electronAPI.setWindowMode('launcher');
    }
  };

  const handleRefreshApp = async () => {
    log.info('🔄 Manual refresh triggered');
    try {
      await refreshAccessAndAuth();

      // 2. Refresh meetings/calendar (Backend task)
      if (window.electronAPI.calendarRefresh) {
        await window.electronAPI.calendarRefresh();
      }
    } catch (err) {
      log.error('Refresh failed:', err);
    }
  };

  // --- GLOBAL REMOTE KILL SWITCH ---
  if (accessState && !accessState.isServiceActive) {
    return (
      <ErrorBoundary label="Maintenance view">
        <Maintenance
          message={accessState.maintenanceMessage}
          onRetry={handleRefreshApp}
        />
      </ErrorBoundary>
    );
  }

  // --- MINIMUM VERSION FORCE UPDATE ---
  if (accessState && accessState.updateRequired) {
    return (
      <ErrorBoundary label="Force update view">
        <ForceUpdateScreen
          minSupportedVersion={accessState.minSupportedVersion}
          message={accessState.forceUpdateMessage}
          onRefreshAccess={handleRefreshApp}
        />
      </ErrorBoundary>
    );
  }

  const effectiveAuthState: AuthState | null = authState
    ? {
        ...authState,
        required: authState.required && (accessState?.requireAuth ?? true),
      }
    : null;
  const needsAuth = shouldRequireAuthGate(effectiveAuthState);
  const launcherSurface = isLauncherWindow || isDefault;

  // --- PER-USER DISABLEMENT ---
  if (accessState && accessState.isUserDisabled && !needsAuth) {
    return (
      <ErrorBoundary label="Account disabled view">
        <Maintenance
          title="Account Disabled"
          message={accessState.userDisabledReason || 'Your Ghost Writer account has been paused by an administrator.'}
          onRetry={handleRefreshApp}
          onSignOut={handleSignOut}
        />
      </ErrorBoundary>
    );
  }

  // --- FUTURE PAYWALL GATE ---
  if (accessState && accessState.paywallEnabled && !accessState.hasActiveAccess && !needsAuth) {
    return (
      <ErrorBoundary label="Subscription required view">
        <PaywallScreen
          accessState={accessState}
          userEmail={effectiveAuthState?.email || null}
          onRefreshAccess={handleRefreshApp}
          onSignOut={handleSignOut}
        />
      </ErrorBoundary>
    );
  }

  // --- RETURNING-USER AUTH GATE (AND OVERLAY AUTH ENFORCEMENT) ---
  if (needsAuth && (!launcherSurface || (!showStartup && !showSetupWizard))) {
    return (
      <ErrorBoundary label="Authentication view">
        <AuthScreen
          initialEmail={profileHint.email}
          initialFullName={profileHint.fullName}
          sessionError={effectiveAuthState?.error}
          onAuthenticated={handleAuthenticated}
        />
      </ErrorBoundary>
    );
  }

  if (!initialGateLoaded && (!launcherSurface || !showStartup)) {
    return <LazyFallback label="Checking account status..." />;
  }

  // Render Logic
  if (isSettingsWindow) {
    return (
      <ErrorBoundary label="Settings">
        <div className="h-full min-h-0 w-full">
          <QueryClientProvider client={queryClient}>
            <ToastProvider>
              <Suspense fallback={<LazyFallback />}>
                <SettingsPopup />
              </Suspense>
              <ToastViewport />
            </ToastProvider>
          </QueryClientProvider>
        </div>
      </ErrorBoundary>
    );
  }

  // --- OVERLAY WINDOW (Meeting Interface) ---
  if (isOverlayWindow) {
    return (
      <ErrorBoundary label="Meeting overlay">
        <div className="ghost-overlay-window stable-cursor w-full relative bg-transparent">
          <QueryClientProvider client={queryClient}>
            <ToastProvider>
              <Suspense fallback={<LazyFallback label="Loading meeting overlay..." />}>
                <GhostWriterInterface
                  onEndMeeting={handleEndMeeting}
                />
              </Suspense>
              <ToastViewport />
            </ToastProvider>
          </QueryClientProvider>
        </div>
      </ErrorBoundary>
    );
  }

  // --- LAUNCHER WINDOW (Default) ---
  // Renders if window=launcher OR no param

  return (
    <ErrorBoundary label="Launcher">
      <div className="h-full min-h-0 w-full relative">
        <AnimatePresence>
          {showStartup ? (
            <motion.div
              key="startup"
              initial={{ opacity: 1 }}
              exit={{ opacity: 0, scale: 1.1, pointerEvents: "none", transition: { duration: 0.6, ease: "easeInOut" } }}
            >
              <StartupSequence onComplete={() => setShowStartup(false)} />
            </motion.div>
          ) : showSetupWizard ? (
            <Suspense fallback={<LazyFallback />}>
              <SetupWizard
                onComplete={handleSetupComplete}
                initialAuthState={effectiveAuthState}
                onAuthChanged={setAuthState}
              />
            </Suspense>
          ) : (
            <motion.div
              key="main"
              className="h-full w-full"
              initial={{ opacity: 0, scale: 0.98, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={{
                duration: 0.8,
                ease: [0.19, 1, 0.22, 1],
                delay: 0.1
              }}
            >
              <QueryClientProvider client={queryClient}>
                <ToastProvider>
                  <Suspense fallback={<LazyFallback />}>
                    <Launcher
                      onStartMeeting={handleStartMeetingTrigger}
                      onOpenSettings={() => {
                        setSettingsInitialTab('general');
                        setResumeMeetingSetupAfterSettings(false);
                        setIsSettingsOpen(true);
                      }}
                      onRefresh={handleRefreshApp}
                    />
                    <MeetingStartModal
                      isOpen={showMeetingStart}
                      onClose={closeMeetingStart}
                      onConfirm={handleStartMeeting}
                      onOpenAudioSettings={openAudioSettingsFromMeeting}
                      errorMessage={meetingStartError}
                      meetingTitle={pendingMeetingMetadata?.title}
                    />
                    <SettingsOverlay
                      isOpen={isSettingsOpen}
                      onClose={closeSettings}
                      initialTab={settingsInitialTab}
                    />
                  </Suspense>
                  <ToastViewport />
                </ToastProvider>
              </QueryClientProvider>
            </motion.div>
          )}
        </AnimatePresence>
        <UpdateBanner />
        <ScreenshotFeedback />
      </div>
    </ErrorBoundary>
  )
}

export default App
