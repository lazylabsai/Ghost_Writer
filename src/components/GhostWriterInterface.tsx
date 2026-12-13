import React, { useState, useEffect, useRef, useLayoutEffect } from 'react';
import {
    Sparkles,
    Pencil,
    MessageSquare,
    RefreshCw,
    ArrowRight,
    HelpCircle,

    CornerDownLeft,
    Mic,
    Camera,
    X,
    Zap,
    SlidersHorizontal,
    Code,
    Copy,
    Check,
    Info,
    StickyNote
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { CodeBlock } from './ui/CodeBlock';
import { ModelSelector } from './ui/ModelSelector';
import { SttProviderSelector } from './ui/SttProviderSelector';
import TopPill from './ui/TopPill';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { analytics, detectProviderType } from '../lib/analytics/analytics.service';
import type { MeetingAudioHealth, SpeakerRole } from '../../shared/meetingTypes';
import {
    MEETING_SUMMARY_TEMPLATES,
    MEETING_SUMMARY_TEMPLATE_ORDER,
    type MeetingSummaryTemplateId,
} from '../../shared/meetingTemplates';
import { createRendererLogger } from '../lib/logger';
const log = createRendererLogger('GhostWriterInterface');

// ============================================
// UI Helpers for Intelligence Transparency
// ============================================

const ReasoningToggle: React.FC<{ reasoning?: string }> = ({ reasoning }) => {
    const [open, setOpen] = useState(false);
    if (!reasoning) return null;
    return (
        <div className="mt-2 mb-1">
            <button
                onClick={() => setOpen(!open)}
                className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-widest text-slate-500 hover:text-slate-400 transition-colors"
            >
                <div className={`w-1 h-1 rounded-full ${open ? 'bg-amber-400' : 'bg-slate-600'}`} />
                {open ? 'Hide Reasoning' : 'View Reasoning'}
            </button>
            <AnimatePresence>
                {open && (
                    <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        className="overflow-hidden"
                    >
                        <div className="pl-2 mt-1 border-l border-white/5 text-[11px] text-slate-500 leading-relaxed italic whitespace-pre-wrap font-serif">
                            {reasoning}
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
};

const SourceBadges: React.FC<{ sources?: string[] }> = ({ sources }) => {
    if (!sources || sources.length === 0) return null;
    return (
        <div className="flex flex-wrap gap-1 mt-2">
            {sources.map((s, i) => (
                <div key={i} className="px-1.5 py-0.5 bg-emerald-500/10 text-emerald-400/80 text-[8px] font-black uppercase tracking-tighter rounded border border-emerald-500/20">
                    {s}
                </div>
            ))}
        </div>
    );
};

const extractResponseSources = (text: string): { text: string; sources: string[] } => {
    const sourceMatch = text.match(/__SOURCES__:\s*\[([^\]]*)\]/i);
    if (!sourceMatch) {
        return { text, sources: [] };
    }

    const sources = sourceMatch[1]
        .split(',')
        .map(source => source.trim())
        .filter(Boolean)
        .filter((source, index, items) => items.indexOf(source) === index);

    const cleanedText = text
        .replace(sourceMatch[0], '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();

    return { text: cleanedText, sources };
};

const CopyCodeButton: React.FC<{ code: string }> = ({ code }) => {
    const [copied, setCopied] = useState(false);
    return (
        <button
            onClick={() => {
                navigator.clipboard.writeText(code);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
            }}
            className="flex items-center gap-1.5 px-2 py-1 hover:bg-white/10 rounded transition-colors text-slate-400 hover:text-slate-200 text-xs font-sans"
            title="Copy code"
        >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied!' : 'Copy code'}</span>
        </button>
    );
};

interface Message {
    id: string;
    role: 'user' | 'system' | 'interviewer';
    text: string;
    reasoning?: string;
    sources?: string[];
    isStreaming?: boolean;
    hasScreenshot?: boolean;
    screenshotPreview?: string;
    screenshotPreviews?: string[];
    screenshotCount?: number;
    isCode?: boolean;
    intent?: string;
    model?: string;
    requestId?: string;
}

interface GhostWriterInterfaceProps {
    onEndMeeting?: () => void;
}

const GhostWriterInterface: React.FC<GhostWriterInterfaceProps> = ({ onEndMeeting }) => {
    const [isExpanded, setIsExpanded] = useState(true);
    const [inputValue, setInputValue] = useState('');
    const [messages, setMessages] = useState<Message[]>([]);
    const [, setIsConnected] = useState(false);
    const [isProcessing, setIsProcessing] = useState(false);
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);
    const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
    const [conversationContext, setConversationContext] = useState<string>('');
    const [isManualRecording, setIsManualRecording] = useState(false);
    const isRecordingRef = useRef(false);  // Ref to track recording state (avoids stale closure)
    const [manualTranscript, setManualTranscript] = useState('');
    const [, setShowTranscript] = useState(true);
    const [activeShortcut, setActiveShortcut] = useState<string>("Ctrl+H");

    // Analytics State
    const requestStartTimeRef = useRef<number | null>(null);
    const [isMeetingMode, setIsMeetingMode] = useState(false);
    const [isUserTalking, setIsUserTalking] = useState(false);
    const talkingTimeoutRef = useRef<NodeJS.Timeout | null>(null);
    const activeAnswerRequestIdRef = useRef<string | null>(null);
    const [audioHealth, setAudioHealth] = useState<MeetingAudioHealth | null>(null);

    // Sync transcript setting and meeting mode
    useEffect(() => {
        if (typeof window !== 'undefined') {
            window.electronAPI.getAppSettings()
                .then((settings) => setShowTranscript(settings.participantTranscriptVisible))
                .catch((err: unknown) => log.error('Failed to load participant transcript setting:', err));

            window.electronAPI.getContextDocuments?.().then((docs) => {
                if (docs && docs.isMeetingMode) {
                    setIsMeetingMode(true);
                }
            }).catch((err: unknown) => log.error('Failed to load context documents:', err));
        }
    }, []);

    useEffect(() => {
        return window.electronAPI.onAppSettingsChanged((settings) => {
            setShowTranscript(settings.participantTranscriptVisible);
            setIsUndetectable(settings.undetectableMode);
        });
    }, []);

    const [, setRollingTranscript] = useState('');  // For interviewer rolling text bar
    const [isInterviewerSpeaking, setIsInterviewerSpeaking] = useState(false);  // Track if actively speaking
    const [voiceInput, setVoiceInput] = useState('');  // Accumulated user voice input
    const voiceInputRef = useRef<string>('');  // Ref for capturing in async handlers
    const textInputRef = useRef<HTMLInputElement>(null); // Ref for input focus

    // Split-screen transcript history (left panel)
    const [transcriptHistory, setTranscriptHistory] = useState<Array<{ id: string; speaker: SpeakerRole; text: string; timestamp: number; speakerConfidence?: number | null }>>([]);
    const transcriptEndRef = useRef<HTMLDivElement>(null);

    const messagesEndRef = useRef<HTMLDivElement>(null);
    const contentRef = useRef<HTMLDivElement>(null);
    // const settingsButtonRef = useRef<HTMLButtonElement>(null);

    // Latent Context State (Screenshots attached but not sent) — up to 5
    const MAX_ATTACHED_IMAGES = 5;
    const [attachedContext, setAttachedContext] = useState<Array<{ path: string, preview: string }>>([]);

    // Settings State with Persistence
    const [isClickThrough, setIsClickThrough] = useState(false);
    const [, setIsUndetectable] = useState(false);

    // Model Selection State
    const [currentModel, setCurrentModel] = useState<string>('gemini-3-flash-preview');
    // Live Scratchpad & Note Template State
    const [isScratchpadOpen, setIsScratchpadOpen] = useState(false);
    const [scratchpadNotes, setScratchpadNotes] = useState('');
    const [sessionTemplate, setSessionTemplate] = useState<MeetingSummaryTemplateId | ''>('');
    const notesSyncTimerRef = useRef<NodeJS.Timeout | null>(null);

    useEffect(() => {
        // Fetch initial model
        if (window.electronAPI?.invoke) {
            window.electronAPI.invoke<{ provider: string; model: string; isOllama: boolean }>('get-current-llm-config')
                .then((config) => {
                    if (config && config.model) {
                        const normalizedModel = config.isOllama ? `ollama-${config.model}` : config.model;
                        setCurrentModel(normalizedModel);
                    }
                })
                .catch((err: unknown) => log.error("Failed to fetch model config:", err));
        }

        if (!window.electronAPI?.on) {
            return;
        }

        return window.electronAPI.on<[ { modelId?: string } ]>('model-selected', (payload) => {
            if (payload?.modelId) {
                setCurrentModel(payload.modelId);
            }
        });
    }, []);

    const handleModelSelect = (modelId: string) => {
        setCurrentModel(modelId);
        window.electronAPI.invoke('set-model', modelId)
            .catch((err: unknown) => log.error("Failed to set model:", err));
    };

    // Global State Sync
    useEffect(() => {
        // Fetch initial state
        if (window.electronAPI?.getUndetectable) {
            window.electronAPI.getUndetectable().then(setIsUndetectable);
        }

        if (window.electronAPI?.getActiveShortcut) {
            window.electronAPI.getActiveShortcut().then((shortcut: string) => {
                // Determine display based on what was successfully bound
                if (shortcut === "CommandOrControl+Shift+H") {
                    setActiveShortcut("Ctrl+Shift+H")
                } else if (shortcut === "CommandOrControl+Alt+H") {
                    setActiveShortcut("Ctrl+Alt+H")
                } else if (shortcut === "Unbound") {
                    setActiveShortcut("❌ Unbound")
                } else {
                    setActiveShortcut("Ctrl+H")
                }
            });
        }

        if (window.electronAPI?.onUndetectableChanged) {
            const unsubscribe = window.electronAPI.onUndetectableChanged((state) => {
                setIsUndetectable(state);
            });
            return () => unsubscribe();
        }
    }, []);

    // Listen for click-through mode changes
    useEffect(() => {
        if (!window.electronAPI?.onClickThroughChanged) return;
        const unsubscribe = window.electronAPI.onClickThroughChanged((state) => {
            setIsClickThrough(state);
        });
        return () => unsubscribe();
    }, []);

    // Auto-resize Window
    useLayoutEffect(() => {
        if (!contentRef.current) return;

        let frameId: number | null = null;
        const observer = new ResizeObserver((entries) => {
            for (const entry of entries) {
                const rect = entry.target.getBoundingClientRect();
                
                // Use requestAnimationFrame to synchronize with browser render cycle
                // and avoid "cluttering" the IPC bridge with too many updates per second
                if (frameId) cancelAnimationFrame(frameId);
                
                frameId = requestAnimationFrame(() => {
                    window.electronAPI?.updateContentDimensions({
                        width: Math.ceil(rect.width),
                        height: Math.ceil(rect.height)
                    });
                });
            }
        });

        observer.observe(contentRef.current);
        return () => {
            observer.disconnect();
            if (frameId) cancelAnimationFrame(frameId);
        };
    }, []);

    // Force initial sizing safety check
    useEffect(() => {
        const timer = setTimeout(() => {
            if (contentRef.current) {
                const rect = contentRef.current.getBoundingClientRect();
                window.electronAPI?.updateContentDimensions({
                    width: Math.ceil(rect.width),
                    height: Math.ceil(rect.height)
                });
            }
        }, 600);
        return () => clearTimeout(timer);
    }, []);

    // Auto-scroll
    const prevIsProcessing = useRef(false);
    useEffect(() => {
        if (isExpanded && isProcessing && !prevIsProcessing.current) {
            // Scroll to bottom once when a new response starts streaming
            messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
        }
        prevIsProcessing.current = isProcessing;
    }, [isExpanded, isProcessing]);

    // Auto-scroll transcript panel
    useEffect(() => {
        transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [transcriptHistory]);

    // Build conversation context from messages
    useEffect(() => {
        const context = messages
            .filter(m => m.role !== 'user' || !m.hasScreenshot)
            .map(m => `${m.role === 'interviewer' ? 'Interviewer' : m.role === 'user' ? 'User' : 'Assistant'}: ${m.text}`)
            .slice(-20)
            .join('\n');
        setConversationContext(context);
    }, [messages]);

    // Listen for settings window visibility changes
    useEffect(() => {
        if (!window.electronAPI?.onSettingsVisibilityChange) return;
        const unsubscribe = window.electronAPI.onSettingsVisibilityChange((isVisible) => {
            setIsSettingsOpen(isVisible);
        });
        return () => unsubscribe();
    }, []);

    // Sync Window Visibility with Expanded State - REMOVED so window stays visible as a pill when "hidden"
    /*
    useEffect(() => {
        if (isExpanded) {
            window.electronAPI.showWindow();
        } else {
            // Slight delay to allow animation to clean up if needed, though immediate is safer for click-through
            // Using setTimeout to ensure the render cycle completes first
            // Increased to 400ms to allow "contract to bottom" exit animation to finish
            setTimeout(() => window.electronAPI.hideWindow(), 400);
        }
    }, [isExpanded]);
    */

    // Keyboard shortcut to toggle expanded state (via Main Process)
    useEffect(() => {
        if (!window.electronAPI?.onToggleExpand) return;
        const unsubscribe = window.electronAPI.onToggleExpand(() => {
            setIsExpanded(prev => !prev);
        });
        return () => unsubscribe();
    }, []);

    // Keep a fresh reference to handleWhatToSay to avoid stale closures in the useEffect
    const handleWhatToSayRef = useRef<() => void>();

    // Quick Answer shortcut (Ctrl+J) — expand and trigger "What to answer"
    useEffect(() => {
        if (!window.electronAPI?.onQuickAnswer) return;
        const unsubscribe = window.electronAPI.onQuickAnswer(() => {
            setIsExpanded(true);
            handleWhatToSayRef.current?.();
        });
        return () => unsubscribe();
    }, []);

    // Session Reset Listener - Clears UI when a NEW meeting starts
    useEffect(() => {
        if (!window.electronAPI?.onSessionReset) return;
        const unsubscribe = window.electronAPI.onSessionReset(() => {
            log.info('Resetting session state...');
            setMessages([]);
            setInputValue('');
            setAttachedContext([]);
            setManualTranscript('');
            setVoiceInput('');
            setIsProcessing(false);
            setTranscriptHistory([]);
            setScratchpadNotes('');
            setSessionTemplate('');
            setIsScratchpadOpen(false);
            window.electronAPI.setActiveSessionNotes?.('').catch((err: unknown) => {
                log.warn('Failed to clear session notes:', err);
            });
            window.electronAPI.setActiveSessionTemplate?.(null).catch((err: unknown) => {
                log.warn('Failed to reset session template:', err);
            });
            window.electronAPI.invoke('clear-llm-session-context').catch((err: unknown) => {
                log.warn('Failed to clear LLM session context:', err);
            });
            // Optionally reset connection status if needed, but connection persists

            // Track new conversation/session if applicable?
            // Actually 'app_opened' is global, 'assistant_started' is overlay.
            // Maybe 'conversation_started' event?
            analytics.trackConversationStarted();
        });
        return () => unsubscribe();
    }, []);

    // Connect to Native Audio Backend
    useEffect(() => {
        const cleanups: (() => void)[] = [];

        // Connection Status
        window.electronAPI.getNativeAudioStatus().then((status) => {
            setIsConnected(status.connected);
            setIsConnected(status.connected);
        }).catch(() => setIsConnected(false));

        cleanups.push(window.electronAPI.onNativeAudioConnected(() => {
            setIsConnected(true);
            setIsConnected(true);
        }));
        cleanups.push(window.electronAPI.onNativeAudioDisconnected(() => {
            setIsConnected(false);
            setIsConnected(false);
        }));
        if (window.electronAPI.onMeetingAudioHealth) {
            cleanups.push(window.electronAPI.onMeetingAudioHealth((health) => {
                setAudioHealth(health);
                setIsConnected(health.status === 'ready' || health.status === 'degraded' || health.status === 'reconnecting');
            }));
        }

        // Real-time Transcripts
        cleanups.push(window.electronAPI.onNativeAudioTranscript((transcript) => {
            if (transcript.retracted && transcript.segmentId) {
                setTranscriptHistory(prev => prev.filter((entry) => entry.id !== transcript.segmentId));
                return;
            }
            // When Answer button is active, capture USER transcripts for voice input
            // Use ref to avoid stale closure issue
            if (isRecordingRef.current && transcript.speaker === 'user') {
                // Visual feedback: user is speaking
                setIsUserTalking(true);
                if (talkingTimeoutRef.current) clearTimeout(talkingTimeoutRef.current);
                talkingTimeoutRef.current = setTimeout(() => setIsUserTalking(false), 500);

                if (transcript.final) {
                    // Accumulate final transcripts
                    setVoiceInput(prev => {
                        const updated = prev + (prev ? ' ' : '') + transcript.text;
                        voiceInputRef.current = updated;
                        return updated;
                    });
                    setManualTranscript('');  // Clear partial preview
                } else {
                    // Show live partial transcript
                    setManualTranscript(transcript.text);
                }
                return;  // Don't add to messages while recording
            }

            // Add FINAL transcripts to split-screen transcript history (left panel)
            if (transcript.final && transcript.text.trim()) {
                setTranscriptHistory(prev => {
                    const nextEntry = {
                        id: transcript.segmentId,
                        speaker: transcript.speaker,
                        text: transcript.text,
                        timestamp: transcript.timestamp,
                        speakerConfidence: transcript.speakerConfidence,
                    };
                    const existingIndex = prev.findIndex((entry) => entry.id === transcript.segmentId);
                    if (existingIndex < 0) return [...prev, nextEntry];
                    const next = [...prev];
                    next[existingIndex] = nextEntry;
                    return next;
                });
            }

            // Ignore user mic transcripts when not recording
            // Only interviewer (system audio) transcripts should appear in chat
            if (transcript.speaker === 'user') {
                return;  // Skip user mic input - only relevant when Answer button is active
            }

            // Only show interviewer (system audio) transcripts in rolling bar
            if (transcript.speaker !== 'interviewer') {
                return;  // Safety check for any other speaker types
            }

            // Route to rolling transcript bar - accumulate text continuously
            setIsInterviewerSpeaking(!transcript.final);

            if (transcript.final) {
                // Append finalized text to accumulated transcript
                setRollingTranscript(prev => {
                    const separator = prev ? '  ·  ' : '';
                    return prev + separator + transcript.text;
                });

                // Clear speaking indicator after pause
                setTimeout(() => {
                    setIsInterviewerSpeaking(false);
                }, 3000);
            } else {
                // For partial transcripts, show current segment appended to accumulated
                setRollingTranscript(prev => {
                    // Find where previous finalized content ends (look for last separator)
                    const lastSeparator = prev.lastIndexOf('  ·  ');
                    const accumulated = lastSeparator >= 0 ? prev.substring(0, lastSeparator + 5) : '';
                    return accumulated + transcript.text;
                });
            }
        }));

        // AI Suggestions from native audio (legacy)
        cleanups.push(window.electronAPI.onSuggestionProcessingStart(() => {
            setIsProcessing(true);
            setIsExpanded(true);
        }));

        cleanups.push(window.electronAPI.onSuggestionGenerated((data) => {
            setIsProcessing(false);
            setMessages(prev => [...prev, {
                id: Date.now().toString(),
                role: 'system',
                text: data.suggestion
            }]);
        }));

        cleanups.push(window.electronAPI.onSuggestionError((err) => {
            setIsProcessing(false);
            setMessages(prev => [...prev, {
                id: Date.now().toString(),
                role: 'system',
                text: `Error: ${err.error}`
            }]);
        }));



        cleanups.push(window.electronAPI.onIntelligenceSuggestedAnswerToken((data) => {
            if (!data.requestId || data.requestId !== activeAnswerRequestIdRef.current || !data.token) {
                return;
            }
            const token = data.token;
            // Progressive update for 'what_to_answer' mode
            setMessages(prev => {
                const existingIndex = prev.findIndex((message) => message.requestId === data.requestId);
                if (existingIndex >= 0) {
                    const updated = [...prev];
                    updated[existingIndex] = {
                        ...updated[existingIndex],
                        text: updated[existingIndex].text + token,
                    };
                    return updated;
                }
                return [...prev, {
                    id: data.requestId,
                    requestId: data.requestId,
                    role: 'system',
                    text: token,
                    intent: 'what_to_answer',
                    isStreaming: true,
                    model: currentModel
                }];
            });
        }));

        cleanups.push(window.electronAPI.onIntelligenceSuggestedAnswer((data) => {
            if (!data.requestId || data.requestId !== activeAnswerRequestIdRef.current) {
                return;
            }
            activeAnswerRequestIdRef.current = null;
            setIsProcessing(false);
            setMessages(prev => {
                const existingIndex = prev.findIndex((message) => message.requestId === data.requestId);
                if (data.status !== 'completed' || !data.answer) {
                    const statusText = data.status === 'no-clear-question'
                        ? 'No clear question from another participant yet. Wait for a confidently identified question, then press Ctrl+J again.'
                        : data.status === 'cancelled'
                            ? ''
                            : `Answer unavailable: ${data.error || 'The selected model did not produce a usable answer.'}`;
                    if (!statusText) {
                        return existingIndex >= 0
                            ? prev.filter((_, index) => index !== existingIndex)
                            : prev;
                    }
                    const statusMessage: Message = {
                        id: data.requestId,
                        requestId: data.requestId,
                        role: 'system',
                        text: statusText,
                        intent: 'what_to_answer',
                        isStreaming: false,
                    };
                    if (existingIndex >= 0) {
                        const updated = [...prev];
                        updated[existingIndex] = statusMessage;
                        return updated;
                    }
                    return [...prev, statusMessage];
                }

                const parsed = extractResponseSources(data.answer);
                if (existingIndex >= 0) {
                    const updated = [...prev];
                    updated[existingIndex] = {
                        ...updated[existingIndex],
                        text: parsed.text,
                        sources: parsed.sources,
                        isStreaming: false
                    };
                    return updated;
                }
                return [...prev, {
                    id: data.requestId,
                    requestId: data.requestId,
                    role: 'system',
                    text: parsed.text,
                    sources: parsed.sources,
                    intent: 'what_to_answer'
                }];
            });
        }));

        // STREAMING: Refinement
        cleanups.push(window.electronAPI.onIntelligenceRefinedAnswerToken((data) => {
            setMessages(prev => {
                const lastMsg = prev[prev.length - 1];
                if (lastMsg && lastMsg.isStreaming && lastMsg.intent === data.intent) {
                    const updated = [...prev];
                    updated[prev.length - 1] = {
                        ...lastMsg,
                        text: lastMsg.text + data.token
                    };
                    return updated;
                }
                // New stream start (e.g. user clicked Shorten)
                return [...prev, {
                    id: Date.now().toString(),
                    role: 'system',
                    text: data.token,
                    intent: data.intent,
                    isStreaming: true,
                    model: currentModel
                }];
            });
        }));

        cleanups.push(window.electronAPI.onIntelligenceRefinedAnswer((data) => {
            setIsProcessing(false);
            setMessages(prev => {
                const lastMsg = prev[prev.length - 1];
                const parsed = extractResponseSources(data.answer);
                if (lastMsg && lastMsg.isStreaming && lastMsg.intent === data.intent) {
                    const updated = [...prev];
                    updated[prev.length - 1] = {
                        ...lastMsg,
                        text: parsed.text,
                        sources: parsed.sources,
                        isStreaming: false
                    };
                    return updated;
                }
                return [...prev, {
                    id: Date.now().toString(),
                    role: 'system',
                    text: parsed.text,
                    sources: parsed.sources,
                    intent: data.intent
                }];
            });
        }));

        // STREAMING: Recap
        cleanups.push(window.electronAPI.onIntelligenceRecapToken((data) => {
            setMessages(prev => {
                const lastMsg = prev[prev.length - 1];
                if (lastMsg && lastMsg.isStreaming && lastMsg.intent === 'recap') {
                    const updated = [...prev];
                    updated[prev.length - 1] = {
                        ...lastMsg,
                        text: lastMsg.text + data.token
                    };
                    return updated;
                }
                return [...prev, {
                    id: Date.now().toString(),
                    role: 'system',
                    text: data.token,
                    intent: 'recap',
                    isStreaming: true,
                    model: currentModel
                }];
            });
        }));

        cleanups.push(window.electronAPI.onIntelligenceRecap((data) => {
            setIsProcessing(false);
            setMessages(prev => {
                const lastMsg = prev[prev.length - 1];
                if (lastMsg && lastMsg.isStreaming && lastMsg.intent === 'recap') {
                    const updated = [...prev];
                    updated[prev.length - 1] = {
                        ...lastMsg,
                        text: data.summary,
                        isStreaming: false
                    };
                    return updated;
                }
                return [...prev, {
                    id: Date.now().toString(),
                    role: 'system',
                    text: data.summary,
                    intent: 'recap'
                }];
            });
        }));

        // STREAMING: Follow-Up Questions (Rendered as message? Or specific UI?)
        // Currently interface typically renders follow-up Qs as a message or button update.
        // Let's assume message for now based on existing 'follow_up_questions_update' handling
        // But wait, existing handle just sets state?
        // Let's check how 'follow_up_questions_update' was handled.
        // It was handled separate locally in this component maybe?
        // Ah, I need to see the existing listener for 'onIntelligenceFollowUpQuestionsUpdate'

        // Let's implemented token streaming for it anyway, likely it updates a message bubble 
        // OR it might update a specialized "Suggested Questions" area.
        // Assuming it's a message for consistency with "Copilot" approach.

        cleanups.push(window.electronAPI.onIntelligenceFollowUpQuestionsToken((data) => {
            setMessages(prev => {
                const lastMsg = prev[prev.length - 1];
                if (lastMsg && lastMsg.isStreaming && lastMsg.intent === 'follow_up_questions') {
                    const updated = [...prev];
                    updated[prev.length - 1] = {
                        ...lastMsg,
                        text: lastMsg.text + data.token
                    };
                    return updated;
                }
                return [...prev, {
                    id: Date.now().toString(),
                    role: 'system',
                    text: data.token,
                    intent: 'follow_up_questions',
                    isStreaming: true,
                    model: currentModel
                }];
            });
        }));

        cleanups.push(window.electronAPI.onIntelligenceFollowUpQuestionsUpdate((data) => {
            // This event name is slightly different ('update' vs 'answer')
            setIsProcessing(false);
            setMessages(prev => {
                const lastMsg = prev[prev.length - 1];
                const parsed = extractResponseSources(data.questions);
                if (lastMsg && lastMsg.isStreaming && lastMsg.intent === 'follow_up_questions') {
                    const updated = [...prev];
                    updated[prev.length - 1] = {
                        ...lastMsg,
                        text: parsed.text,
                        sources: parsed.sources,
                        isStreaming: false
                    };
                    return updated;
                }
                return [...prev, {
                    id: Date.now().toString(),
                    role: 'system',
                    text: parsed.text,
                    sources: parsed.sources,
                    intent: 'follow_up_questions'
                }];
            });
        }));

        cleanups.push(window.electronAPI.onIntelligenceManualResult((data) => {
            setIsProcessing(false);
            setMessages(prev => [...prev, {
                id: Date.now().toString(),
                role: 'system',
                text: `🎯 **Answer:**\n\n${data.answer}`
            }]);
        }));

        cleanups.push(window.electronAPI.onIntelligenceError((data) => {
            setIsProcessing(false);
            setMessages(prev => [...prev, {
                id: Date.now().toString(),
                role: 'system',
                text: `❌ Error (${data.mode}): ${data.error}`
            }]);
        }));

        cleanups.push(window.electronAPI.onIntelligenceModeChanged((data) => {
            if (data.mode === 'what_to_say') {
                setIsExpanded(true);
                setIsProcessing(true);
            }
        }));




        // Screenshot taken - attach for later use (up to MAX_ATTACHED_IMAGES)
        cleanups.push(window.electronAPI.onScreenshotTaken(async (data) => {
            log.info('Screenshot taken event received:', data.path);
            setIsExpanded(true);
            setAttachedContext(prev => {
                if (prev.length >= MAX_ATTACHED_IMAGES) {
                    log.warn(`Max ${MAX_ATTACHED_IMAGES} images reached, replacing oldest`);
                    return [...prev.slice(1), data];
                }
                return [...prev, data];
            });
            analytics.trackCommandExecuted('screenshot_attached');

            // Auto-focus input for immediate typing
            [100, 300].forEach(delay => {
                setTimeout(() => {
                    textInputRef.current?.focus();
                }, delay);
            });
        }));

        // Selective Screenshot (Latent Context)
        if (window.electronAPI.onScreenshotAttached) {
            cleanups.push(window.electronAPI.onScreenshotAttached((data) => {
                setIsExpanded(true);
                setAttachedContext(prev => {
                    if (prev.length >= MAX_ATTACHED_IMAGES) {
                        return [...prev.slice(1), data];
                    }
                    return [...prev, data];
                });
            }));
        }

        return () => cleanups.forEach(fn => fn());
    }, [isExpanded, currentModel]);

    // Quick Actions - Updated to use new Intelligence APIs

    const handleCopy = (text: string) => {
        navigator.clipboard.writeText(text);
        analytics.trackCopyAnswer();
        // Optional: Trigger a small toast or state change for visual feedback
    };

    const handleWhatToSay = async () => {
        const requestId = globalThis.crypto.randomUUID();
        activeAnswerRequestIdRef.current = requestId;
        setIsExpanded(true);
        setIsProcessing(true);
        analytics.trackCommandExecuted('what_to_say');

        // Use attached image context if present
        const currentAttachments = attachedContext;
        if (currentAttachments.length > 0) {
            setAttachedContext([]);
        }
        
        if (currentAttachments.length > 0) {
            setMessages(prev => [...prev, {
                id: Date.now().toString(),
                role: 'user',
                text: 'What should I say about this?',
                hasScreenshot: true,
                screenshotPreview: currentAttachments[0].preview,
                screenshotPreviews: currentAttachments.map(a => a.preview),
                screenshotCount: currentAttachments.length
            }]);
        }

        try {
            const imagePaths = currentAttachments.map(a => a.path);
            const result = await window.electronAPI.generateWhatToSay({
                requestId,
                imagePaths,
                contextCutoffTimestamp: Date.now(),
            });
            // Completion normally arrives through the event listener. This covers
            // a renderer reload or missed event without merging a stale request.
            if (
                activeAnswerRequestIdRef.current === requestId
                && result.status !== 'streaming'
                && result.status !== 'accepted'
            ) {
                activeAnswerRequestIdRef.current = null;
                setIsProcessing(false);
                if (result.status === 'completed' && result.answer) {
                    const parsed = extractResponseSources(result.answer);
                    setMessages(prev => {
                        const existingIndex = prev.findIndex((message) => message.requestId === requestId);
                        const completedMessage: Message = {
                            id: requestId,
                            requestId,
                            role: 'system',
                            text: parsed.text,
                            sources: parsed.sources,
                            intent: 'what_to_answer',
                            isStreaming: false,
                        };
                        if (existingIndex < 0) return [...prev, completedMessage];
                        const updated = [...prev];
                        updated[existingIndex] = completedMessage;
                        return updated;
                    });
                } else if (result.status !== 'cancelled') {
                    setMessages(prev => [...prev, {
                        id: requestId,
                        requestId,
                        role: 'system',
                        text: result.status === 'no-clear-question'
                            ? 'No clear question from another participant yet. Wait for a confidently identified question, then press Ctrl+J again.'
                            : `Answer unavailable: ${result.error || 'The model did not return a usable answer.'}`,
                        intent: 'what_to_answer',
                    }]);
                }
            }
        } catch (err) {
            if (activeAnswerRequestIdRef.current === requestId) {
                activeAnswerRequestIdRef.current = null;
                setMessages(prev => [...prev, {
                    id: requestId,
                    requestId,
                    role: 'system',
                    text: `Answer unavailable: ${err}`,
                    intent: 'what_to_answer',
                }]);
            }
        } finally {
            if (activeAnswerRequestIdRef.current === requestId) {
                setIsProcessing(false);
            }
        }
    };

    useEffect(() => {
        handleWhatToSayRef.current = handleWhatToSay;
    }, [handleWhatToSay]);

    const handleFollowUp = async (intent: string = 'rephrase') => {
        setIsExpanded(true);
        setIsProcessing(true);
        analytics.trackCommandExecuted('follow_up_' + intent);

        try {
            const imagePaths = attachedContext.map(a => a.path);
            await window.electronAPI.generateFollowUp(intent, undefined, imagePaths);
        } catch (err) {
            setMessages(prev => [...prev, {
                id: Date.now().toString(),
                role: 'system',
                text: `Error: ${err}`
            }]);
        } finally {
            setIsProcessing(false);
        }
    };

    const handleRecap = async () => {
        setIsExpanded(true);
        setIsProcessing(true);
        analytics.trackCommandExecuted('recap');

        try {
            await window.electronAPI.generateRecap();
        } catch (err) {
            setMessages(prev => [...prev, {
                id: Date.now().toString(),
                role: 'system',
                text: `Error: ${err}`
            }]);
        } finally {
            setIsProcessing(false);
        }
    };

    const handleFollowUpQuestions = async () => {
        setIsExpanded(true);
        setIsProcessing(true);
        analytics.trackCommandExecuted('suggest_questions');

        try {
            await window.electronAPI.generateFollowUpQuestions(attachedContext[0]?.path);
        } catch (err) {
            setMessages(prev => [...prev, {
                id: Date.now().toString(),
                role: 'system',
                text: `Error: ${err}`
            }]);
        } finally {
            setIsProcessing(false);
        }
    };


    // Setup Streaming Listeners
    useEffect(() => {
        const cleanups: (() => void)[] = [];

        // Stream Token
        cleanups.push(window.electronAPI.onGeminiStreamToken((token) => {
            setMessages(prev => {
                const lastMsg = prev[prev.length - 1];
                if (lastMsg && lastMsg.isStreaming && lastMsg.role === 'system') {
                    const updated = [...prev];

                    let text = token;
                    let reasoning = lastMsg.reasoning || '';
                    let sources = lastMsg.sources || [];

                    // Handle Reasoning Prefix
                    if (token.startsWith('__THOUGHT__')) {
                        reasoning += token.replace('__THOUGHT__', '');
                        text = '';
                    }

                    // Handle Sources Detection
                    if (token.includes('__SOURCES__:')) {
                        const parts = token.split('__SOURCES__:');
                        const sourcePart = parts[1].replace('[', '').replace(']', '').split(',').map(s => s.trim());
                        sources = [...sources, ...sourcePart];
                        text = parts[0];
                    }

                    updated[prev.length - 1] = {
                        ...lastMsg,
                        text: lastMsg.text + text,
                        reasoning: reasoning,
                        sources: sources,
                        isCode: (lastMsg.text + text).includes('```') || (lastMsg.text + text).includes('def ') || (lastMsg.text + text).includes('function ')
                    };
                    return updated;
                }
                return prev;
            });
        }));

        // Stream Done
        cleanups.push(window.electronAPI.onGeminiStreamDone(() => {
            setIsProcessing(false);

            // Calculate latency if we have a start time
            let latency = 0;
            if (requestStartTimeRef.current) {
                latency = Date.now() - requestStartTimeRef.current;
                requestStartTimeRef.current = null;
            }

            // Track Usage
            analytics.trackModelUsed({
                model_name: currentModel,
                provider_type: detectProviderType(currentModel),
                latency_ms: latency
            });

            setMessages(prev => {
                const lastMsg = prev[prev.length - 1];
                if (lastMsg && lastMsg.isStreaming) {
                    const updated = [...prev];
                    updated[prev.length - 1] = {
                        ...lastMsg,
                        isStreaming: false
                    };
                    return updated;
                }
                return prev;
            });
        }));

        // Stream Error
        cleanups.push(window.electronAPI.onGeminiStreamError((error) => {
            setIsProcessing(false);
            requestStartTimeRef.current = null; // Clear timer on error
            setMessages(prev => {
                // Append error to the current message or add new one?
                // Let's add a new error block if the previous one confusing,
                // or just update status.
                // Ideally we want to show the partial response AND the error.
                const lastMsg = prev[prev.length - 1];
                if (lastMsg && lastMsg.isStreaming) {
                    const updated = [...prev];
                    updated[prev.length - 1] = {
                        ...lastMsg,
                        isStreaming: false,
                        text: lastMsg.text + `\n\n[Error: ${error}]`
                    };
                    return updated;
                }
                return [...prev, {
                    id: Date.now().toString(),
                    role: 'system',
                    text: `❌ Error: ${error}`
                }];
            });
        }));

        return () => cleanups.forEach(fn => fn());
    }, [currentModel]); // Ensure tracking captures correct model

    // MODE 5: Manual Answer - Toggle recording for voice-to-answer
    const handleAnswerNow = async () => {
        if (isManualRecording) {
            // Stop recording - send accumulated voice input to Gemini
            isRecordingRef.current = false;  // Update ref immediately
            setIsManualRecording(false);
            setManualTranscript('');  // Clear live preview
            
            const currentAttachments = attachedContext;

            // Wait briefly for in-flight whisper chunks to arrive
            await new Promise(r => setTimeout(r, 600));

            // Final check: if no final transcript was received, use the current partial/preview
            if (voiceInputRef.current.trim() === '' && manualTranscript.trim() !== '') {
                voiceInputRef.current = manualTranscript.trim();
                setVoiceInput(voiceInputRef.current);
            }

            const question = voiceInputRef.current.trim();
            setVoiceInput('');
            voiceInputRef.current = '';

            // Clear context immediately for instant UI feedback
            if (currentAttachments.length > 0) {
                setAttachedContext([]);
            }

            if (!question && currentAttachments.length === 0) {
                // No voice input and no image
                setMessages(prev => [...prev, {
                    id: Date.now().toString(),
                    role: 'system',
                    text: 'No voice detected from your microphone. Other participants are transcribed separately for "What to answer?".'
                }]);
                return;
            }

            // Show user's spoken question
            setMessages(prev => [...prev, {
                id: Date.now().toString(),
                role: 'user',
                text: question,
                hasScreenshot: currentAttachments.length > 0,
                screenshotPreview: currentAttachments[0]?.preview,
                screenshotPreviews: currentAttachments.map(a => a.preview),
                screenshotCount: currentAttachments.length
            }]);

            // Add placeholder for streaming response
            setMessages(prev => [...prev, {
                id: Date.now().toString(),
                role: 'system',
                text: '',
                isStreaming: true,
                model: currentModel
            }]);

            setIsProcessing(true);

            try {
                let prompt = '';

                if (currentAttachments.length > 0) {
                    // Image + Voice Context
                    prompt = `You are a helper. The user has provided a screenshot and a spoken question/command.
User said: "${question}"

Instructions:
1. Analyze the screenshot in the context of what the user said.
2. Provide a direct, helpful answer.
3. Be concise.`;
                } else {
                    // Voice Only (Smart Extract)
                    // We pass the instructions as CONTEXT so the backend logs the user question cleanly
                    prompt = `You are a real-time interview assistant. The user just repeated or paraphrased a question from their interviewer.
Instructions:
1. Extract the core question being asked
2. Provide a clear, concise, and professional answer that the user can say out loud
3. Keep the answer conversational but informative (2-4 sentences ideal)
4. Do NOT include phrases like "The question is..." - just give the answer directly
5. Format for speaking out loud, not for reading

Provide only the answer, nothing else.`;
                }

                // Call Streaming API: message = question, context = instructions
                requestStartTimeRef.current = Date.now();
                await window.electronAPI.streamGeminiChat(
                    question,
                    currentAttachments[0]?.path,
                    prompt,
                    { skipSystemPrompt: true },
                    currentAttachments.length > 0 ? currentAttachments.map(a => a.path) : undefined
                );

            } catch (err) {
                // Initial invocation failing (e.g. IPC error before stream starts)
                setIsProcessing(false);
                setMessages(prev => {
                    const last = prev[prev.length - 1];
                    // If we just added the empty streaming placeholder, remove it or fill it with error
                    if (last && last.isStreaming && last.text === '') {
                        return prev.slice(0, -1).concat({
                            id: Date.now().toString(),
                            role: 'system',
                            text: `❌ Error starting stream: ${err}`
                        });
                    }
                    return [...prev, {
                        id: Date.now().toString(),
                        role: 'system',
                        text: `❌ Error: ${err}`
                    }];
                });
            }
        } else {
            // Start recording - reset voice input state
            setVoiceInput('');
            voiceInputRef.current = '';
            setManualTranscript('');
            isRecordingRef.current = true;  // Update ref immediately
            setIsManualRecording(true);


            // Ensure native audio is connected
            try {
                // Native audio is now managed by main process
                // await window.electronAPI.invoke('native-audio-connect');
            } catch {
                // Already connected, that's fine
            }
        }
    };

    const handleManualSubmit = async () => {
        if (!inputValue.trim() && attachedContext.length === 0) return;

        const userText = inputValue;
        const currentAttachments = attachedContext;

        // Clear text input immediately, but preserve attached screenshot for threaded follow-up questions
        setInputValue('');

        setMessages(prev => [...prev, {
            id: Date.now().toString(),
            role: 'user',
            text: userText || (currentAttachments.length > 0 ? `Analyze ${currentAttachments.length > 1 ? 'these screenshots' : 'this screenshot'}` : ''),
            hasScreenshot: currentAttachments.length > 0,
            screenshotPreview: currentAttachments[0]?.preview,
            screenshotPreviews: currentAttachments.map(a => a.preview),
            screenshotCount: currentAttachments.length
        }]);

        // Add placeholder for streaming response
        setMessages(prev => [...prev, {
            id: Date.now().toString(),
            role: 'system',
            text: '',
            isStreaming: true,
            model: currentModel
        }]);

        setIsExpanded(true);
        setIsProcessing(true);

        // Clear context immediately for instant UI feedback
        if (currentAttachments.length > 0) {
            setAttachedContext([]);
        }

        try {
            // Pass imagePath if attached, AND conversation context
            requestStartTimeRef.current = Date.now();
            await window.electronAPI.streamGeminiChat(
                userText || (currentAttachments.length > 1 ? 'Analyze these screenshots' : 'Analyze this screenshot'),
                currentAttachments[0]?.path,
                conversationContext, // Pass context so "answer this" works
                undefined,
                currentAttachments.length > 0 ? currentAttachments.map(a => a.path) : undefined
            );
        } catch (err) {
            setIsProcessing(false);
            setMessages(prev => {
                const last = prev[prev.length - 1];
                if (last && last.isStreaming && last.text === '') {
                    // remove the empty placeholder
                    return prev.slice(0, -1).concat({
                        id: Date.now().toString(),
                        role: 'system',
                        text: `❌ Error starting stream: ${err}`
                    });
                }
                return [...prev, {
                    id: Date.now().toString(),
                    role: 'system',
                    text: `❌ Error: ${err}`
                }];
            });
        }
    };

    // End of handleManualSubmit




    const renderMessageText = (msg: Message) => {
        // Base rendering for any message that has screenshots
        const previewsToRender = msg.screenshotPreviews && msg.screenshotPreviews.length > 0
            ? msg.screenshotPreviews
            : (msg.screenshotPreview ? [msg.screenshotPreview] : []);

        const screenshotPreview = previewsToRender.length > 0 ? (
            <div className="mb-4 flex flex-wrap gap-2.5">
                {previewsToRender.map((previewUrl, idx) => (
                    <div key={idx} className="group/img relative">
                        <div className="
                            relative rounded-[12px] overflow-hidden 
                            border border-white/20 shadow-xl shadow-black/20 
                            w-fit max-w-[180px] transition-all duration-300
                            hover:border-white/40 hover:shadow-white/5
                            interaction-base
                        ">
                            <img 
                                src={previewUrl} 
                                alt={`Attached screenshot ${idx + 1}`} 
                                className="w-full h-auto max-h-[120px] object-cover block" 
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-black/20 to-transparent pointer-events-none" />
                        </div>
                    </div>
                ))}
            </div>
        ) : null;

        // Code-containing messages get special styling
        if (msg.isCode || (msg.role === 'system' && msg.text.includes('```'))) {
            const parts = msg.text.split(/(```[\s\S]*?```)/g);
            return (
                <div className="bg-white/5 border border-white/10 rounded-lg p-3 my-1 w-full max-w-full min-w-0 overflow-hidden flex flex-col">
                    {screenshotPreview}
                    <div className="flex items-center gap-2 mb-2 text-purple-300 font-semibold text-xs uppercase tracking-wide">
                        <Code className="w-3.5 h-3.5" />
                        <span>Code Solution</span>
                    </div>
                    <div className="space-y-2 text-slate-200 text-[13px] leading-relaxed w-full max-w-full min-w-0 overflow-hidden">
                        {parts.map((part, i) => {
                            if (part.startsWith('```')) {
                                const match = part.match(/```(\w+)?\n?([\s\S]*?)```/);
                                if (match) {
                                    const lang = match[1] || 'python';
                                    const code = match[2].trim();
                                    return (
                                        <div key={i} className="my-3 rounded-lg overflow-hidden border border-white/10 shadow-sm bg-[#0f172a] w-full max-w-full min-w-0">
                                            {/* IDE-style Header */}
                                            <div className="bg-[#1e293b] px-3 py-1.5 flex items-center justify-between border-b border-white/5">
                                                <div className="flex items-center gap-2 text-[10px] uppercase font-bold text-slate-400 font-mono">
                                                    <div className="w-2 h-2 rounded-full bg-purple-500/80" />
                                                    {lang || 'CODE'}
                                                </div>
                                                <div className="flex items-center gap-1.5">
                                                    <CopyCodeButton code={code} />
                                                </div>
                                            </div>
                                            <CodeBlock
                                                code={code}
                                                language={lang}
                                                showLineNumbers
                                                className="py-3"
                                            />
                                        </div>
                                    );
                                }
                            }
                            // Regular text - Render with Markdown
                            return (
                                <div key={i} className="markdown-content">
                                    <ReactMarkdown
                                        remarkPlugins={[remarkGfm, remarkMath]}
                                        rehypePlugins={[rehypeKatex]}
                                        components={{
                                            p: ({ node: _node, ...props }) => <p className="mb-2 last:mb-0" {...props} />,
                                            strong: ({ node: _node, ...props }) => <strong className="font-bold text-white" {...props} />,
                                            em: ({ node: _node, ...props }) => <em className="italic text-slate-300" {...props} />,
                                            ul: ({ node: _node, ...props }) => <ul className="list-disc ml-4 mb-2 space-y-1" {...props} />,
                                            ol: ({ node: _node, ...props }) => <ol className="list-decimal ml-4 mb-2 space-y-1" {...props} />,
                                            li: ({ node: _node, ...props }) => <li className="pl-1" {...props} />,
                                            h1: ({ node: _node, ...props }) => <h1 className="text-lg font-bold text-white mb-2 mt-3" {...props} />,
                                            h2: ({ node: _node, ...props }) => <h2 className="text-base font-bold text-white mb-2 mt-3" {...props} />,
                                            h3: ({ node: _node, ...props }) => <h3 className="text-sm font-bold text-white mb-1 mt-2" {...props} />,
                                            code: ({ node: _node, ...props }) => <code className="bg-slate-700/50 rounded px-1 py-0.5 text-xs font-mono text-purple-200" {...props} />,
                                            blockquote: ({ node: _node, ...props }) => <blockquote className="border-l-2 border-purple-500/50 pl-3 italic text-slate-400 my-2" {...props} />,
                                            a: ({ node: _node, ...props }) => <a className="text-blue-400 hover:text-blue-300 hover:underline" target="_blank" rel="noopener noreferrer" {...props} />,
                                        }}
                                    >
                                        {part}
                                    </ReactMarkdown>
                                </div>
                            );
                        })}
                    </div>
                    <ReasoningToggle reasoning={msg.reasoning} />
                    <SourceBadges sources={msg.sources} />
                </div>
            );
        }

        // Custom Styled Labels (Shorten, Recap, Follow-up) - also use Markdown for content
        if (msg.intent === 'shorten') {
            return (
                <div className="bg-white/5 border border-white/10 rounded-lg p-3 my-1">
                    {screenshotPreview}
                    <div className="flex items-center gap-2 mb-2 text-cyan-300 font-semibold text-xs uppercase tracking-wide">
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Shortened</span>
                    </div>
                    <div className="text-slate-200 text-[13px] leading-relaxed markdown-content">
                        <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]} components={{
                            p: ({ node: _node, ...props }) => <p className="mb-2 last:mb-0" {...props} />,
                            strong: ({ node: _node, ...props }) => <strong className="font-bold text-cyan-100" {...props} />,
                            ul: ({ node: _node, ...props }) => <ul className="list-disc ml-4 mb-2" {...props} />,
                            li: ({ node: _node, ...props }) => <li className="pl-1" {...props} />,
                        }}>
                            {msg.text}
                        </ReactMarkdown>
                    </div>
                    <ReasoningToggle reasoning={msg.reasoning} />
                    <SourceBadges sources={msg.sources} />
                </div>
            );
        }

        if (msg.intent === 'recap') {
            return (
                <div className="bg-white/5 border border-white/10 rounded-lg p-3 my-1">
                    {screenshotPreview}
                    <div className="flex items-center gap-2 mb-2 text-indigo-300 font-semibold text-xs uppercase tracking-wide">
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Recap</span>
                    </div>
                    <div className="text-slate-200 text-[13px] leading-relaxed markdown-content">
                        <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]} components={{
                            p: ({ node: _node, ...props }) => <p className="mb-2 last:mb-0" {...props} />,
                            strong: ({ node: _node, ...props }) => <strong className="font-bold text-indigo-100" {...props} />,
                            ul: ({ node: _node, ...props }) => <ul className="list-disc ml-4 mb-2" {...props} />,
                            li: ({ node: _node, ...props }) => <li className="pl-1" {...props} />,
                        }}>
                            {msg.text}
                        </ReactMarkdown>
                    </div>
                    <ReasoningToggle reasoning={msg.reasoning} />
                    <SourceBadges sources={msg.sources} />
                </div>
            );
        }

        if (msg.intent === 'follow_up_questions') {
            return (
                <div className="bg-white/5 border border-white/10 rounded-lg p-3 my-1">
                    {screenshotPreview}
                    <div className="flex items-center gap-2 mb-2 text-[#FFD60A] font-semibold text-xs uppercase tracking-wide">
                        <HelpCircle className="w-3.5 h-3.5" />
                        <span>Follow-Up Questions</span>
                    </div>
                    <div className="text-slate-200 text-[13px] leading-relaxed markdown-content">
                        <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]} components={{
                            p: ({ node: _node, ...props }) => <p className="mb-2 last:mb-0" {...props} />,
                            strong: ({ node: _node, ...props }) => <strong className="font-bold text-[#FFF9C4]" {...props} />,
                            ul: ({ node: _node, ...props }) => <ul className="list-disc ml-4 mb-2" {...props} />,
                            li: ({ node: _node, ...props }) => <li className="pl-1" {...props} />,
                        }}>
                            {msg.text}
                        </ReactMarkdown>
                    </div>
                    <ReasoningToggle reasoning={msg.reasoning} />
                    <SourceBadges sources={msg.sources} />
                </div>
            );
        }

        if (msg.intent === 'what_to_answer') {
            // Split text by code blocks (Handle unclosed blocks at EOF)
            const parts = msg.text.split(/(```[\s\S]*?(?:```|$))/g);

            return (
                <div className="bg-white/5 border border-white/10 rounded-lg p-3 my-1 w-full max-w-full min-w-0 overflow-hidden flex flex-col">
                    {screenshotPreview}
                    <div className="flex items-center gap-2 mb-2 text-emerald-400 font-semibold text-xs uppercase tracking-wide">
                        <span>Say this</span>
                    </div>
                    <div className="text-slate-100 text-[14px] leading-relaxed w-full max-w-full min-w-0 overflow-hidden">
                        {parts.map((part, i) => {
                            if (part.startsWith('```')) {
                                // Robust matching: handles unclosed blocks for streaming (```...$)
                                const match = part.match(/```(\w*)\s+([\s\S]*?)(?:```|$)/);

                                // Fallback logic: if it starts with ticks, treat as code (even if unclosed)
                                if (match || part.startsWith('```')) {
                                    const lang = (match && match[1]) ? match[1] : 'python';
                                    let code = '';

                                    if (match && match[2]) {
                                        code = match[2].trim();
                                    } else {
                                        // Manual strip if regex failed
                                        code = part.replace(/^```\w*\s*/, '').replace(/```$/, '').trim();
                                    }

                                    return (
                                        <div key={i} className="my-3 rounded-lg overflow-hidden border border-white/10 shadow-sm bg-[#0f172a] w-full max-w-full min-w-0">
                                            {/* IDE-style Header */}
                                            <div className="bg-[#1e293b] px-3 py-1.5 flex items-center justify-between border-b border-white/5">
                                                <div className="flex items-center gap-2 text-[10px] uppercase font-bold text-slate-400 font-mono">
                                                    <div className="w-2 h-2 rounded-full bg-emerald-500/80" />
                                                    {lang || 'CODE'}
                                                </div>
                                                <div className="flex items-center gap-1.5">
                                                    <CopyCodeButton code={code} />
                                                </div>
                                            </div>

                                            <CodeBlock
                                                code={code}
                                                language={lang}
                                                showLineNumbers
                                                className="py-3"
                                            />
                                        </div>
                                    );
                                }
                            }
                            // Regular text - Render Markdown
                            return (
                                <div key={i} className="markdown-content">
                                    <ReactMarkdown
                                        remarkPlugins={[remarkGfm, remarkMath]}
                                        rehypePlugins={[rehypeKatex]}
                                        components={{
                                            p: ({ node: _node, ...props }) => <p className="mb-2 last:mb-0" {...props} />,
                                            strong: ({ node: _node, ...props }) => <strong className="font-bold text-emerald-100" {...props} />,
                                            em: ({ node: _node, ...props }) => <em className="italic text-emerald-200/80" {...props} />,
                                            ul: ({ node: _node, ...props }) => <ul className="list-disc ml-4 mb-2 space-y-1" {...props} />,
                                            ol: ({ node: _node, ...props }) => <ol className="list-decimal ml-4 mb-2 space-y-1" {...props} />,
                                            li: ({ node: _node, ...props }) => <li className="pl-1" {...props} />,
                                        }}
                                    >
                                        {part}
                                    </ReactMarkdown>
                                </div>
                            );
                        })}
                    </div>
                    <ReasoningToggle reasoning={msg.reasoning} />
                    <SourceBadges sources={msg.sources} />
                </div>
            );
        }

        // Standard Text Messages (e.g. from User or Interviewer)
        // We still want basic markdown support here too
        return (
            <div className="markdown-content">
                {screenshotPreview}
                <ReactMarkdown
                    remarkPlugins={[remarkGfm, remarkMath]}
                    rehypePlugins={[rehypeKatex]}
                    components={{
                        p: ({ node: _node, ...props }) => <p className="mb-2 last:mb-0 whitespace-pre-wrap" {...props} />,
                        strong: ({ node: _node, ...props }) => <strong className="font-bold opacity-100" {...props} />,
                        em: ({ node: _node, ...props }) => <em className="italic opacity-90" {...props} />,
                        ul: ({ node: _node, ...props }) => <ul className="list-disc ml-4 mb-2 space-y-1" {...props} />,
                        ol: ({ node: _node, ...props }) => <ol className="list-decimal ml-4 mb-2 space-y-1" {...props} />,
                        li: ({ node: _node, ...props }) => <li className="pl-1" {...props} />,
                        code: ({ node: _node, ...props }) => <code className="bg-black/20 rounded px-1 py-0.5 text-xs font-mono" {...props} />,
                        a: ({ node: _node, ...props }) => <a className="underline hover:opacity-80" target="_blank" rel="noopener noreferrer" {...props} />,
                    }}
                >
                    {msg.text}
                </ReactMarkdown>
                <ReasoningToggle reasoning={msg.reasoning} />
                <SourceBadges sources={msg.sources} />
            </div>
        );
    };

    return (
        <div ref={contentRef} className={`flex flex-col items-center w-fit mx-auto h-fit min-h-0 bg-transparent p-0 rounded-[24px] font-sans text-slate-200 gap-2 transition-all duration-300 ${isClickThrough ? 'ring-2 ring-white/40 ring-offset-2 ring-offset-black/20 pointer-events-none' : ''}`}>
            
            {/* Click-Through Mode Badge */}
            <AnimatePresence>
                {isClickThrough && (
                    <motion.div
                        initial={{ opacity: 0, y: -10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -10 }}
                        className="absolute -top-10 left-1/2 -translate-x-1/2 bg-yellow-400/90 backdrop-blur-md text-black px-3 py-1.5 rounded-full text-[11px] font-bold uppercase tracking-widest shadow-xl shadow-yellow-400/20 z-50 flex items-center gap-1.5"
                    >
                        <Zap className="w-3.5 h-3.5" />
                        Click-Through Active (Ctrl+M)
                    </motion.div>
                )}
            </AnimatePresence>

            <TopPill
                expanded={isExpanded}
                onToggle={() => setIsExpanded(!isExpanded)}
                onMinimize={() => window.electronAPI.minimizeCurrentWindow()}
                onQuit={() => onEndMeeting ? onEndMeeting() : window.electronAPI.quitApp()}
            />

            {isExpanded && audioHealth && (
                <div className="flex w-[1000px] max-w-full items-center gap-3 rounded-xl border border-white/10 bg-black/40 px-3 py-1.5 text-[10px] text-slate-400 backdrop-blur-xl">
                    <span className={audioHealth.microphoneStatus === 'ready' ? 'text-emerald-300' : 'text-orange-300'}>
                        Mic {audioHealth.microphoneStatus} · {Math.round(audioHealth.microphoneLevel * 100)}%
                    </span>
                    <span>STT {audioHealth.sttStatus}</span>
                    {audioHealth.mode === 'same-device-dual-stream' ? (
                        <span className={audioHealth.systemAudioStatus === 'ready' ? 'text-emerald-300' : 'text-slate-400'}>
                            Meeting audio {audioHealth.systemAudioStatus === 'starting' ? 'waiting' : audioHealth.systemAudioStatus}
                        </span>
                    ) : (
                        <span>{audioHealth.diarizationMode === 'cloud' ? 'Cloud' : 'Local'} speaker ID {audioHealth.diarizationStatus}</span>
                    )}
                    {audioHealth.fallbackActive && (
                        <span className="text-cyan-300">Fallback {audioHealth.fallbackSources.join(' + ')}</span>
                    )}
                    {audioHealth.mode === 'room-mic' && audioHealth.lastSpeakerConfidence !== null && (
                        <span className={audioHealth.lastSpeakerConfidence >= 0.72 ? 'text-emerald-300' : 'text-orange-300'}>
                            Speaker {Math.round(audioHealth.lastSpeakerConfidence * 100)}%
                        </span>
                    )}
                    {audioHealth.uncertainSegments > 0 && (
                        <span className="text-orange-300">{audioHealth.uncertainSegments} uncertain</span>
                    )}
                    {audioHealth.transcriptionDelayMs !== null && (
                        <span>{(audioHealth.transcriptionDelayMs / 1000).toFixed(1)}s delay</span>
                    )}
                    {audioHealth.message && (
                        <span className="ml-auto truncate text-orange-300" title={audioHealth.message}>{audioHealth.message}</span>
                    )}
                </div>
            )}

            <AnimatePresence>
                {isExpanded && (
                    <motion.div
                        layout
                        initial={{ opacity: 0, height: 0, scale: 0.98 }}
                        animate={{ opacity: 1, height: 'auto', scale: 1 }}
                        exit={{ opacity: 0, height: 0, scale: 0.98 }}
                        transition={{ duration: 0.3, ease: "easeInOut" }}
                        style={{ transformOrigin: 'top' }}
                        className="flex flex-col items-center gap-2 w-full overflow-hidden"
                    >
                        <div className="
                    relative w-[1000px] max-w-full
                    bg-[#121212]/75
                    backdrop-blur-[40px]
                    border border-white/20
                    border-t-white/30
                    shadow-[0_20px_50px_rgba(0,0,0,0.5),0_0_0_1px_rgba(255,255,255,0.05)_inset]
                    rounded-[32px] 
                    overflow-hidden 
                    flex flex-col
                ">

                            {/* === SPLIT-SCREEN LAYOUT === */}
                            <div className="flex flex-row flex-1 min-h-0">
                                {/* LEFT PANEL: Live Transcript (Interviewer + User) */}
                                <div className="w-[40%] border-r border-white/10 flex flex-col">
                                    <div className="px-3 py-2 border-b border-white/5 flex items-center gap-2">
                                        <div className={`w-2 h-2 rounded-full ${isInterviewerSpeaking ? 'bg-green-400 animate-pulse' : 'bg-slate-600'}`} />
                                        <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Live Transcript</span>
                                    </div>
                                    <div className="flex-1 overflow-y-auto p-3 space-y-2 max-h-[clamp(300px,35vh,450px)]" style={{ scrollbarWidth: 'thin', scrollbarColor: '#334155 transparent' }}>
                                        {transcriptHistory.length === 0 && (
                                            <div className="text-center text-slate-500 text-[12px] py-8">
                                                <Mic className="w-5 h-5 mx-auto mb-2 opacity-40" />
                                                Waiting for audio...
                                            </div>
                                        )}
                                        {transcriptHistory.map((entry) => (
                                            <div key={entry.id} className={`text-[12px] leading-relaxed px-2 py-1.5 rounded-lg ${entry.speaker === 'interviewer'
                                                ? 'bg-purple-500/8 border-l-2 border-purple-400/40 text-slate-300'
                                                : entry.speaker === 'user'
                                                    ? 'bg-blue-500/8 border-l-2 border-blue-400/40 text-blue-200'
                                                    : 'bg-orange-500/8 border-l-2 border-orange-400/40 text-orange-100'
                                                }`}>
                                                <span className={`text-[9px] font-bold uppercase tracking-wider block mb-0.5 ${entry.speaker === 'interviewer' ? 'text-purple-400/70' : entry.speaker === 'user' ? 'text-blue-400/70' : 'text-orange-400/70'
                                                    }`}>
                                                    {entry.speaker === 'interviewer'
                                                        ? (isMeetingMode ? 'Participant' : 'Interviewer')
                                                        : entry.speaker === 'user'
                                                            ? 'You'
                                                            : 'Unknown speaker'}
                                                    {entry.speakerConfidence !== null && entry.speakerConfidence !== undefined && (
                                                        <span className="ml-1 normal-case font-normal opacity-70">
                                                            {Math.round(entry.speakerConfidence * 100)}%
                                                        </span>
                                                    )}
                                                </span>
                                                {entry.text}
                                            </div>
                                        ))}
                                        <div ref={transcriptEndRef} />
                                    </div>
                                </div>

                                {/* RIGHT PANEL: AI Answers + Chat */}
                                <div className="w-[60%] flex flex-col">
                                    {/* Chat History */}
                                    {(messages.length > 0 || isManualRecording || isProcessing) && (
                                        <div className="flex-1 overflow-y-auto p-4 space-y-3 max-h-[clamp(300px,35vh,450px)]" style={{ scrollbarWidth: 'thin', scrollbarColor: '#334155 transparent' }}>
                                            {messages.map((msg) => (
                                                <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'} animate-fade-in-up w-full min-w-0`}>
                                                    <div className={`
                          ${msg.role === 'user' ? 'max-w-[72.25%] px-[13.6px] py-[10.2px]' : 'w-full max-w-[85%] min-w-0 px-4 py-3'} text-[14px] leading-relaxed relative group whitespace-pre-wrap
                          ${msg.role === 'user'
                                                            ? 'bg-blue-600/20 backdrop-blur-md border border-blue-500/30 text-blue-100 rounded-[20px] rounded-tr-[4px] shadow-sm font-medium'
                                                            : ''
                                                        }
                          ${msg.role === 'system'
                                                            ? 'text-slate-200 font-normal'
                                                            : ''
                                                        }
                          ${msg.role === 'interviewer'
                                                            ? 'text-white/40 italic pl-0 text-[13px]'
                                                            : ''
                                                        }
                        `}>
                                                        {msg.role === 'interviewer' && (
                                                            <div className="flex items-center gap-1.5 mb-1 text-[10px] text-slate-600 font-medium uppercase tracking-wider">
                                                                {isMeetingMode ? 'Participant' : 'Interviewer 1'}
                                                                {msg.isStreaming && <span className="w-1 h-1 bg-green-500 rounded-full animate-pulse" />}
                                                            </div>
                                                        )}
                                                        {msg.role === 'system' && !msg.isStreaming && (
                                                            <button
                                                                onClick={() => handleCopy(msg.text)}
                                                                className="absolute top-2 right-2 p-1.5 bg-black/40 hover:bg-black/60 text-slate-400 hover:text-white rounded-md opacity-0 group-hover:opacity-100 transition-opacity"
                                                                title="Copy to clipboard"
                                                            >
                                                                <Copy className="w-3.5 h-3.5" />
                                                            </button>
                                                        )}
                                                        {renderMessageText(msg)}
                                                        
                                                        {/* Model Attribution Tag */}
                                                        {msg.role === 'system' && msg.model && !msg.isStreaming && (
                                                            <div className="mt-1 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity select-none">
                                                                <div className="px-1.5 py-0.5 rounded-sm bg-white/5 border border-white/5 text-[8px] font-black uppercase tracking-widest text-white/30">
                                                                    via {msg.model.replace('-preview', '').replace('-latest', '').replace('gemini-', 'G-').toUpperCase()}
                                                                </div>
                                                            </div>
                                                        )}

                                                        {msg.role === 'system' && !msg.isStreaming && (
                                                            <div className="flex flex-wrap gap-1.5 mt-3 pt-2 border-t border-white/5 opacity-0 group-hover:opacity-100 transition-opacity">
                                                                <button
                                                                    onClick={() => handleFollowUp('shorten')}
                                                                    className="px-2 py-0.5 rounded-full text-[9px] font-bold text-slate-500 hover:text-cyan-400 bg-white/5 hover:bg-cyan-400/10 border border-white/5 hover:border-cyan-400/20 transition-all uppercase tracking-tighter"
                                                                >
                                                                    Shorten
                                                                </button>
                                                                <button
                                                                    onClick={() => handleFollowUp('expand')}
                                                                    className="px-2 py-0.5 rounded-full text-[9px] font-bold text-slate-500 hover:text-blue-400 bg-white/5 hover:bg-blue-400/10 border border-white/5 hover:border-blue-400/20 transition-all uppercase tracking-tighter"
                                                                >
                                                                    Deep Dive
                                                                </button>
                                                                <button
                                                                    onClick={() => handleFollowUp('more_formal')}
                                                                    className="px-2 py-0.5 rounded-full text-[9px] font-bold text-slate-500 hover:text-purple-400 bg-white/5 hover:bg-purple-400/10 border border-white/5 hover:border-purple-400/20 transition-all uppercase tracking-tighter"
                                                                >
                                                                    Professional
                                                                </button>
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            ))}

                                            {/* Active Recording State with Live Transcription */}
                                            {isManualRecording && (
                                                <div className="flex flex-col items-end gap-1 animate-in fade-in slide-in-from-bottom-2 duration-300">
                                                    {/* Live transcription preview */}
                                                    {(manualTranscript || voiceInput) && (
                                                        <div className="max-w-[85%] px-3.5 py-2.5 bg-emerald-500/10 border border-emerald-500/20 rounded-[18px] rounded-tr-[4px]">
                                                            <span className="text-[13px] text-emerald-300">
                                                                {voiceInput}{voiceInput && manualTranscript ? ' ' : ''}{manualTranscript}
                                                            </span>
                                                        </div>
                                                    )}
                                                    <div className="px-3 py-2 flex gap-1.5 items-center">
                                                        <div className={`w-2 h-2 rounded-full transition-all duration-300 ${isUserTalking ? 'bg-emerald-400 scale-125 shadow-[0_0_8px_rgba(52,211,153,0.5)]' : 'bg-emerald-800'}`} />
                                                        <div className={`w-2 h-2 rounded-full transition-all duration-300 ${isUserTalking ? 'bg-emerald-400 scale-125 shadow-[0_0_8px_rgba(52,211,153,0.5)]' : 'bg-emerald-800'} delay-75`} />
                                                        <div className={`w-2 h-2 rounded-full transition-all duration-300 ${isUserTalking ? 'bg-emerald-400 scale-125 shadow-[0_0_8px_rgba(52,211,153,0.5)]' : 'bg-emerald-800'} delay-150`} />
                                                        <span className={`text-[10px] ml-1 transition-colors ${isUserTalking ? 'text-emerald-400' : 'text-emerald-400/50'}`}>
                                                            {isUserTalking ? 'Hearing you...' : 'Listening to mic...'}
                                                        </span>
                                                    </div>
                                                </div>
                                            )}

                                            {isProcessing && (
                                                <div className="flex justify-start">
                                                    <div className="px-3 py-2 flex gap-1.5">
                                                        <div className="w-2 h-2 bg-slate-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                                                        <div className="w-2 h-2 bg-slate-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                                                        <div className="w-2 h-2 bg-slate-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                                                    </div>
                                                </div>
                                            )}
                                            <div ref={messagesEndRef} />
                                        </div>
                                    )}

                                    {/* Empty state for right panel */}
                                    {messages.length === 0 && !isManualRecording && !isProcessing && (
                                        <div className="flex-1 flex items-center justify-center p-6">
                                            <div className="text-center text-slate-500 text-[12px]">
                                                <Sparkles className="w-5 h-5 mx-auto mb-2 opacity-40" />
                                                Press <kbd className="px-1.5 py-0.5 rounded border border-white/10 bg-white/5 text-[10px]">Ctrl+B</kbd> to hide/show • <kbd className="px-1.5 py-0.5 rounded border border-white/10 bg-white/5 text-[10px]">Ctrl+J</kbd> for instant answer
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Quick Actions - Full width below split panels */}
                            <div className={`flex flex-nowrap justify-center items-center gap-1.5 px-4 pb-3 pt-3 border-t border-white/5`}>
                                <button title="Shortcut: Ctrl+J" onClick={handleWhatToSay} className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium text-slate-400 bg-white/5 border border-white/0 hover:text-slate-200 hover:bg-white/10 hover:border-white/5 transition-all active:scale-95 duration-200 interaction-base interaction-press whitespace-nowrap shrink-0">
                                    <Pencil className="w-3 h-3 opacity-70" /> What to answer?
                                </button>
                                <button onClick={() => handleFollowUp('shorten')} className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium text-slate-400 bg-white/5 border border-white/0 hover:text-slate-200 hover:bg-white/10 hover:border-white/5 transition-all active:scale-95 duration-200 interaction-base interaction-press whitespace-nowrap shrink-0">
                                    <MessageSquare className="w-3 h-3 opacity-70" /> Shorten
                                </button>
                                <button onClick={handleRecap} className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium text-slate-400 bg-white/5 border border-white/0 hover:text-slate-200 hover:bg-white/10 hover:border-white/5 transition-all active:scale-95 duration-200 interaction-base interaction-press whitespace-nowrap shrink-0">
                                    <RefreshCw className="w-3 h-3 opacity-70" /> Recap
                                </button>
                                <button onClick={handleFollowUpQuestions} className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium text-slate-400 bg-white/5 border border-white/0 hover:text-slate-200 hover:bg-white/10 hover:border-white/5 transition-all active:scale-95 duration-200 interaction-base interaction-press whitespace-nowrap shrink-0">
                                    <HelpCircle className="w-3 h-3 opacity-70" /> Follow Up Question
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setIsScratchpadOpen((prev) => !prev)}
                                    title="Jot quick notes to merge into the meeting summary"
                                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium transition-all active:scale-95 duration-200 interaction-base interaction-press whitespace-nowrap shrink-0 ${
                                        isScratchpadOpen
                                            ? 'bg-accent-primary/15 text-accent-primary border border-accent-primary/30'
                                            : 'text-slate-400 bg-white/5 border border-white/0 hover:text-slate-200 hover:bg-white/10 hover:border-white/5'
                                    }`}
                                >
                                    <StickyNote className="w-3 h-3 opacity-80" />
                                    <span>My Notes</span>
                                    {scratchpadNotes.trim().length > 0 && (
                                        <span className="w-1.5 h-1.5 rounded-full bg-accent-primary" />
                                    )}
                                </button>
                                <button
                                    onClick={handleAnswerNow}
                                    className={`flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium transition-all active:scale-95 duration-200 interaction-base interaction-press min-w-[74px] whitespace-nowrap shrink-0 ${isManualRecording
                                        ? 'bg-red-500/10 text-red-400 ring-1 ring-red-500/20'
                                        : 'bg-white/5 text-slate-400 hover:text-emerald-400 hover:bg-emerald-500/10'
                                        }`}
                                >
                                    {isManualRecording ? (
                                        <>
                                            <div className="w-1.5 h-1.5 rounded-full bg-red-400 animate-pulse" />
                                            Stop
                                        </>
                                    ) : (
                                        <><Mic className="w-3 h-3 opacity-70" /> Voice Prompt</>
                                    )}
                                </button>
                            </div>

                            {/* Collapsible Live Scratchpad Drawer */}
                            <AnimatePresence>
                                {isScratchpadOpen && (
                                    <motion.div
                                        initial={{ opacity: 0, height: 0 }}
                                        animate={{ opacity: 1, height: 'auto' }}
                                        exit={{ opacity: 0, height: 0 }}
                                        className="overflow-hidden border-t border-white/5 bg-black/25"
                                    >
                                        <div className="px-4 py-3 space-y-2">
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="text-[10px] font-mono uppercase tracking-widest text-slate-400">
                                                    Scratchpad (merged with transcript summary)
                                                </span>
                                                <select
                                                    value={sessionTemplate}
                                                    onChange={(e) => {
                                                        const nextTemplate = e.target.value as MeetingSummaryTemplateId | '';
                                                        setSessionTemplate(nextTemplate);
                                                        window.electronAPI.setActiveSessionTemplate?.(nextTemplate || null).catch((err: unknown) => {
                                                            log.warn('Failed to set active session template:', err);
                                                        });
                                                    }}
                                                    className="bg-[#12121a] border border-white/10 rounded-lg px-2 py-1 text-[10px] text-slate-200 outline-none focus:border-accent-primary/40"
                                                    aria-label="Summary template"
                                                >
                                                    <option value="">Auto Template</option>
                                                    {MEETING_SUMMARY_TEMPLATE_ORDER.map((id) => (
                                                        <option key={id} value={id}>
                                                            {MEETING_SUMMARY_TEMPLATES[id].shortLabel}
                                                        </option>
                                                    ))}
                                                </select>
                                            </div>
                                            <textarea
                                                value={scratchpadNotes}
                                                onChange={(e) => {
                                                    const nextVal = e.target.value;
                                                    setScratchpadNotes(nextVal);
                                                    if (notesSyncTimerRef.current) {
                                                        clearTimeout(notesSyncTimerRef.current);
                                                    }
                                                    notesSyncTimerRef.current = setTimeout(() => {
                                                        window.electronAPI.setActiveSessionNotes?.(nextVal).catch((err: unknown) => {
                                                            log.warn('Failed to sync live scratchpad notes:', err);
                                                        });
                                                    }, 250);
                                                }}
                                                rows={3}
                                                placeholder="Jot rough bullets, metrics, names, or follow-ups — Ghost Writer keeps these intact and merges them with the transcript on stop."
                                                className="w-full bg-white/[0.03] border border-white/10 rounded-xl px-3 py-2 text-xs text-slate-200 placeholder:text-slate-500 outline-none focus:border-accent-primary/40 resize-none"
                                            />
                                        </div>
                                    </motion.div>
                                )}
                            </AnimatePresence>

                            {/* Input Area */}
                            <div className="p-3 pt-0">
                                <div className="relative group">
                                    {/* Latent Context Preview (Attached Screenshot) - Compact Version */}
                                    <AnimatePresence>
                                        {attachedContext.length > 0 && (
                                            <motion.div
                                                initial={{ opacity: 0, y: 10, scale: 0.95 }}
                                                animate={{ opacity: 1, y: 0, scale: 1 }}
                                                exit={{ opacity: 0, y: 10, scale: 0.95 }}
                                                className="absolute bottom-full left-0 mb-3 z-20 flex items-end gap-2"
                                            >
                                                {attachedContext.map((ctx, idx) => (
                                                    <div key={ctx.path} className="relative group/thumb">
                                                        <div className="
                                                                relative w-14 h-14 rounded-xl overflow-hidden border-2 border-white/20 
                                                                shadow-2xl ring-1 ring-black/50
                                                            ">
                                                            <img
                                                                src={ctx.preview}
                                                                alt={`Context ${idx + 1}`}
                                                                className="w-full h-full object-cover"
                                                            />
                                                            <div className="absolute inset-0 bg-black/10 group-hover/thumb:bg-transparent transition-colors" />
                                                        </div>

                                                        {/* Remove Button */}
                                                        <button
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                setAttachedContext(prev => prev.filter((_, i) => i !== idx));
                                                            }}
                                                            className="
                                                                    absolute -top-1.5 -right-1.5 w-5 h-5 
                                                                    bg-[#2A2A2A] text-white/70 hover:text-white
                                                                    border border-white/20 rounded-full 
                                                                    flex items-center justify-center 
                                                                    shadow-xl z-30 transition-all active:scale-90
                                                                "
                                                        >
                                                            <X size={10} />
                                                        </button>
                                                    </div>
                                                ))}

                                                {/* Count badge */}
                                                <div className="text-[10px] text-slate-400 font-medium pb-1">
                                                    {attachedContext.length}/{MAX_ATTACHED_IMAGES}
                                                </div>
                                            </motion.div>
                                        )}
                                    </AnimatePresence>

                                    <input
                                        ref={textInputRef}
                                        type="text"
                                        value={inputValue}
                                        onChange={(e) => setInputValue(e.target.value)}
                                        onKeyDown={(e) => e.key === 'Enter' && handleManualSubmit()}

                                        className="
                                    w-full 
                                    bg-[#1E1E1E] 
                                    hover:bg-[#252525] 
                                    focus:bg-[#1E1E1E]
                                    border border-white/5 
                                    focus:border-white/10
                                    focus:ring-1 focus:ring-white/10
                                    rounded-xl 
                                    pl-3 pr-[4.5rem] py-2.5 
                                    text-slate-200 
                                    focus:outline-none 
                                    transition-all duration-200 ease-sculpted
                                    text-[13px] leading-relaxed
                                    placeholder:text-slate-500
                                "
                                    />

                                    {/* Custom Rich Placeholder */}
                                    {!inputValue && (
                                        <div className="absolute left-3 top-1/2 -translate-y-1/2 flex items-center gap-1.5 pointer-events-none text-[13px] text-slate-400">
                                            <span>Ask anything, or</span>
                                            <div className="flex items-center gap-1 opacity-80">
                                                {activeShortcut.split('+').map((key, index, arr) => (
                                                    <React.Fragment key={index}>
                                                        <kbd className="px-1.5 py-0.5 rounded border border-white/10 bg-white/5 text-[10px] font-sans">
                                                            {key === "Ctrl" ? "Ctrl" : key === "Shift" ? "⇧" : key === "Alt" ? "Alt" : key}
                                                        </kbd>
                                                        {index < arr.length - 1 && <span className="text-[10px]">+</span>}
                                                    </React.Fragment>
                                                ))}
                                            </div>
                                            <span>for screenshot</span>
                                        </div>
                                    )}


                                    {/* Camera / Screenshot Button — always visible on the right */}
                                    <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                                        <button
                                            id="screenshot-camera-btn"
                                            title={`Take screenshot (${activeShortcut})`}
                                            onClick={async (e) => {
                                                e.preventDefault();
                                                try {
                                                    await window.electronAPI.takeScreenshot();
                                                } catch (err) {
                                                    log.error('[GhostWriter] Screenshot failed:', err);
                                                }
                                            }}
                                            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-200 hover:bg-white/10 transition-all active:scale-90"
                                        >
                                            <Camera className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                            id="overlay-send-btn"
                                            onClick={handleManualSubmit}
                                            disabled={!inputValue.trim() && attachedContext.length === 0}
                                            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-200 hover:bg-white/10 disabled:opacity-30 transition-all active:scale-90"
                                        >
                                            <CornerDownLeft className="w-3.5 h-3.5" />
                                        </button>
                                    </div>
                                </div>

                                {/* Bottom Row */}
                                <div className="flex items-center justify-between mt-3 px-0.5">
                                    <div className="flex items-center gap-1.5">
                                        <ModelSelector
                                            currentModel={currentModel}
                                            onSelectModel={handleModelSelect}
                                        />

                                        <SttProviderSelector />

                                        <div className="w-px h-3 bg-white/10 mx-1" />

                                        {/* Settings Gear */}
                                        <div className="relative">
                                            <button
                                                onClick={(e) => {
                                                    if (isSettingsOpen) {
                                                        window.electronAPI.invoke('toggle-settings-window');
                                                        return;
                                                    }

                                                    if (!contentRef.current) return;

                                                    const contentRect = contentRef.current.getBoundingClientRect();
                                                    const buttonRect = e.currentTarget.getBoundingClientRect();
                                                    const GAP = 8;

                                                    const x = window.screenX + buttonRect.left;
                                                    const y = window.screenY + contentRect.bottom + GAP;

                                                    window.electronAPI.invoke('toggle-settings-window', { x, y });
                                                }}
                                                className={`
                                            w-7 h-7 flex items-center justify-center rounded-lg 
                                            interaction-base interaction-press
                                            ${isSettingsOpen ? 'text-white bg-white/10' : 'text-slate-500 hover:text-slate-300 hover:bg-white/5'}
                                        `}
                                                title="Settings"
                                            >
                                                <SlidersHorizontal className="w-3.5 h-3.5" />
                                            </button>
                                        </div>

                                        {/* Shortcuts Info Popover */}
                                        <div className="relative">
                                            <button
                                                onClick={() => setIsShortcutsOpen(!isShortcutsOpen)}
                                                className={`
                                            w-7 h-7 flex items-center justify-center rounded-lg 
                                            interaction-base interaction-press
                                            ${isShortcutsOpen ? 'text-white bg-white/10' : 'text-slate-500 hover:text-slate-300 hover:bg-white/5'}
                                        `}
                                                title="View Keyboard Shortcuts"
                                            >
                                                <Info className="w-3.5 h-3.5" />
                                            </button>

                                            <AnimatePresence>
                                                {isShortcutsOpen && (
                                                    <motion.div
                                                        initial={{ opacity: 0, y: 8, scale: 0.95 }}
                                                        animate={{ opacity: 1, y: 0, scale: 1 }}
                                                        exit={{ opacity: 0, y: 8, scale: 0.95 }}
                                                        transition={{ duration: 0.15, ease: "easeOut" }}
                                                        className="absolute bottom-9 left-1/2 -translate-x-1/2 bg-[#18181a]/95 backdrop-blur-xl border border-white/10 rounded-2xl p-4 shadow-[0_20px_50px_rgba(0,0,0,0.6)] z-50 w-[280px] text-left"
                                                    >
                                                        <div className="flex items-center justify-between mb-3 border-b border-white/5 pb-2">
                                                            <span className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                                                                <Zap className="w-3 h-3 text-yellow-400" /> Keyboard Shortcuts
                                                            </span>
                                                            <button 
                                                                onClick={() => setIsShortcutsOpen(false)}
                                                                className="text-slate-500 hover:text-slate-300 transition-colors"
                                                            >
                                                                <X className="w-3 h-3" />
                                                            </button>
                                                        </div>
                                                        <div className="space-y-2.5 max-h-[220px] overflow-y-auto pr-1" style={{ scrollbarWidth: 'thin', scrollbarColor: '#334155 transparent' }}>
                                                            {[
                                                                { label: 'What To Answer', key: 'Ctrl+J / F8' },
                                                                { label: 'Take Screenshot', key: activeShortcut },
                                                                { label: 'Click-Through Mode', key: 'Ctrl+M' },
                                                                { label: 'Toggle Overlay Window', key: 'Ctrl+B / Alt+G' },
                                                                { label: 'Show/Center Window', key: 'Ctrl+Shift+Space' },
                                                                { label: 'Force Process Shot', key: 'Ctrl+Enter' },
                                                                { label: 'Reset/Cancel AI', key: 'Ctrl+R / Alt+C' },
                                                                { label: 'Start/End Session', key: 'F9' },
                                                                { label: 'Move Window', key: 'Ctrl+Arrows' }
                                                            ].map((shortcut, idx) => (
                                                                <div key={idx} className="flex items-center justify-between text-[11px]">
                                                                    <span className="text-slate-400 font-medium">{shortcut.label}</span>
                                                                    <kbd className="bg-white/5 border border-white/10 px-2 py-0.5 rounded text-[10px] text-slate-200 font-mono tracking-wide">
                                                                        {shortcut.key}
                                                                    </kbd>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    </motion.div>
                                                )}
                                            </AnimatePresence>
                                        </div>

                                    </div>

                                    <button
                                        onClick={handleManualSubmit}
                                        disabled={!inputValue.trim()}
                                        className={`
                                    w-7 h-7 rounded-full flex items-center justify-center 
                                    interaction-base interaction-press
                                    ${inputValue.trim()
                                                ? 'bg-[#007AFF] text-white shadow-lg shadow-blue-500/20 hover:bg-[#0071E3]'
                                                : 'bg-white/5 text-white/10 cursor-not-allowed'
                                            }
                                `}
                                    >
                                        <ArrowRight className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            </div>
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
};

export default GhostWriterInterface;
