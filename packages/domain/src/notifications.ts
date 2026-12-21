/** Deterministic notification intents. No transport, clock, database or AI calls.
 * Import/shadow intents remain suppressed even after the deployment goes live. */
import type { AttendanceCode } from './index.js';

export const NOTICE_POLICY = { version: 'det225-notices-v1', timeZone: 'America/Indiana/Indianapolis', dailyHour: 5, weeklyHour: 17 } as const;
export const NOTICE_TEMPLATE = 3;
export type NoticeTemplate = 1 | 2 | typeof NOTICE_TEMPLATE;
export const SHAMROCK_SITE = 'https://shamrock.afrotc.org';
// Retained messages must reproduce the original text and links during delivery checks.
export const V2_SITE = 'https://shamrock.det225.workers.dev';
export type NotificationMode = 'live' | 'staging' | 'shadow' | 'import' | 'replay';
export interface NoticeRecipient { email: string; displayName: string; firstName?: string; lastName?: string }
export interface FlightNoticeContact { flightId: string; label: string; operational: boolean; commander?: NoticeRecipient; deputy?: NoticeRecipient }
export interface NoticeEvent {
  eventId: string; termId: string; label: string; type: 'Mando PT' | 'Secondary PT' | 'LLAB' | 'Other';
  startsAt: string; status: 'active' | 'cancelled' | 'inactive' | 'archived'; flightIds: string[];
}
export interface AttendanceName { firstName: string; lastName: string }
export interface NoticeAttendance extends AttendanceName {
  eventId: string; personId: string; flightId: string;
  eligible: boolean | null; code: AttendanceCode | null; pendingRequest: boolean;
}
export interface NotificationIntent {
  key: string; policyVersion: string; kind: 'event-day' | 'weekly-review' | 'excusal-submitted' | 'excusal-decision';
  scopeId: string; localDate: string; state: 'queued' | 'blocked' | 'suppressed';
  blockedReason?: 'missing-recipient';
  to: string[]; cc: string[]; replyTo?: string; subject: string; body: string;
}
export interface ScheduledNoticeInput {
  now: string; mode: NotificationMode; events: NoticeEvent[]; flights: FlightNoticeContact[];
  attendance: NoticeAttendance[];
  template?: NoticeTemplate;
}
const signoff = '\n\nVery respectfully,\nSHAMROCK Automations';
const id = (value: string) => {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value)) throw Error('Invalid notification identity.');
  return value;
};
const label = (value: string, limit = 512) => {
  if (typeof value !== 'string' || !value.trim() || value.length > limit || /[\x00-\x1f]/.test(value)) throw Error('Invalid notification label.');
  return value;
};
const email = (value: string) => {
  if (typeof value !== 'string' || value.length > 254 || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(value)) throw Error('Invalid notification recipient.');
  return value.toLowerCase();
};
function instant(value: string): Date {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value) || !Number.isFinite(Date.parse(value))) throw Error('Notification timestamps require UTC instants.');
  const result = new Date(value);
  if (result.toISOString() !== (value.length === 20 ? value.slice(0, -1) + '.000Z' : value)) throw Error('Notification timestamp is not a real calendar instant.');
  return result;
}
let localClockFormatter: Intl.DateTimeFormat | undefined;
export function noticeLocalClock(value: string) {
  const parts = (localClockFormatter ??= new Intl.DateTimeFormat('en-CA', { timeZone: NOTICE_POLICY.timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })).formatToParts(instant(value));
  const get = (key: string) => parts.find(p => p.type === key)!.value;
  const date = `${get('year')}-${get('month')}-${get('day')}`;
  return { date, hour: Number(get('hour')), weekday: new Date(date + 'T12:00:00Z').getUTCDay() };
}
function dateOffset(date: string, days: number): string {
  const day = new Date(date + 'T12:00:00Z'); day.setUTCDate(day.getUTCDate() + days); return day.toISOString().slice(0, 10);
}
function route(flight: FlightNoticeContact): { to: string[]; cc: string[] } {
  const commander = flight.commander ? email(flight.commander.email) : undefined;
  const deputy = flight.deputy ? email(flight.deputy.email) : undefined;
  return { to: commander ? [commander] : deputy ? [deputy] : [], cc: commander && deputy && commander !== deputy ? [deputy] : [] };
}
function intent(mode: NotificationMode, item: Omit<NotificationIntent, 'state' | 'policyVersion' | 'blockedReason'>): NotificationIntent {
  if (!['live', 'staging', 'shadow', 'import', 'replay'].includes(mode)) throw Error('An explicit notification mode is required.');
  return { ...item, policyVersion: NOTICE_POLICY.version,
    state: mode === 'live' ? item.to.length ? 'queued' : 'blocked' : 'suppressed',
    ...(!item.to.length ? { blockedReason: 'missing-recipient' as const } : {}) };
}
// Use the saved local window or request time, never the clock at retry time.
function greeting(hour: number, recipients: NoticeRecipient[], fallback: string): string {
  const salutation = hour < 5 ? 'Hello' : hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const names = recipients.map(r => r.lastName?.trim()).filter((name): name is string => !!name);
  const address = names.length && names.length === recipients.length && new Set(names).size === names.length
    ? names.map(name => `C/${label(name)}`).join(' and ') : fallback;
  return `${salutation} ${address},`;
}

export function flightGreeting(hour: number, flight: FlightNoticeContact, addresses: string[]): string {
  const recipients = [flight.commander, flight.deputy].filter((r): r is NoticeRecipient =>
    !!r && addresses.includes(r.email.toLowerCase())).slice(0, addresses.length);
  return greeting(hour, recipients, `${flight.label} Flight Leadership`);
}

export function flightMessage(opening: string, text: string): string {
  return `${opening}\n\n${text}\n\n${SHAMROCK_SITE}/me/flight${signoff}`;
}

export function weekOf(date: string): string {
  return new Date(date + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/** Keep roster order by surname while reading each name in natural order. */
export function attendanceList(heading: string, people: AttendanceName[], indent = ''): string {
  if (!people.length) return '';
  const sorted = [...people].sort((a, b) => a.lastName.localeCompare(b.lastName, 'en') || a.firstName.localeCompare(b.firstName, 'en'));
  return [
    `${indent}${heading} (${people.length})`,
    ...sorted.map(p => `${indent}  • ${p.firstName} ${p.lastName}`),
  ].join('\n');
}

function facts(rows: NoticeAttendance[], template: NoticeTemplate, preEvent = false): string {
  const legacyTemplate = template === 1;
  const current = template === NOTICE_TEMPLATE;
  const sections: [string, (row: NoticeAttendance) => boolean][] = [
    ['Approved excusals', r => ['E', 'ES', 'MED'].includes(r.code ?? '')],
    ['Pending excusal requests', r => r.pendingRequest || (preEvent && r.code === 'R')],
  ];
  if (current) {
    sections.push(['Absent', r => r.code === 'A'], ['Unexcused', r => r.code === 'U']);
  } else {
    sections.push([legacyTemplate ? 'Absent / unexcused records requiring follow-up' : 'Absences to follow up on',
      r => r.code === 'A' || r.code === 'U']);
  }
  if (!preEvent) sections.push([current ? 'Attendance not yet marked' : 'Attendance not yet established', r =>
    !(current && r.pendingRequest) && (r.eligible === null || r.code === null || r.code === 'R' || r.code === 'D')]);
  return sections.flatMap(([heading, select]) => {
    const selected = rows.filter(select);
    if (current) return selected.length ? [attendanceList(heading, selected)] : [];
    const names = selected.map(r => `- ${r.lastName}, ${r.firstName}`).sort().join('\n');
    return names || legacyTemplate ? [`${heading}:\n${names || 'None recorded'}`] : [];
  }).join('\n\n');
}

function eventMessage(flight: FlightNoticeContact, event: NoticeEvent, rows: NoticeAttendance[], hour: number, addresses: string[], preEvent: boolean) {
  const opening = flightGreeting(hour, flight, addresses);
  let text: string;
  if (!rows.length) {
    text = `${flight.label} Flight’s roster is empty for ${event.label}. Please check My Flight.`;
  } else if (preEvent) {
    // The roster includes excused cadets. A blank mark says nothing about who will attend.
    const exceptions = facts(rows, NOTICE_TEMPLATE, true);
    const roster = `${flight.label} Flight has ${rows.length} ${rows.length === 1 ? 'cadet' : 'cadets'} on the roster for ${event.label}.`;
    text = exceptions ? `${roster}\n\n${exceptions}` : `${roster} No excusals, pending requests or absences to report.`;
  } else {
    // A delayed summary can still reach a Flight that hasn't taken attendance.
    const unmarked = (r: NoticeAttendance) => r.eligible === true && r.code === null && !r.pendingRequest;
    const count = rows.filter(unmarked).length;
    const compact = count > 3 && !rows.some(r => r.code === 'P' || r.code === 'T' || r.code === 'A' || r.code === 'U');
    const exceptions = facts(compact ? rows.filter(r => !unmarked(r)) : rows, NOTICE_TEMPLATE);
    const summary = `Here’s ${flight.label} Flight’s attendance for ${event.label}.`;
    text = !exceptions && !compact ? `No attendance issues to flag for ${event.label}.`
      : [summary, exceptions, compact ? `${count} cadets haven’t been marked yet.` : ''].filter(Boolean).join('\n\n');
  }
  return { subject: `${event.label} Attendance (${flight.label} Flight)`, body: flightMessage(opening, text) };
}

/** A 5-minute scheduler may call this repeatedly. Stable keys deduplicate the same
 * local event-day or Sunday window, including DST changes. It does not finalize
 * blank/denied records into A/U: notifications never manufacture evidence. */
export function planScheduledNotices(input: ScheduledNoticeInput): NotificationIntent[] {
  const clock = noticeLocalClock(input.now);
  const template = input.template ?? NOTICE_TEMPLATE;
  if (!['live', 'staging', 'shadow', 'import', 'replay'].includes(input.mode)
    || !Array.isArray(input.events) || !Array.isArray(input.flights) || !Array.isArray(input.attendance)
    || input.events.length > 250 || input.flights.length > 30 || input.attendance.length > 50000) throw Error('Notification planning exceeds its bounded snapshot.');
  const flights = new Set<string>(), events = new Set<string>(), pairs = new Set<string>();
  input.flights.forEach(f => { if (flights.has(id(f.flightId)) || typeof f.operational !== 'boolean') throw Error('Ambiguous notification flight.'); flights.add(f.flightId); label(f.label); route(f); });
  input.events.forEach(e => {
    if (events.has(id(e.eventId))) throw Error('Ambiguous notification event.'); events.add(e.eventId); id(e.termId); label(e.label); instant(e.startsAt);
    if (!['Mando PT', 'Secondary PT', 'LLAB', 'Other'].includes(e.type) || !['active', 'cancelled', 'inactive', 'archived'].includes(e.status)
      || new Set(e.flightIds).size !== e.flightIds.length || e.flightIds.some(f => !flights.has(f))) throw Error('Invalid notification event scope.');
  });
  const byEventFlight = new Map<string, NoticeAttendance[]>();
  input.attendance.forEach(row => {
    id(row.personId); label(row.firstName); label(row.lastName);
    if (!events.has(row.eventId) || !flights.has(row.flightId) || ![true, false, null].includes(row.eligible)
      || typeof row.pendingRequest !== 'boolean' || ![null, 'P', 'T', 'A', 'R', 'D', 'U', 'E', 'ES', 'MED', 'N/A'].includes(row.code)) throw Error('Invalid notification attendance fact.');
    const key = JSON.stringify([row.personId, row.eventId]); if (pairs.has(key)) throw Error('Duplicate notification attendance fact.'); pairs.add(key);
    if (row.eligible !== false) { const bucket = JSON.stringify([row.eventId, row.flightId]); byEventFlight.set(bucket, [...(byEventFlight.get(bucket) ?? []), row]); }
  });
  const result: NotificationIntent[] = [];
  if (clock.hour >= NOTICE_POLICY.dailyHour) for (const event of input.events) {
    if (event.status !== 'active' || !['Mando PT', 'LLAB'].includes(event.type) || noticeLocalClock(event.startsAt).date !== clock.date) continue;
    const preEvent = Date.parse(input.now) <= Date.parse(event.startsAt);
    for (const flight of input.flights.filter(f => f.operational && event.flightIds.includes(f.flightId))) {
      const rows = byEventFlight.get(JSON.stringify([event.eventId, flight.flightId])) ?? [];
      const routing = route(flight);
      const message = template === NOTICE_TEMPLATE
        ? eventMessage(flight, event, rows, clock.hour, [...routing.to, ...routing.cc], preEvent)
        : {
          subject: template === 1 ? `${event.type} attendance status — ${event.label}` : `Today's attendance — ${event.label}`,
          body: template === 1 ? `${flight.label} Flight,\n\nAttendance status for ${event.label}:\n\n${facts(rows, 1)}\n\nThis is a status summary. No request or absence of a request establishes attendance. Verify the roster and submit attendance for the event.${signoff}`
            : `${flight.label} Flight,\n\n${event.label}\n\n${facts(rows, 2) || (rows.length ? 'No attendance exceptions are recorded.' : 'No roster entries are available.')}\n\nVerify your roster and submit attendance after the event.\n${V2_SITE}/me/flight${signoff}`,
        };
      result.push(intent(input.mode, { key: JSON.stringify([NOTICE_POLICY.version, 'event-day', event.termId, event.eventId, flight.flightId, clock.date]),
        kind: 'event-day', scopeId: flight.flightId, localDate: clock.date, ...routing, ...message }));
    }
  }
  if (clock.weekday === 0 && clock.hour >= NOTICE_POLICY.weeklyHour) {
    const start = dateOffset(clock.date, -7), end = clock.date;
    for (const flight of input.flights.filter(f => f.operational)) {
      const scoped = input.events.filter(e => e.status === 'active' && e.flightIds.includes(flight.flightId)
        && noticeLocalClock(e.startsAt).date >= start && noticeLocalClock(e.startsAt).date < end);
      if (!scoped.length) continue;
      const sections = scoped.map(event => {
        const rows = byEventFlight.get(JSON.stringify([event.eventId, flight.flightId])) ?? [];
        const summary = facts(rows, template) || (template === NOTICE_TEMPLATE ? 'Nothing to follow up on.' : 'No attendance issues are recorded.');
        return `${event.label}\n${rows.length ? summary : template === 1 ? 'No eligible roster records are available; review the event roster.' : 'Verify the event roster in SHAMROCK.'}`;
      });
      const routing = route(flight);
      const message = template === NOTICE_TEMPLATE ? {
        subject: `${flight.label} Flight Attendance for the Week of ${weekOf(start)}`,
        body: flightMessage(flightGreeting(clock.hour, flight, [...routing.to, ...routing.cc]),
          `Here’s ${flight.label} Flight’s attendance from ${weekOf(start)} through ${weekOf(dateOffset(end, -1))}.\n\n${sections.join('\n\n')}`),
      } : {
        subject: `Attendance follow-up — week of ${start}`,
        body: template === 1 ? `${flight.label} Flight,\n\nReview the completed training week, ${start} through ${dateOffset(end, -1)}:\n\n${sections.join('\n\n')}\n\nResolve pending requests and missing attendance records. This review does not assign an unexcused absence or claim perfect attendance.${signoff}`
          : `${flight.label} Flight,\n\nAttendance for ${start} through ${dateOffset(end, -1)}\n\n${sections.join('\n\n')}\n\nFollow up on the items above in SHAMROCK.\n${V2_SITE}/me/flight${signoff}`,
      };
      result.push(intent(input.mode, { key: JSON.stringify([NOTICE_POLICY.version, 'weekly-review', flight.flightId, start]),
        kind: 'weekly-review', scopeId: flight.flightId, localDate: clock.date, ...routing, ...message }));
    }
  }
  return result;
}

interface ExcusalNoticeInput { mode: NotificationMode; now: string; requestId: string; version: number;
  squadronId: string; eventLabel: string; cadet: NoticeRecipient; commander?: NoticeRecipient;
  status: 'Submitted' | 'Approved' | 'Denied' | 'Withdrawn' | 'Superseded'; reason: string; decisionReason?: string | null;
}

function cadetMessage(input: ExcusalNoticeInput, hour: number) {
  const event = input.eventLabel;
  const subject = {
    Submitted: 'Excusal Request Received', Approved: 'Excusal Approved', Denied: 'Excusal Denied',
    Withdrawn: 'Excusal Request Withdrawn', Superseded: 'Excusal Request Replaced',
  }[input.status];
  const opening = greeting(hour, [input.cadet], 'Cadet');
  const updated = input.version > 2;
  const outcome = input.status === 'Superseded' ? 'replaced by a newer request' : input.status.toLowerCase();
  const result = input.status === 'Submitted'
    ? `We received your excusal request for ${event}. You can check the status in My excusals.`
    : `Your excusal request for ${event} ${updated ? 'has now been' : 'was'} ${outcome}.`;

  // The web and Sheets workflows save an audit description when no one writes a note.
  const note = input.decisionReason?.trim();
  const automatic = [`${input.status} in the Excusals queue.`, 'Spreadsheet excusal decision.', 'Decision selected in the spreadsheet.'];
  const paragraphs = [
    opening, result,
    input.status !== 'Submitted' && note && !automatic.includes(note) ? `Reviewer’s note\n${note}` : '',
    input.status === 'Denied' ? 'If you have any questions, please reach out to your Squadron Commander.' : '',
    `${SHAMROCK_SITE}/me/requests`,
  ];
  return { subject: `${subject} for ${event}${updated ? ' (Updated)' : ''}`, body: paragraphs.filter(Boolean).join('\n\n') + signoff };
}

function commanderMessage(input: ExcusalNoticeInput, hour: number) {
  const opening = greeting(hour, input.commander ? [input.commander] : [], 'Squadron Commander');
  const name = input.cadet.firstName?.trim() && input.cadet.lastName?.trim()
    ? label(`${input.cadet.firstName.trim()} ${input.cadet.lastName.trim()}`) : input.cadet.displayName;
  return {
    subject: `Review Excusal Request for ${input.eventLabel}`,
    body: `${opening}\n\nPlease review the excusal request from ${name} for ${input.eventLabel}.\n\n${SHAMROCK_SITE}/me/excusals${signoff}`,
  };
}

export function planExcusalNotices(input: ExcusalNoticeInput, template: NoticeTemplate = NOTICE_TEMPLATE): NotificationIntent[] {
  id(input.requestId); id(input.squadronId); label(input.eventLabel); label(input.cadet.displayName); email(input.cadet.email);
  if (!Number.isSafeInteger(input.version) || input.version < 1 || !['Submitted', 'Approved', 'Denied', 'Withdrawn', 'Superseded'].includes(input.status)
    || [input.reason, input.decisionReason ?? ''].some(reason => typeof reason !== 'string' || reason.length > 8000 || reason.includes('\0'))) throw Error('Invalid excusal notice.');
  const cadet = email(input.cadet.email);
  const commander = input.commander ? email(input.commander.email) : undefined;
  const submitted = input.status === 'Submitted';
  const kind = submitted ? 'excusal-submitted' : 'excusal-decision';
  const key = [NOTICE_POLICY.version, kind, input.requestId, input.version];
  const clock = noticeLocalClock(input.now);
  const common = { kind, scopeId: input.squadronId, localDate: clock.date } as const;
  const commandCc = commander && commander !== cadet ? [commander] : [];
  if (template === 1) {
    return [intent(input.mode, {
      ...common, key: JSON.stringify(key), to: commander ? [submitted ? commander : cadet] : [],
      cc: commander && commander !== cadet ? [submitted ? cadet : commander] : [],
      ...(commander ? { replyTo: submitted ? cadet : commander } : {}),
      subject: `${submitted ? 'New excusal request' : 'Excusal decision'} — ${input.cadet.displayName} — ${input.eventLabel}`,
      body: `${input.cadet.displayName}\nEvent: ${input.eventLabel}\nStatus: ${input.status}\n\nReason:\n${submitted ? input.reason : input.decisionReason ?? input.reason}\n\n${submitted ? 'Review this request in the squadron excusal sheet.' : 'For questions or reconsideration, contact the flight or squadron commander through the chain of command.'}${signoff}`,
    })];
  }
  const outcome = input.status === 'Superseded' ? 'replaced by another request' : input.status.toLowerCase();
  const confirmation = template === NOTICE_TEMPLATE ? cadetMessage(input, clock.hour) : {
    subject: `Excusal ${submitted ? 'request received' : outcome} — ${input.eventLabel}`,
    body: submitted
      ? `We received your excusal request for ${input.eventLabel}.\n\nCheck My excusals in SHAMROCK for the latest status.\n${V2_SITE}/me/requests${signoff}`
      : `${input.version > 2 ? 'Your excusal decision has been updated.\n\n' : ''}Your excusal request for ${input.eventLabel} was ${outcome}.${input.decisionReason?.trim() ? `\n\nDecision explanation: ${input.decisionReason.trim()}` : ''}\n\nView the request under My excusals in SHAMROCK. If you have questions, contact your Squadron Commander.\n${V2_SITE}/me/requests${signoff}`,
  };
  const cadetNotice = intent(input.mode, { ...common, key: JSON.stringify(key), to: [cadet], cc: [], ...confirmation });
  if (!submitted || commander === cadet) return [cadetNotice];
  const review = template === NOTICE_TEMPLATE ? commanderMessage(input, clock.hour) : {
    subject: `New excusal to review — ${input.eventLabel}`,
    body: `${input.cadet.displayName} requested an excusal for ${input.eventLabel}.\n\nOpen Excusals in SHAMROCK to review the request.\n${V2_SITE}/me/excusals${signoff}`,
  };
  return [cadetNotice, intent(input.mode, {
    ...common, key: JSON.stringify([...key, 'commander']), to: commandCc, cc: [], replyTo: cadet, ...review,
  })];
}

export type DeliveryState = 'queued' | 'sending' | 'sent' | 'blocked' | 'suppressed' | 'uncertain';
export type DeliveryEvent = 'claim' | 'confirmed' | 'known-not-sent' | 'lost-result' | 'quota-exhausted' | 'routing-repaired';
/** Persist 'sending' before calling the mail provider. A crash/unknown result is
 * uncertain, never an automatic retry. Suppression cannot be undone by resume. */
export function advanceDelivery(state: DeliveryState, event: DeliveryEvent): DeliveryState {
  if (state === 'suppressed' || state === 'sent' || state === 'uncertain') throw Error('A terminal or uncertain delivery cannot be automatically retried.');
  if (state === 'queued' && event === 'claim') return 'sending';
  if (state === 'sending' && event === 'confirmed') return 'sent';
  if (state === 'sending' && event === 'known-not-sent') return 'queued';
  if (state === 'sending' && event === 'lost-result') return 'uncertain';
  if (state === 'queued' && event === 'quota-exhausted') return 'blocked';
  if (state === 'blocked' && event === 'routing-repaired') return 'queued';
  throw Error('Invalid notification delivery transition.');
}
