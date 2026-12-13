import type { MeetingRecord } from '../../shared/ipcTypes';
import { getMeetingSummaryTemplate } from '../../shared/meetingTemplates';

export type ExportableMeeting = Pick<
    MeetingRecord,
    'id' | 'title' | 'date' | 'duration' | 'summary' | 'detailedSummary' | 'userNotes' | 'summaryTemplate'
>;

function formatDisplayDate(dateStr: string): string {
    const parsed = new Date(dateStr);
    if (Number.isNaN(parsed.getTime())) {
        return dateStr;
    }
    return parsed.toLocaleDateString('en-US', {
        weekday: 'short',
        year: 'numeric',
        month: 'short',
        day: 'numeric',
    });
}

export function buildMeetingExportFilename(meeting: Pick<MeetingRecord, 'title' | 'date'>): string {
    const parsed = new Date(meeting.date);
    const datePrefix = Number.isNaN(parsed.getTime())
        ? new Date().toISOString().slice(0, 10)
        : parsed.toISOString().slice(0, 10);

    const slug = (meeting.title || 'meeting-notes')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48) || 'meeting-notes';

    return `${datePrefix}-${slug}.md`;
}

export function formatMeetingAsMarkdown(meeting: ExportableMeeting): string {
    const template = getMeetingSummaryTemplate(meeting.summaryTemplate, 'meeting');
    const overview = (meeting.detailedSummary?.overview || meeting.summary || '').trim();
    const actionItems = (meeting.detailedSummary?.actionItems || []).map((item) => item.trim()).filter(Boolean);
    const keyPoints = (meeting.detailedSummary?.keyPoints || []).map((item) => item.trim()).filter(Boolean);
    const actionItemsTitle = meeting.detailedSummary?.actionItemsTitle || template.actionItemsTitle;
    const keyPointsTitle = meeting.detailedSummary?.keyPointsTitle || template.keyPointsTitle;
    const userNotes = (meeting.userNotes || '').trim();

    const sections: string[] = [
        `# ${meeting.title || 'Untitled Meeting'}`,
        '',
        `- **Date:** ${formatDisplayDate(meeting.date)}`,
        `- **Duration:** ${meeting.duration || '—'}`,
        `- **Template:** ${template.label}`,
    ];

    if (overview) {
        sections.push('', '## Overview', '', overview);
    }

    if (keyPoints.length > 0) {
        sections.push('', `## ${keyPointsTitle}`, '', ...keyPoints.map((item) => `- ${item}`));
    }

    if (actionItems.length > 0) {
        sections.push('', `## ${actionItemsTitle}`, '', ...actionItems.map((item) => `- [ ] ${item}`));
    }

    if (userNotes) {
        sections.push('', '## My Scratchpad Notes', '', userNotes);
    }

    return `${sections.join('\n').trim()}\n`;
}

export function formatMeetingAsSlack(meeting: ExportableMeeting): string {
    const template = getMeetingSummaryTemplate(meeting.summaryTemplate, 'meeting');
    const overview = (meeting.detailedSummary?.overview || meeting.summary || '').trim();
    const actionItems = (meeting.detailedSummary?.actionItems || []).map((item) => item.trim()).filter(Boolean);
    const keyPoints = (meeting.detailedSummary?.keyPoints || []).map((item) => item.trim()).filter(Boolean);
    const actionItemsTitle = meeting.detailedSummary?.actionItemsTitle || template.actionItemsTitle;
    const keyPointsTitle = meeting.detailedSummary?.keyPointsTitle || template.keyPointsTitle;
    const userNotes = (meeting.userNotes || '').trim();

    const blocks: string[] = [
        `*${meeting.title || 'Untitled Meeting'}* (${formatDisplayDate(meeting.date)} · ${meeting.duration || '—'})`,
    ];

    if (overview) {
        blocks.push('', `*Overview*`, overview);
    }

    if (keyPoints.length > 0) {
        blocks.push('', `*${keyPointsTitle}*`, ...keyPoints.map((item) => `• ${item}`));
    }

    if (actionItems.length > 0) {
        blocks.push('', `*${actionItemsTitle}*`, ...actionItems.map((item) => `☐ ${item}`));
    }

    if (userNotes) {
        blocks.push('', `*My Notes*`, userNotes);
    }

    return blocks.join('\n').trim();
}
