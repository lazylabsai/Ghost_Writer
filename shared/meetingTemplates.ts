export type MeetingSummaryTemplateId =
    | 'general'
    | 'one_on_one'
    | 'standup'
    | 'tech_review'
    | 'sales_client'
    | 'interview_debrief';

export interface MeetingSummaryTemplateDefinition {
    id: MeetingSummaryTemplateId;
    label: string;
    shortLabel: string;
    description: string;
    actionItemsTitle: string;
    keyPointsTitle: string;
    promptFocus: string;
}

export const MEETING_SUMMARY_TEMPLATE_ORDER: readonly MeetingSummaryTemplateId[] = [
    'general',
    'one_on_one',
    'standup',
    'tech_review',
    'sales_client',
    'interview_debrief',
];

export const MEETING_SUMMARY_TEMPLATES: Record<MeetingSummaryTemplateId, MeetingSummaryTemplateDefinition> = {
    general: {
        id: 'general',
        label: 'General Meeting',
        shortLabel: 'General',
        description: 'Balanced executive overview, decisions, blockers, and owned action items.',
        actionItemsTitle: 'Action Items',
        keyPointsTitle: 'Key Decisions & Points',
        promptFocus:
            'Capture a crisp executive overview, concrete decisions and risks under decisions, and explicitly owned actionItems.',
    },
    one_on_one: {
        id: 'one_on_one',
        label: '1:1 Check-In',
        shortLabel: '1:1',
        description: 'Feedback, career growth, coaching topics, morale, and mutual commitments.',
        actionItemsTitle: 'Follow-Ups & Growth Actions',
        keyPointsTitle: 'Feedback, Goals & Alignment',
        promptFocus:
            'Emphasize candid feedback, blockers raised, coaching or career-growth themes, sentiment/alignment under decisions, and mutual commitments under actionItems.',
    },
    standup: {
        id: 'standup',
        label: 'Daily Standup',
        shortLabel: 'Standup',
        description: 'Fast scan of completed work, current priorities, dependencies, and blockers.',
        actionItemsTitle: 'Next Steps & Unblockers',
        keyPointsTitle: 'Progress, Plans & Blockers',
        promptFocus:
            'Keep context to 2-3 tight sentences. In decisions, group completed updates, active work, and dependencies/blockers by person when clear. In actionItems, list concrete unblocking steps and deadlines.',
    },
    tech_review: {
        id: 'tech_review',
        label: 'Architecture & Tech Review',
        shortLabel: 'Tech Review',
        description: 'System architecture, APIs, trade-offs, performance constraints, and engineering tasks.',
        actionItemsTitle: 'Engineering Action Items',
        keyPointsTitle: 'Architecture Decisions & Trade-Offs',
        promptFocus:
            'Preserve exact technical details: service/API names, latency/throughput numbers, schema choices, rejected alternatives, security/reliability risks under decisions, and concrete engineering follow-ups under actionItems.',
    },
    sales_client: {
        id: 'sales_client',
        label: 'Sales & Client Call',
        shortLabel: 'Sales / Client',
        description: 'Customer pain points, timeline, budget, objections, stakeholders, and next steps.',
        actionItemsTitle: 'Next Steps & Commitments',
        keyPointsTitle: 'Needs, Objections & Deal Signals',
        promptFocus:
            'Capture buyer pain points, requirements, budget/timeline signals, stakeholder objections, and risk flags under decisions, with clear client/internal next steps under actionItems.',
    },
    interview_debrief: {
        id: 'interview_debrief',
        label: 'Interview Debrief',
        shortLabel: 'Interview',
        description: 'Questions asked, technical/behavioral signals, gaps, and targeted prep follow-ups.',
        actionItemsTitle: 'Candidate Follow-Up & Prep',
        keyPointsTitle: 'Questions, Strengths & Gaps',
        promptFocus:
            'Summarize what topics/questions were explored, strongest examples given, interviewer probes or gaps noticed under decisions, and concrete preparation or follow-up tasks under actionItems.',
    },
};

export function normalizeSummaryTemplateId(
    value?: string | null,
    sessionMode: 'interview' | 'meeting' = 'meeting'
): MeetingSummaryTemplateId {
    if (value && Object.prototype.hasOwnProperty.call(MEETING_SUMMARY_TEMPLATES, value)) {
        return value as MeetingSummaryTemplateId;
    }
    return sessionMode === 'interview' ? 'interview_debrief' : 'general';
}

export function getMeetingSummaryTemplate(
    id?: string | null,
    sessionMode: 'interview' | 'meeting' = 'meeting'
): MeetingSummaryTemplateDefinition {
    return MEETING_SUMMARY_TEMPLATES[normalizeSummaryTemplateId(id, sessionMode)];
}
