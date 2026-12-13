import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { migrateDatabase, LATEST_DATABASE_VERSION } from '../../electron/db/migrations/DatabaseMigrator';
import {
    buildMeetingExportFilename,
    formatMeetingAsMarkdown,
    formatMeetingAsSlack,
} from '../../src/lib/meetingExport';

describe('meeting export formatters and migration v6', () => {
    it('formats Markdown with checklist action items, template, and scratchpad notes', () => {
        const md = formatMeetingAsMarkdown({
            id: 'm-123',
            title: 'Architecture Review: Storage v2',
            date: '2026-12-13T18:00:00.000Z',
            duration: '24:10',
            summary: 'Aligned on SQLite local vectors.',
            summaryTemplate: 'tech_review',
            userNotes: 'budget cap $4,500\nSam owns benchmarks',
            detailedSummary: {
                overview: 'Aligned on keeping local SQLite vector search.',
                keyPoints: ['Cosine search runs locally on CPU under 50ms'],
                actionItems: ['Sam to run p99 benchmark by Wednesday'],
            },
        });

        expect(md).toContain('# Architecture Review: Storage v2');
        expect(md).toContain('- **Template:** Architecture & Tech Review');
        expect(md).toContain('## Architecture Decisions & Trade-Offs');
        expect(md).toContain('## Engineering Action Items');
        expect(md).toContain('- [ ] Sam to run p99 benchmark by Wednesday');
        expect(md).toContain('## My Scratchpad Notes');
        expect(md).toContain('budget cap $4,500');
    });

    it('formats Slack mrkdwn cleanly and sanitizes export filenames', () => {
        const slack = formatMeetingAsSlack({
            id: 'm-456',
            title: 'Weekly 1:1 / Q4 Goals',
            date: '2026-12-13T18:00:00.000Z',
            duration: '15:00',
            summary: 'Checked progress.',
            summaryTemplate: 'one_on_one',
            detailedSummary: {
                overview: 'Reviewed Q4 goals and growth areas.',
                keyPoints: ['Shipping v1.2.0 on schedule'],
                actionItems: ['Prepare career ladder doc'],
            },
        });

        expect(slack).toContain('*Weekly 1:1 / Q4 Goals*');
        expect(slack).toContain('*Feedback, Goals & Alignment*');
        expect(slack).toContain('☐ Prepare career ladder doc');
        expect(buildMeetingExportFilename({
            title: 'Weekly 1:1 / Q4 Goals!',
            date: '2026-12-13T18:00:00.000Z',
        })).toBe('2026-12-13-weekly-1-1-q4-goals.md');
    });

    it('applies SQLite migration v6 to add user_notes and summary_template cleanly', () => {
        const db = new Database(':memory:');
        try {
            const result = migrateDatabase(db, ':memory:', {
                info: () => undefined,
                error: () => undefined,
            });
            expect(result.toVersion).toBe(LATEST_DATABASE_VERSION);
            expect(LATEST_DATABASE_VERSION).toBeGreaterThanOrEqual(6);

            const columns = (db.prepare('PRAGMA table_info(meetings)').all() as Array<{ name: string }>).map(
                (col) => col.name
            );
            expect(columns).toContain('user_notes');
            expect(columns).toContain('summary_template');
        } finally {
            db.close();
        }
    });
});
