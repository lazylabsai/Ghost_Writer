import React, { Suspense, lazy, useEffect, useRef, useState } from "react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { ToastProvider, ToastViewport } from "./components/ui/toast"
import StartupSequence from "./components/StartupSequence"
import { AnimatePresence, motion } from "framer-motion"
import UpdateBanner from "./components/UpdateBanner"
import Paywall from "./components/Paywall"
import TrialBanner from "./components/ui/TrialBanner"
import Maintenance from "./components/Maintenance"
import { analytics } from "./lib/analytics/analytics.service"
import { ErrorBoundary } from "./components/ErrorBoundary"
import ScreenshotFeedback from "./components/ScreenshotFeedback"
import { isProfileComplete, markOnboardingComplete, reconcileOnboardingFlag, shouldShowSetupWizard } from "./lib/onboardingSetup"
import { WebAudioFallback } from "./lib/audio/WebAudioFallback"
import type { MeetingAudioMode, MeetingStartMetadata } from "../shared/meetingTypes"
import { migrateLegacyRendererSettings } from "./lib/appSettingsClient"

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
      console.error('[App] Failed to migrate legacy renderer preferences:', error);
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
        console.error('[App] Failed to load telemetry settings:', error);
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
  const [showSetupWizard, setShowSetupWizard] = useState(false);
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
        console.error('[App] Web Audio fallback failed:', error);
      }
    });
    const unsubscribeStop = window.electronAPI.onStopAudioCaptureFallback?.(() => fallback.stop());
    return () => {
      unsubscribeStart();
      unsubscribeStop?.();
      fallback.stop();
    };
  }, []);

  // License state
  const [licenseStatus, setLicenseStatus] = useState<'beta' | 'trial' | 'paid' | 'expired' | 'loading'>('loading');
  const [trialDaysRemaining, setTrialDaysRemaining] = useState(0);
  const [isServiceActive, setIsServiceActive] = useState(true);
  const [maintenanceMessage, setMaintenanceMessage] = useState('');

  // Check license on mount (launcher window only)
  useEffect(() => {
    if (!isLauncherWindow && !isDefault) return;
    const checkLicense = async () => {
      try {
        const profile = await window.electronAPI.getUserProfile();
        const setupComplete = localStorage.getItem('setupComplete');
        if (shouldShowSetupWizard(profile, setupComplete)) {
          setShowSetupWizard(true);
          reconcileOnboardingFlag(profile);
          return;
        }

        const state = await window.electronAPI.invoke('get-license-status');
        setLicenseStatus(state.status);
        setTrialDaysRemaining(state.remainingDays || 0);
        setIsServiceActive(state.isServiceActive ?? true);
        setMaintenanceMessage(state.maintenanceMessage || '');
      } catch (err) {
        console.error('[App] License check failed:', err);
        setLicenseStatus('beta'); // Be generous on error
      }
    };
    if (!showStartup) {
      checkLicense();
    }
  }, [showStartup, isLauncherWindow, isDefault]);

  // Listen for global license updates (Instant Unlock from anywhere)
  useEffect(() => {
    if (!isLauncherWindow && !isDefault) return;

    const unsubscribe = window.electronAPI.onLicenseStatusUpdated((state: any) => {
      console.log('[App] 🚀 Global license update received:', state.status);
      setLicenseStatus(state.status);
      setTrialDaysRemaining(state.remainingDays || 0);
      setIsServiceActive(state.isServiceActive ?? true);
      setMaintenanceMessage(state.maintenanceMessage || '');
    });

    return () => unsubscribe();
  }, [isLauncherWindow, isDefault]);

  const handlePaywallUnlocked = async () => {
    // Optimistically set to paid to clear the paywall immediately
    setLicenseStatus('paid');

    // Then re-fetch full state from server/cache to sync details
    try {
      const state = await window.electronAPI.invoke('get-license-status');
      if (state.status) {
        setLicenseStatus(state.status);
        setTrialDaysRemaining(state.remainingDays || 0);
        setIsServiceActive(state.isServiceActive ?? true);
        setMaintenanceMessage(state.maintenanceMessage || '');
      }
    } catch (err) {
      console.error('[App] handlePaywallUnlocked state sync failed:', err);
    }
  };

  const handleSetupComplete = async () => {
    setShowSetupWizard(false);
    try {
      const state = await window.electronAPI.invoke('get-license-status');
      if (state.status) {
        setLicenseStatus(state.status);
        setTrialDaysRemaining(state.remainingDays || 0);
        setIsServiceActive(state.isServiceActive ?? true);
        setMaintenanceMessage(state.maintenanceMessage || '');
      }
    } catch (err) {
      console.error('[App] onboarding license sync failed:', err);
    }
  };

  // Check for first run setup
  useEffect(() => {
    const launcherSurface = isLauncherWindow || isDefault;
    if (!showStartup && launcherSurface) {
      const evaluateOnboarding = async () => {
        try {
          const profile = await window.electronAPI.getUserProfile();
          const setupComplete = localStorage.getItem('setupComplete');
          if (shouldShowSetupWizard(profile, setupComplete)) {
            setShowSetupWizard(true);
            reconcileOnboardingFlag(profile);
            return;
          }
        } catch (error) {
          console.error('[App] Failed to load user profile for onboarding check:', error);
          setShowSetupWizard(true);
        }
      };

      evaluateOnboarding();
    } else if (showStartup || !launcherSurface) {
      setShowSetupWizard(false);
    }
  }, [showStartup, isLauncherWindow, isDefault]);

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
        console.error("Failed to start meeting:", result.error);
        setMeetingStartError(result.error || 'Meeting preflight failed.');
        setShowMeetingStart(true);
      }
    } catch (err) {
      console.error("Failed to start meeting:", err);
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
    console.log("[App.tsx] handleEndMeeting triggered");
    analytics.trackMeetingEnded();
    try {
      await window.electronAPI.endMeeting();
      console.log("[App.tsx] endMeeting IPC completed");
      // Switch back to Native Launcher Mode
      await window.electronAPI.setWindowMode('launcher');
    } catch (err) {
      console.error("Failed to end meeting:", err);
      window.electronAPI.setWindowMode('launcher');
    }
  };

  const handleRefreshApp = async () => {
    console.log('[App] 🔄 Manual refresh triggered');
    try {
      // 1. Refresh license
      const state = await window.electronAPI.invoke('get-license-status');
      if (state.status) {
        setLicenseStatus(state.status);
        setTrialDaysRemaining(state.remainingDays || 0);
        setIsServiceActive(state.isServiceActive ?? true);
        setMaintenanceMessage(state.maintenanceMessage || '');
      }

      // 2. Refresh meetings/calendar (Backend task)
      if (window.electronAPI.calendarRefresh) {
        await window.electronAPI.calendarRefresh();
      }
    } catch (err) {
      console.error('[App] Refresh failed:', err);
    }
  };

  // --- MAINTENANCE / KILL SWITCH ---
  if (!isServiceActive) {
    return (
      <ErrorBoundary label="Maintenance view">
        <Maintenance message={maintenanceMessage} />
      </ErrorBoundary>
    );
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

  // Show paywall if trial expired
  if (licenseStatus === 'expired' && !showSetupWizard) {
    return (
      <ErrorBoundary label="Paywall">
        <Paywall onUnlocked={handlePaywallUnlocked} />
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary label="Launcher">
      <div className="h-full min-h-0 w-full relative">
        {licenseStatus === 'trial' && (
          <TrialBanner
            remainingDays={trialDaysRemaining}
            onBuyClick={() => window.electronAPI.invoke('initiate-checkout')}
          />
        )}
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
              <SetupWizard onComplete={handleSetupComplete} />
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
