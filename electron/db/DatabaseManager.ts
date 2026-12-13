
import Database from 'better-sqlite3';
import path from 'path';
import { app } from 'electron';
import fs from 'fs';
import { logger, ModuleLogger } from '../utils/logger';
import { normalizeUserProfile } from '../utils/userIdentity';
import type { AudioSource, SpeakerRole } from '../../shared/meetingTypes';
import type { MeetingSummaryTemplateId } from '../../shared/meetingTemplates';
import { migrateDatabase } from './migrations/DatabaseMigrator';
const log = logger.createChild('DatabaseManager');

// Interfaces for our data objects
export interface Meeting {
    id: string;
    title: string;
    date: string; // ISO string
    duration: string;
    summary: string;
    detailedSummary?: {
        overview?: string;
        actionItems: string[];
        keyPoints: string[];
        actionItemsTitle?: string;
        keyPointsTitle?: string;
    };
    transcript?: Array<{
        segmentId?: string;
        speaker: SpeakerRole | string;
        text: string;
        timestamp: number;
        startTimestamp?: number;
        endTimestamp?: number;
        source?: AudioSource;
        sttProvider?: string;
        diarizationProvider?: string | null;
        speakerId?: string | null;
        speakerConfidence?: number | null;
        confidence?: number;
        overlap?: boolean;
        final?: boolean;
    }>;
    usage?: Array<{
        type: 'assist' | 'followup' | 'chat' | 'followup_questions';
        timestamp: number;
        question?: string;
        answer?: string;
        items?: string[];
    }>;
    calendarEventId?: string;
    source?: 'manual' | 'calendar';
    isProcessed?: boolean;
    screenshots?: string[];
    context_json?: string;
    userNotes?: string;
    summaryTemplate?: MeetingSummaryTemplateId;
}

export interface TokenUsage {
    id?: number;
    provider: string;
    model: string;
    inputTokens: number;
    outputTokens: number;
    cost: number;
    timestamp: Date;
    sessionId?: string;
}

export interface UserProfile {
    fullName: string;
    preferredName?: string;
    email?: string;
    normalizedEmail?: string;
    currentRole?: string;
    company?: string;
    targetRole?: string;
    createdAt?: string;
    updatedAt?: string;
}

export interface UserProfileSaveResult {
    success: boolean;
    error?: string;
    profile?: UserProfile;
}

interface UserProfileRow {
    full_name: string;
    preferred_name?: string | null;
    email?: string | null;
    email_normalized?: string | null;
    current_role?: string | null;
    company?: string | null;
    target_role?: string | null;
    created_at?: string;
    updated_at?: string;
}

interface MeetingRow {
    id: string;
    title: string;
    created_at: string;
    duration_ms: number;
    summary_json?: string | null;
    calendar_event_id?: string | null;
    source?: string | null;
    screenshots_json?: string | null;
    context_json?: string | null;
    user_notes?: string | null;
    summary_template?: string | null;
}

interface TranscriptRow {
    segment_id?: string | null;
    speaker: string;
    content: string;
    timestamp_ms: number;
    start_timestamp_ms?: number | null;
    end_timestamp_ms?: number | null;
    source?: AudioSource | null;
    stt_provider?: string | null;
    diarization_provider?: string | null;
    speaker_id?: string | null;
    speaker_confidence?: number | null;
    transcript_confidence?: number | null;
    overlap?: number | null;
    is_final?: number | null;
}

interface AiInteractionRow {
    type: NonNullable<Meeting['usage']>[number]['type'];
    timestamp: number;
    user_query?: string | null;
    ai_response?: string | null;
    metadata_json?: string | null;
}

interface TokenUsageRow {
    id: number;
    provider: string;
    model: string;
    input_tokens: number;
    output_tokens: number;
    cost: number;
    timestamp: string;
    session_id?: string | null;
}

export class DatabaseManager {
    private static instance: DatabaseManager;
    private db: Database.Database | null = null;
    private dbPath: string;
    private log: ModuleLogger;

    private constructor() {
        this.log = logger.createChild('DatabaseManager');
        const userDataPath = app.getPath('userData');
        this.dbPath = path.join(userDataPath, 'ghost-writer.db');
        this.init();
    }

    public static getInstance(): DatabaseManager {
        if (!DatabaseManager.instance) {
            DatabaseManager.instance = new DatabaseManager();
        }
        return DatabaseManager.instance;
    }

    private init() {
        try {
            // Initializing database
            // Ensure directory exists (though userData usually does)
            const dir = path.dirname(this.dbPath);
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }

            this.db = new Database(this.dbPath);
            this.db.pragma('foreign_keys = ON');
            const migrationResult = migrateDatabase(this.db, this.dbPath, this.log);
            if (migrationResult.applied.length > 0) {
                this.log.info('Database migrations completed', { ...migrationResult });
            }
        } catch (error) {
            this.log.error('Failed to initialize database', error);
            throw error;
        }
    }

    private deleteScreenshotFiles(paths: string[]): void {
        for (const screenshotPath of paths) {
            if (!screenshotPath) continue;
            try {
                if (fs.existsSync(screenshotPath)) {
                    fs.unlinkSync(screenshotPath);
                }
            } catch (error) {
                log.warn(`Failed to delete screenshot ${screenshotPath}:`, error);
            }
        }
    }

    // ============================================
    // Public API
    // ============================================

    public getUserProfile(): UserProfile | null {
        if (!this.db) return null;

        const row = this.db.prepare(`
            SELECT full_name, preferred_name, email, email_normalized, current_role, company, target_role, created_at, updated_at
            FROM user_profile
            WHERE id = 1
        `).get() as UserProfileRow | undefined;

        if (!row) return null;

        return {
            fullName: row.full_name,
            preferredName: row.preferred_name || '',
            email: row.email || '',
            normalizedEmail: row.email_normalized || row.email || '',
            currentRole: row.current_role || '',
            company: row.company || '',
            targetRole: row.target_role || '',
            createdAt: row.created_at,
            updatedAt: row.updated_at
        };
    }

    public saveUserProfile(profile: UserProfile): UserProfileSaveResult {
        if (!this.db) return { success: false, error: 'Local database is unavailable.' };

        const normalized = normalizeUserProfile(profile);
        if (!normalized.success) {
            return { success: false, error: 'error' in normalized ? normalized.error : 'Invalid profile.' };
        }

        const now = new Date().toISOString();

        try {
            const existing = this.getUserProfile();
            this.db.prepare(`
                INSERT INTO user_profile (
                    id,
                    full_name,
                    preferred_name,
                    email,
                    email_normalized,
                    current_role,
                    company,
                    target_role,
                    created_at,
                    updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    full_name = excluded.full_name,
                    preferred_name = excluded.preferred_name,
                    email = excluded.email,
                    email_normalized = excluded.email_normalized,
                    current_role = excluded.current_role,
                    company = excluded.company,
                    target_role = excluded.target_role,
                    updated_at = excluded.updated_at
            `).run(
                1,
                normalized.profile.fullName,
                normalized.profile.preferredName || null,
                normalized.profile.email,
                normalized.profile.normalizedEmail,
                normalized.profile.currentRole || null,
                normalized.profile.company || null,
                normalized.profile.targetRole || null,
                existing?.createdAt || now,
                now
            );

            const savedProfile = this.getUserProfile();
            return { success: true, profile: savedProfile || undefined };
        } catch (error) {
            log.error('Failed to save user profile:', error);
            return { success: false, error: error instanceof Error ? error.message : 'Failed to save profile.' };
        }
    }

    public saveMeeting(meeting: Meeting, startTimeMs: number, durationMs: number) {
        if (!this.db) {
            log.error('DB not initialized');
            return;
        }

        const insertMeeting = this.db.prepare(`
            INSERT OR REPLACE INTO meetings (id, title, start_time, duration_ms, summary_json, created_at, calendar_event_id, source, is_processed, screenshots_json, context_json, user_notes, summary_template)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);

        const insertTranscript = this.db.prepare(`
            INSERT INTO transcripts (
                meeting_id,
                speaker,
                content,
                timestamp_ms,
                segment_id,
                start_timestamp_ms,
                end_timestamp_ms,
                source,
                stt_provider,
                diarization_provider,
                speaker_id,
                speaker_confidence,
                transcript_confidence,
                overlap,
                is_final
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);

        const insertInteraction = this.db.prepare(`
            INSERT INTO ai_interactions (meeting_id, type, timestamp, user_query, ai_response, metadata_json)
            VALUES (?, ?, ?, ?, ?, ?)
        `);

        const summaryJson = JSON.stringify({
            legacySummary: meeting.summary,
            detailedSummary: meeting.detailedSummary
        });

        const runTransaction = this.db.transaction(() => {
            // 1. Insert Meeting
            insertMeeting.run(
                meeting.id,
                meeting.title,
                startTimeMs,
                durationMs,
                summaryJson,
                meeting.date, // Using the ISO string as created_at for sorting simply
                meeting.calendarEventId || null,
                meeting.source || 'manual',
                meeting.isProcessed ? 1 : 0,
                JSON.stringify(meeting.screenshots || []),
                meeting.context_json || null,
                meeting.userNotes || '',
                meeting.summaryTemplate || null
            );

            // 2. Insert Transcript
            if (meeting.transcript) {
                for (const segment of meeting.transcript) {
                    insertTranscript.run(
                        meeting.id,
                        segment.speaker,
                        segment.text,
                        segment.timestamp,
                        segment.segmentId || null,
                        segment.startTimestamp ?? segment.timestamp,
                        segment.endTimestamp ?? segment.timestamp,
                        segment.source || null,
                        segment.sttProvider || null,
                        segment.diarizationProvider || null,
                        segment.speakerId || null,
                        segment.speakerConfidence ?? null,
                        segment.confidence ?? null,
                        segment.overlap ? 1 : 0,
                        segment.final === false ? 0 : 1
                    );
                }
            }

            // 3. Insert Interactions
            if (meeting.usage) {
                for (const usage of meeting.usage) {
                    let metadata = null;
                    if (usage.items) {
                        metadata = JSON.stringify(usage.items);
                    } else if (usage.type === 'followup_questions' && usage.answer) {
                        // Sometimes answer is the array for questions, or we store it in metadata
                        // In intelligence manager we pushed: { type: 'followup_questions', answer: fullQuestions }
                        // Let's store that 'answer' (array) in metadata for this type
                        if (Array.isArray(usage.answer)) {
                            metadata = JSON.stringify(usage.answer);
                        }
                    }

                    // Normalization
                    const answerText = Array.isArray(usage.answer) ? null : usage.answer || null;
                    const queryText = usage.question || null;

                    insertInteraction.run(
                        meeting.id,
                        usage.type,
                        usage.timestamp,
                        queryText,
                        answerText,
                        metadata
                    );
                }
            }
        });

        try {
            runTransaction();
            // Successfully saved meeting
        } catch (err) {
            log.error(`Failed to save meeting ${meeting.id}`, err);
            throw err;
        }
    }

    public updateMeetingTitle(id: string, title: string): boolean {
        if (!this.db) return false;
        try {
            const stmt = this.db.prepare('UPDATE meetings SET title = ? WHERE id = ?');
            const info = stmt.run(title, id);
            return info.changes > 0;
        } catch (error) {
            log.error(`Failed to update title for meeting ${id}:`, error);
            return false;
        }
    }

    public updateMeetingUserNotes(id: string, userNotes: string): boolean {
        if (!this.db) return false;
        try {
            const stmt = this.db.prepare('UPDATE meetings SET user_notes = ? WHERE id = ?');
            const info = stmt.run(userNotes, id);
            return info.changes > 0;
        } catch (error) {
            log.error(`Failed to update user notes for meeting ${id}:`, error);
            return false;
        }
    }

    public updateMeetingTemplate(id: string, templateId: MeetingSummaryTemplateId): boolean {
        if (!this.db) return false;
        try {
            const stmt = this.db.prepare('UPDATE meetings SET summary_template = ? WHERE id = ?');
            const info = stmt.run(templateId, id);
            return info.changes > 0;
        } catch (error) {
            log.error(`Failed to update summary template for meeting ${id}:`, error);
            return false;
        }
    }

    public updateMeetingSummary(id: string, updates: { overview?: string, actionItems?: string[], keyPoints?: string[], actionItemsTitle?: string, keyPointsTitle?: string }): boolean {
        if (!this.db) return false;

        try {
            // 1. Get current summary_json
            const row = this.db.prepare('SELECT summary_json FROM meetings WHERE id = ?').get(id) as { summary_json?: string | null } | undefined;
            if (!row) return false;

            const existingData = JSON.parse(row.summary_json || '{}');
            const currentDetailed = existingData.detailedSummary || {};

            // 2. Merge updates
            const newDetailed = {
                ...currentDetailed,
                ...updates
            };

            // Should likely filter out undefined updates if spread doesn't handle them how we want, 
            // but spread over undefined is fine. We want to overwrite if provided.
            // If updates.overview is empty string, it overwrites. 
            // If updates.overview is undefined, we use ...updates trick:
            // Actually spread only includes own enumerable properties. If I pass { overview: "new" }, it works.

            // However, we need to be careful not to wipe legacySummary if it exists
            const newData = {
                ...existingData,
                detailedSummary: newDetailed
            };

            const jsonStr = JSON.stringify(newData);

            // 3. Write back
            const stmt = this.db.prepare('UPDATE meetings SET summary_json = ? WHERE id = ?');
            const info = stmt.run(jsonStr, id);
            return info.changes > 0;

        } catch (error) {
            log.error(`Failed to update summary for meeting ${id}:`, error);
            return false;
        }
    }

    public getRecentMeetings(limit: number = 50): Meeting[] {
        if (!this.db) return [];

        const stmt = this.db.prepare(`
            SELECT * FROM meetings 
            ORDER BY created_at DESC 
            LIMIT ?
        `);

        const rows = stmt.all(limit) as MeetingRow[];

        return rows.map(row => {
            const summaryData = JSON.parse(row.summary_json || '{}');

            // Format duration string if needed, but we typically store ms
            // Let's recreate the 'duration' string "MM:SS" from duration_ms
            const minutes = Math.floor(row.duration_ms / 60000);
            const seconds = Math.floor((row.duration_ms % 60000) / 1000);
            const durationStr = `${minutes}:${seconds.toString().padStart(2, '0')}`;

            return {
                id: row.id,
                title: row.title,
                date: row.created_at, // Use the stored ISO string
                duration: durationStr,
                summary: summaryData.legacySummary || '',
                detailedSummary: summaryData.detailedSummary,
                calendarEventId: row.calendar_event_id ?? undefined,
                source: row.source === 'calendar' ? 'calendar' : 'manual',
                // We don't load full transcript/usage for list view to keep it light
                transcript: [] as NonNullable<Meeting['transcript']>,
                usage: [] as NonNullable<Meeting['usage']>,
                screenshots: [] as string[],
                context_json: row.context_json ?? undefined,
                userNotes: row.user_notes ?? '',
                summaryTemplate: (row.summary_template as MeetingSummaryTemplateId | null | undefined) ?? undefined
            };
        });
    }

    public getMeetingDetails(id: string): Meeting | null {
        if (!this.db) return null;

        const meetingStmt = this.db.prepare('SELECT * FROM meetings WHERE id = ?');
        const meetingRow = meetingStmt.get(id) as MeetingRow | undefined;

        if (!meetingRow) return null;

        // Get Transcript
        const transcriptStmt = this.db.prepare('SELECT * FROM transcripts WHERE meeting_id = ? ORDER BY timestamp_ms ASC');
        const transcriptRows = transcriptStmt.all(id) as TranscriptRow[];

        // Get Usage
        const usageStmt = this.db.prepare('SELECT * FROM ai_interactions WHERE meeting_id = ? ORDER BY timestamp ASC');
        const usageRows = usageStmt.all(id) as AiInteractionRow[];

        // Reconstruct
        const summaryData = JSON.parse(meetingRow.summary_json || '{}');
        const screenshotsArray = JSON.parse(meetingRow.screenshots_json || '[]');
        const minutes = Math.floor(meetingRow.duration_ms / 60000);
        const seconds = Math.floor((meetingRow.duration_ms % 60000) / 1000);
        const durationStr = `${minutes}:${seconds.toString().padStart(2, '0')}`;

        const transcript = transcriptRows.map(row => ({
            segmentId: row.segment_id || undefined,
            speaker: row.speaker,
            text: row.content,
            timestamp: row.timestamp_ms,
            startTimestamp: row.start_timestamp_ms ?? row.timestamp_ms,
            endTimestamp: row.end_timestamp_ms ?? row.timestamp_ms,
            source: row.source || undefined,
            sttProvider: row.stt_provider || undefined,
            diarizationProvider: row.diarization_provider || null,
            speakerId: row.speaker_id || null,
            speakerConfidence: row.speaker_confidence ?? null,
            confidence: row.transcript_confidence ?? undefined,
            overlap: Boolean(row.overlap),
            final: row.is_final !== 0,
        }));

        const usage = usageRows.map(row => {
            let items: string[] | undefined;
            let answer = row.ai_response;

            if (row.metadata_json) {
                try {
                    const parsed = JSON.parse(row.metadata_json);
                    if (Array.isArray(parsed)) {
                        items = parsed;
                        // Special case: for 'followup_questions', earlier we treated 'answer' as the array in memory
                        // UI expects appropriate field. If type is 'followup_questions', usually answer is null and items has the questions.
                    }
                } catch { }
            }

            return {
                type: row.type,
                timestamp: row.timestamp,
                question: row.user_query,
                answer: answer,
                items: items
            };
        });

        return {
            id: meetingRow.id,
            title: meetingRow.title,
            date: meetingRow.created_at,
            duration: durationStr,
            summary: summaryData.legacySummary || '',
            detailedSummary: summaryData.detailedSummary,
            calendarEventId: meetingRow.calendar_event_id ?? undefined,
            source: meetingRow.source === 'calendar' ? 'calendar' : 'manual',
            transcript: transcript,
            usage: usage,
            screenshots: screenshotsArray,
            context_json: meetingRow.context_json ?? undefined,
            userNotes: meetingRow.user_notes ?? '',
            summaryTemplate: (meetingRow.summary_template as MeetingSummaryTemplateId | null | undefined) ?? undefined
        };
    }

    public meetingExists(id: string): boolean {
        if (!this.db) return false;
        const row = this.db.prepare('SELECT 1 FROM meetings WHERE id = ? LIMIT 1').get(id);
        return !!row;
    }

    public deleteMeeting(id: string): boolean {
        if (!this.db) return false;

        try {
            const row = this.db.prepare('SELECT screenshots_json FROM meetings WHERE id = ?').get(id) as { screenshots_json?: string | null } | undefined;
            const stmt = this.db.prepare('DELETE FROM meetings WHERE id = ?');
            const info = stmt.run(id);
            log.info(`Deleted meeting ${id}. Changes: ${info.changes}`);
            if (info.changes > 0 && row?.screenshots_json) {
                try {
                    const screenshots = JSON.parse(row.screenshots_json || '[]');
                    if (Array.isArray(screenshots)) {
                        this.deleteScreenshotFiles(screenshots);
                    }
                } catch {
                    // Ignore malformed screenshot metadata during cleanup.
                }
            }
            return info.changes > 0;
        } catch (error) {
            log.error(`Failed to delete meeting ${id}:`, error);
            return false;
        }
    }

    public getUnprocessedMeetings(): Meeting[] {
        if (!this.db) return [];

        // is_processed = 0 means false
        const stmt = this.db.prepare(`
            SELECT * FROM meetings 
            WHERE is_processed = 0 
            ORDER BY created_at DESC
        `);

        const rows = stmt.all() as MeetingRow[];

        return rows.map(row => {
            // Reconstruct minimal meeting object for processing
            // We mainly need ID to fetch transcripts later
            const summaryData = JSON.parse(row.summary_json || '{}');
            const minutes = Math.floor(row.duration_ms / 60000);
            const seconds = Math.floor((row.duration_ms % 60000) / 1000);
            const durationStr = `${minutes}:${seconds.toString().padStart(2, '0')}`;

            return {
                id: row.id,
                title: row.title,
                date: row.created_at,
                duration: durationStr,
                summary: summaryData.legacySummary || '',
                detailedSummary: summaryData.detailedSummary,
                calendarEventId: row.calendar_event_id ?? undefined,
                source: row.source === 'calendar' ? 'calendar' : 'manual',
                isProcessed: false,
                transcript: [] as NonNullable<Meeting['transcript']>, // Fetched separately via getMeetingDetails or manually if needed
                usage: [] as NonNullable<Meeting['usage']>
            };
        });
    }

    public clearAllData(): boolean {
        if (!this.db) return false;

        try {
            const meetingRows = this.db.prepare('SELECT screenshots_json FROM meetings').all() as Array<{ screenshots_json?: string | null }>;
            for (const row of meetingRows) {
                try {
                    const screenshots = JSON.parse(row.screenshots_json || '[]');
                    if (Array.isArray(screenshots)) {
                        this.deleteScreenshotFiles(screenshots);
                    }
                } catch {
                    // Ignore malformed screenshot metadata during cleanup.
                }
            }

            // Clear all tables (order matters due to foreign keys, but SQLite handles with ON DELETE CASCADE)
            this.db.exec('DELETE FROM embedding_queue');
            this.db.exec('DELETE FROM chunk_summaries');
            this.db.exec('DELETE FROM chunks');
            this.db.exec('DELETE FROM ai_interactions');
            this.db.exec('DELETE FROM transcripts');
            this.db.exec('DELETE FROM meetings');
            this.db.exec('DELETE FROM user_profile');

            const meetingScreenshotDir = path.join(app.getPath('userData'), 'meeting_screenshots');
            if (fs.existsSync(meetingScreenshotDir)) {
                fs.rmSync(meetingScreenshotDir, { recursive: true, force: true });
            }

            // All data cleared
            return true;
        } catch (error) {
            log.error('Failed to clear all data:', error);
            return false;
        }
    }

    public seedDemoMeeting() {
        if (!this.db) return;

        // Check if demo meeting already exists
        const existing = this.db.prepare('SELECT id FROM meetings WHERE id = ?').get('demo-meeting');
        if (existing) {
            log.info('Demo meeting already exists, overwriting with latest version.');
            this.deleteMeeting('demo-meeting');
        }

        const demoId = 'demo-meeting';

        // Set date to today 9:30 AM
        const today = new Date();
        today.setHours(9, 30, 0, 0);

        const durationMs = 300000; // 5 min

        const summaryMarkdown = `# Overview

Ghost Writer is a real-time AI meeting assistant designed to help you stay focused, informed, and fast-moving during calls. Get live insights while you speak, instant answers to questions, and structured notes after every meeting.

# Getting Started

### Start a Session
Click **Start Session** from the dashboard.
Join a scheduled meeting and start directly from the meeting notification.

### During a Meeting
- Use the **five quick action buttons** for real-time assistance
- Show or hide Ghost Writer at any time:
  - **Mac**: Cmd + B
  - **Windows**: Ctrl + B
- Move the widget anywhere on your screen by hovering over the top pill and dragging

# Main Features

## Five Quick Action Buttons
- **What to answer**: Instantly generates a context-aware response to the current topic.
- **Shorten**: Refines the last suggested answer to be more concise and natural.
- **Recap**: Generates a comprehensive summary of the conversation so far.
- **Follow Up Question**: Suggests strategic questions you can ask to drive the conversation.
- **Answer**: Manually trigger a response or use voice input to ask specific questions.

## Meeting Insights (Launcher)
- **Smart Note Taking**: Automatically captures key points, action items,
- **Summary**: A concise high-level brief of the entire meeting.
- **Transcript**: Full real-time speech-to-text transcript, available during and after the call.
- **Usage**: Track your interaction history and see how Ghost Writer assisted you.

## Live Insights
Click **Live Insights** during a call to view:
- Real-time questions and prompts
- Detected keywords and topics
- Context-aware suggestions based on the conversation
- Click any insight to get an instant response.

## AI Chat
- Type your question and press **Enter** or click **Submit**
- Enable **Smart Mode** for advanced reasoning and coding assistance

# Key Shortcuts
- **Draft Answer**: \`Ctrl + J\` (or **What to answer?**)
- **Capture Screenshot**: \`Ctrl + H\`
- **Toggle Overlay**: \`Ctrl + B\`
- **Start / Stop Meeting**: \`F9\`

# Privacy & Meeting Modes
Ghost Writer is local-first and free to use with no account required. Audio, transcripts, and notes stay on your PC unless you choose a cloud AI or speech provider, and telemetry is OFF by default.
- **This PC**: Captures system loopback audio and your microphone as separate channels with built-in echo suppression.
- **Another device**: Captures your room microphone and uses speaker processing with your optional local voice profile.
- **Window Privacy**: Overlay visibility controls can reduce capture in supported screen-sharing setups, though exact behavior depends on your meeting client. Use responsibly with appropriate consent.

# Quick Setup

1. Open **Settings**
2. **AI Models / Credentials**: Connect local **Ollama** for 100% offline inference, or add your own API key (Gemini, Groq, OpenAI, Claude, OpenRouter, NVIDIA, DeepSeek).
3. **Audio & Speech**: Choose offline **Local Native STT** (1-click Parakeet / Moonshine / Whisper download) or enter a **Deepgram** API key.
4. **Context Grounding**: Add your Resume, Job Description, Project Knowledge, or Session Agenda to ground every answer in your real background.

# Support

Report bugs or request features at:
https://github.com/lazylabsai/Ghost_Writer/issues`;

        const demoMeeting: Meeting = {
            id: demoId,
            title: "Ghost Writer Demo & Guide",
            date: today.toISOString(),
            duration: "5:00",
            summary: "An interactive demonstration showcasing Ghost Writer's core functionality, including stealth overlays, live transcription, and actionable insights.",
            detailedSummary: {
                overview: summaryMarkdown,
                actionItems: [
                    "Navigate to Settings and add a free Gemini or Groq API key, or install Ollama.",
                    "Verify your Microphone and System Audio inputs in the Audio tab.",
                    "Trigger 'What to answer' or 'Recap' during a mock session to test latency."
                ],
                keyPoints: [
                    "Ghost Writer uses Temporal RAG to track conversational history and avoid repetitive answers.",
                    "The glassmorphic overlay sits invisibly atop your other windows.",
                    "Real-time interim transcripts enable suggestion generation before the speaker finishes their sentence."
                ]
            },
            transcript: [
                { speaker: 'interviewer', text: "Welcome to Ghost Writer! Let me show you how it works.", timestamp: 0 },
                { speaker: 'user', text: "Thanks! I'm excited to try it out.", timestamp: 5000 },
                { speaker: 'interviewer', text: "You have 5 quick action buttons. 'What to answer' listens to the conversation and suggests what you should say.", timestamp: 10000 },
                { speaker: 'user', text: "That sounds helpful for interviews.", timestamp: 18000 },
                { speaker: 'interviewer', text: "Check out the 'How to Use' section in the notes for API setup instructions.", timestamp: 20000 },
                { speaker: 'interviewer', text: "'Shorten' condenses the last response. 'Recap' summarizes the entire conversation so far.", timestamp: 22000 },
                { speaker: 'user', text: "What about the other buttons?", timestamp: 30000 },
                { speaker: 'interviewer', text: "'Follow Up Questions' suggests questions you can ask. 'Answer' lets you speak a question and get an instant response.", timestamp: 35000 },
                { speaker: 'user', text: "Can I take screenshots during calls?", timestamp: 45000 },
                { speaker: 'interviewer', text: "Yes! Press Cmd+H for full screen or Cmd+Shift+H to select an area. The AI will analyze it and help you.", timestamp: 50000 },
                { speaker: 'user', text: "How do I hide Ghost Writer during screen share?", timestamp: 60000 },
                { speaker: 'interviewer', text: "Press Ctrl+B on Windows to toggle visibility. Ghost Mode may reduce capture in supported tools, but it is not guaranteed; test your exact screen-sharing setup first.", timestamp: 65000 },
                { speaker: 'user', text: "This is amazing. What happens after the call?", timestamp: 75000 },
                { speaker: 'interviewer', text: "You get detailed meeting notes with action items, key points, full transcript, and a log of all AI interactions.", timestamp: 80000 }
            ],
            usage: [
                { type: 'assist', timestamp: 15000, question: 'What features does Ghost Writer have?', answer: 'Ghost Writer offers 5 quick action buttons, screenshot analysis, real-time transcription, and comprehensive meeting notes.' },
                { type: 'followup', timestamp: 40000, question: 'How do the action buttons work?', answer: 'Each button serves a specific purpose: suggest answers, shorten responses, recap conversations, generate follow-up questions, or get instant voice-to-answer responses.' }
            ],
            isProcessed: true
        };

        this.saveMeeting(demoMeeting, today.getTime(), durationMs);
        // Seeded demo meeting
    }

    // Token Usage Tracking Methods
    public saveTokenUsage(usage: TokenUsage): void {
        if (!this.db) return;

        const stmt = this.db.prepare(`
            INSERT INTO token_usage (provider, model, input_tokens, output_tokens, cost, timestamp, session_id)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        `);

        stmt.run(
            usage.provider,
            usage.model,
            usage.inputTokens,
            usage.outputTokens,
            usage.cost,
            usage.timestamp.toISOString(),
            usage.sessionId || null
        );
    }

    public getTokenUsage(days: number = 30): TokenUsage[] {
        if (!this.db) return [];

        const cutoffDate = new Date();
        cutoffDate.setDate(cutoffDate.getDate() - days);

        const stmt = this.db.prepare(`
            SELECT * FROM token_usage
            WHERE timestamp >= ?
            ORDER BY timestamp DESC
        `);

        const rows = stmt.all(cutoffDate.toISOString()) as TokenUsageRow[];
        return rows.map(row => ({
            id: row.id,
            provider: row.provider,
            model: row.model,
            inputTokens: row.input_tokens,
            outputTokens: row.output_tokens,
            cost: row.cost,
            timestamp: new Date(row.timestamp),
            sessionId: row.session_id ?? undefined
        }));
    }

    public getTokenUsageForSession(sessionId: string): TokenUsage[] {
        if (!this.db) return [];

        const stmt = this.db.prepare(`
            SELECT * FROM token_usage
            WHERE session_id = ?
            ORDER BY timestamp DESC
        `);

        const rows = stmt.all(sessionId) as TokenUsageRow[];
        return rows.map(row => ({
            id: row.id,
            provider: row.provider,
            model: row.model,
            inputTokens: row.input_tokens,
            outputTokens: row.output_tokens,
            cost: row.cost,
            timestamp: new Date(row.timestamp),
            sessionId: row.session_id ?? undefined
        }));
    }
}
