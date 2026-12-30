/** Explicit Sunday policy: finalization is separate from observed attendance and notifications. */
import type { AttendanceCode } from './index.js';
import type { ReportingAttendanceCell } from './frontend-reporting.js';
import { NOTICE_TEMPLATE, V2_SITE, attendanceList, flightGreeting, flightMessage, noticeLocalClock, weekOf, type AttendanceName, type NoticeTemplate, type FlightNoticeContact, type NotificationIntent } from './notifications.js';
export const CLOSEOUT_POLICY = { version: 'det225-sunday-closeout-v1', timeZone: 'America/Indiana/Indianapolis', weekday: 0, hour: 17 } as const;
export function closeoutWindow(asOf: string) {
    const clock = noticeLocalClock(asOf);
    if (clock.weekday !== 0 || clock.hour !== 17 || !/:00:00\.000Z$/.test(asOf))
        throw Error('Closeout requires the canonical Sunday 17:00 local window.');
    const start = new Date(clock.date + 'T12:00:00Z');
    start.setUTCDate(start.getUTCDate() - 7);
    return { start: start.toISOString().slice(0, 10), end: clock.date };
}
/** Request order is from the same causal stream as explicit attendance corrections.
 * A legacy D already states denied attendance and needs no fabricated request. */
export function closeoutCode(input: {
    cell: ReportingAttendanceCell;
    latestAttendanceOrder: number;
    requests: {
        status: string;
        order: number;
        legacyStateOnly?: boolean;
    }[];
}): 'A' | 'U' | null {
    const { cell } = input;
    if (cell.needsReview || cell.eligible !== true)
        return null;
    if (cell.effectiveCode === 'D')
        return 'U';
    if (cell.effectiveCode !== null && cell.effectiveCode !== 'A')
        return null;
    const active = input.requests.filter(r => !r.legacyStateOnly && !['Withdrawn', 'Superseded'].includes(r.status));
    if (active.length === 1 && active[0].status === 'Denied' && active[0].order >= input.latestAttendanceOrder)
        return 'U';
    return cell.effectiveCode === null ? 'A' : null;
}
export interface CloseoutNoticeRow extends AttendanceName {
    flightId: string;
    personId: string;
    asYear: string;
    startAt: string | null;
    eventId: string;
    eventLabel: string;
    code: AttendanceCode | null;
    needsReview: boolean;
    closeoutNeedsReview?: boolean;
}
function requiresReview(row: CloseoutNoticeRow): boolean {
    return !!(row.needsReview || row.closeoutNeedsReview || row.code === null || row.code === 'R' || row.code === 'D');
}

function eventSections(rows: CloseoutNoticeRow[]): string[] {
    const events = new Map<string, CloseoutNoticeRow[]>();
    for (const row of rows) {
        if (row.code !== 'A' && row.code !== 'U' && !requiresReview(row)) continue;
        const group = events.get(row.eventId);
        if (group) group.push(row);
        else events.set(row.eventId, [row]);
    }
    return [...events.values()]
        .sort(([a], [b]) => (a.startAt ?? '').localeCompare(b.startAt ?? '') || a.eventId.localeCompare(b.eventId))
        .map(group => {
            // A flagged absence still needs its outcome, but only one line for the cadet.
            const sections = [group[0].eventLabel];
            for (const [code, heading] of [['A', 'Absent'], ['U', 'Unexcused']] as const) {
                const matching = group.filter(r => r.code === code);
                sections.push(attendanceList(heading, matching.filter(r => !requiresReview(r)), '  '));
                sections.push(attendanceList(`${heading}, needs review`, matching.filter(requiresReview), '  '));
            }
            sections.push(attendanceList('Pending review', group.filter(r => r.code !== 'A' && r.code !== 'U'), '  '));
            return sections.filter(Boolean).join('\n');
        });
}

export function closeoutNotices(input: {
    asOf: string;
    flights: FlightNoticeContact[];
    scopedFlightIds: string[];
    rows: CloseoutNoticeRow[];
    reviewCounts: ReadonlyMap<string, number>;
    template?: NoticeTemplate;
}): NotificationIntent[] {
    const window = closeoutWindow(input.asOf);
    const template = input.template ?? NOTICE_TEMPLATE;
    if (input.rows.length > 25000 || input.flights.length > 30)
        throw Error('Closeout notice capacity exceeded.');
    const totalReviews = [...input.reviewCounts.values()].reduce((total, count) => total + count, 0);
    const valid = (email: string) => /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email);
    return input.flights.filter(f => f.operational && input.scopedFlightIds.includes(f.flightId)).map(f => {
        const commander = f.commander?.email.toLowerCase(), deputy = f.deputy?.email.toLowerCase();
        const to = commander && valid(commander) ? [commander] : deputy && valid(deputy) ? [deputy] : [];
        const cc = commander && valid(commander) && deputy && valid(deputy) && deputy !== commander ? [deputy] : [];
        const rows = input.rows.filter(r => r.flightId === f.flightId), issues = rows.filter(r => r.code === 'A' || r.code === 'U');
        const retainedName = (r: CloseoutNoticeRow) => `${r.lastName}, ${r.firstName} (${r.asYear})`;
        const unresolved = rows.filter(r => r.needsReview || r.code === null || r.code === 'R' || r.code === 'D');
        const list = issues.map(r => `- ${retainedName(r)} — ${r.eventLabel}: ${r.code}`).sort().join('\n') || 'No A or U records are recorded for this Flight.';
        const legacyBody = `${f.label} Flight,\n\nSunday attendance closeout for the week of ${window.start}:\n\n${list}\n\nA means absent with no resolved request. U means final unexcused. The approved closeout policy finalizes blank eligible cells as A and unresolved denials as U even when a Flight report is missing. Recorded presence and other existing outcomes are preserved.\n\n${unresolved.length || totalReviews ? `${unresolved.length} current records remain pending or require review; ${totalReviews} closeout items require catalog/roster review. Check the spreadsheet before treating the week as complete.` : 'No pending or unresolved records remain in this snapshot.'}\n\nVery respectfully,\nSHAMROCK Automations`;
        const followUp = rows.filter(requiresReview);
        const absences = issues.map(r => `- ${retainedName(r)} — ${r.eventLabel} (${r.code === 'U' ? 'Unexcused' : 'Absent'})`).sort();
        const needsReview = followUp.map(r => `- ${retainedName(r)} — ${r.eventLabel}`).sort();
        const missingReviews = (input.reviewCounts.get(f.flightId) ?? 0) - rows.filter(row => row.closeoutNeedsReview).length;
        const sections = template === NOTICE_TEMPLATE ? eventSections(rows) : [
            absences.length ? `Absences to follow up on:\n${absences.join('\n')}` : '',
            needsReview.length ? `Pending or needs review:\n${needsReview.join('\n')}` : '',
        ].filter(Boolean);
        if (missingReviews > 0) sections.push(`${missingReviews} more attendance ${missingReviews === 1 ? 'record needs' : 'records need'} review. Check your Flight's roster and events in SHAMROCK.`);
        const summary = sections.join('\n\n') || (rows.length
            ? 'No attendance follow-up is needed for your Flight.'
            : 'No attendance records were available. Verify your roster and events in SHAMROCK.');
        const oldBody = template === 1 ? legacyBody :
            `${f.label} Flight,\n\nAttendance closeout for the week of ${window.start}\n\n${summary}\n\nSee your Flight's attendance in SHAMROCK.\n${V2_SITE}/me/flight\n\nVery respectfully,\nSHAMROCK Automations`;
        const week = weekOf(window.start);
        const action = sections.length ? `Please take a look at ${f.label} Flight’s attendance for the week of ${week}.`
            : rows.length ? `${f.label} Flight is all set for the week of ${week}. Thanks for staying on top of attendance!`
            : `${f.label} Flight has no attendance records for the week of ${week}. Please check your roster in My Flight.`;
        const subject = template !== NOTICE_TEMPLATE ? `Attendance closeout — week of ${window.start}`
            : `${f.label} Flight Attendance${sections.length || !rows.length ? ' Follow-Up' : ''} (Week of ${week})`;
        const body = template === NOTICE_TEMPLATE
            ? flightMessage(flightGreeting(CLOSEOUT_POLICY.hour, f, [...to, ...cc]), [action, ...sections].join('\n\n'))
            : oldBody;
        return { key: JSON.stringify([CLOSEOUT_POLICY.version, 'weekly-review', f.flightId, window.start]), policyVersion: CLOSEOUT_POLICY.version, kind: 'weekly-review', scopeId: f.flightId, localDate: window.end, state: 'suppressed', ...(!to.length ? { blockedReason: 'missing-recipient' as const } : {}), to, cc, subject, body };
    });
}
