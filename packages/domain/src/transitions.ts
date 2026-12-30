/** Reviewed term preparation. Legacy defaults are suggestions, never authority to change a cadet. */
import { AS_YEARS, FLIGHT_PATH_STATUSES, adminIdentifier, operationallyActive, type DirectoryRecord, type FrontendSnapshot, type EventUpsert } from './admin.js';
import {parseWingPositions, type Position} from './wing-positions.js';
import { DomainError } from './index.js';
import { operationalFlight } from './event-rosters.js';
export const TRANSITION_POLICY = 'explicit-term-review-v2';
export const TRANSITION_TIME_ZONE = 'America/Indiana/Indianapolis';
export interface MeetingSchedule {
    weekday: number;
    hour: number;
    minute: number;
    durationMinutes: number;
}
export interface TermSchedule {
    firstSunday: string;
    firstTrainingWeek: number;
    weeks: number;
    mando: MeetingSchedule;
    llab: MeetingSchedule;
}
export interface TransitionPersonChange {
    personId: string;
    expectedVersion: number;
    asYear: DirectoryRecord['asYear'];
    rank: string;
    role: string;
    flightId: string | null;
    flightPathStatus: DirectoryRecord['flightPathStatus'];
}
export interface TransitionPlan {
    transitionId: string;
    kind: 'semester' | 'academic-year';
    sourceTermId: string;
    targetTerm: {
        termId: string;
        label: string;
        sortOrder: number;
    };
    policyVersion: typeof TRANSITION_POLICY;
    reviewReason: string;
    people: TransitionPersonChange[];
    schedule: TermSchedule;
    excludedPersonIds?: string[];
    flightPlan?: { flights: {id:string;label:string;omit:boolean}[]; squadrons: {id:string;label:string}[] };
    organization?: {expectedVersion:number; positions:Position[]};
}
function invalid(path: string, message = 'Invalid reviewed transition plan.'): never { throw new DomainError('INVALID_COMMAND', message, path); }
function object(value: unknown, keys: string[], path: string): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value)))
        return invalid(path);
    const row = value as Record<string, unknown>;
    if (Object.keys(row).length !== keys.length || keys.some(key => !Object.hasOwn(row, key)))
        return invalid(path);
    return row;
}
function text(value: unknown, path: string, max = 240, required = true): string {
    if (typeof value !== 'string' || value.length > max || value !== value.trim() || /[\x00-\x1f\x7f]/.test(value) || (required && !value))
        return invalid(path);
    return value;
}
function integer(value: unknown, path: string, min: number, max: number): number {
    if (!Number.isSafeInteger(value) || Number(value) < min || Number(value) > max)
        return invalid(path);
    return Number(value);
}
function meeting(value: unknown, path: string): MeetingSchedule {
    const r = object(value, ['weekday', 'hour', 'minute', 'durationMinutes'], path);
    return { weekday: integer(r.weekday, path, 0, 6), hour: integer(r.hour, path, 0, 23),
        minute: integer(r.minute, path, 0, 59), durationMinutes: integer(r.durationMinutes, path, 1, 1440) };
}
function parseFlightPlan(value:unknown): NonNullable<TransitionPlan['flightPlan']> {
    const plan=object(value,['flights','squadrons'],'flightPlan');
    if(!Array.isArray(plan.flights) || !Array.isArray(plan.squadrons) || plan.flights.length>50 || plan.squadrons.length>20)
        return invalid('flightPlan');
    const label=(v:unknown)=>text(v,'flightPlan',48,false);
    return {
        flights:plan.flights.map(value=>{
            const f=object(value,['id','label','omit'],'flightPlan');
            if(typeof f.omit!=='boolean') return invalid('flightPlan');
            return {id:adminIdentifier(f.id),label:label(f.label),omit:f.omit};
        }),
        squadrons:plan.squadrons.map(value=>{
            const s=object(value,['id','label'],'flightPlan');
            return {id:adminIdentifier(s.id),label:label(s.label)};
        }),
    };
}

export function parseTransitionPlan(value: unknown): TransitionPlan {
    const excluded=!!value && typeof value==='object' && Object.hasOwn(value,'excludedPersonIds');
    const hasFlightPlan=!!value && typeof value==='object' && Object.hasOwn(value,'flightPlan');
    const hasOrganization = !!value && typeof value === 'object' && Object.hasOwn(value, 'organization');
    const p = object(value, ['transitionId', 'kind', 'sourceTermId', 'targetTerm', 'policyVersion', 'reviewReason', 'people', 'schedule', ...(excluded ? ['excludedPersonIds'] : []), ...(hasFlightPlan ? ['flightPlan'] : []), ...(hasOrganization ? ['organization'] : [])], 'plan');
    if (excluded && (p.kind!=='semester' || !Array.isArray(p.excludedPersonIds) || p.excludedPersonIds.length>500 ||
        new Set(p.excludedPersonIds).size!==p.excludedPersonIds.length)) return invalid('excludedPersonIds');
    if (hasFlightPlan && p.kind!=='semester') return invalid('flightPlan');
    const org = hasOrganization ? object(p.organization, ['expectedVersion','positions'], 'organization') : null;
    const t = object(p.targetTerm, ['termId', 'label', 'sortOrder'], 'targetTerm');
    const s = object(p.schedule, ['firstSunday', 'firstTrainingWeek', 'weeks', 'mando', 'llab'], 'schedule');
    const firstSunday = text(s.firstSunday, 'firstSunday', 10), parsed = new Date(firstSunday + 'T12:00:00Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(firstSunday) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== firstSunday || parsed.getUTCDay() !== 0)
        return invalid('firstSunday', 'Choose a real Sunday in the detachment time zone.');
    if (p.kind !== 'semester' && p.kind !== 'academic-year')
        return invalid('kind');
    if (p.policyVersion !== TRANSITION_POLICY || !Array.isArray(p.people) || p.people.length > 500)
        return invalid('people');
    const ids = new Set<string>();
    const people = p.people.map((value): TransitionPersonChange => {
        const r = object(value, ['personId', 'expectedVersion', 'asYear', 'rank', 'role', 'flightId', 'flightPathStatus'], 'people');
        const personId = adminIdentifier(r.personId);
        if (ids.has(personId) || !AS_YEARS.includes(r.asYear as DirectoryRecord['asYear']) || !FLIGHT_PATH_STATUSES.includes(r.flightPathStatus as DirectoryRecord['flightPathStatus']))
            return invalid('people');
        ids.add(personId);
        const result = { personId, expectedVersion: integer(r.expectedVersion, 'expectedVersion', 1, Number.MAX_SAFE_INTEGER),
            asYear: r.asYear as DirectoryRecord['asYear'], rank: text(r.rank, 'rank', 240, false), role: text(r.role, 'role', 240, false),
            flightId: r.flightId === null ? null : adminIdentifier(r.flightId), flightPathStatus: r.flightPathStatus as DirectoryRecord['flightPathStatus'] };
        if (p.kind !== 'semester' && operationallyActive(result) && result.flightId === null)
            return invalid('flightId', 'An operational cadet needs an explicit Flight.');
        return result;
    });
    if (Number(s.firstTrainingWeek) + Number(s.weeks) - 1 > 99)
        return invalid('schedule', 'Training weeks must remain within the reviewed 1–99 catalog bound.');
    const termId = adminIdentifier(t.termId);
    if (termId.length > 80 || termId === p.sourceTermId)
        return invalid('targetTerm');
    return { transitionId: adminIdentifier(p.transitionId), kind: p.kind, sourceTermId: adminIdentifier(p.sourceTermId),
        targetTerm: { termId, label: text(t.label, 'targetTerm.label'), sortOrder: integer(t.sortOrder, 'sortOrder', 0, 1000000) },
        policyVersion: TRANSITION_POLICY, reviewReason: text(p.reviewReason, 'reviewReason', 1000), people,
        ...(excluded ? {excludedPersonIds:(p.excludedPersonIds as unknown[]).map(id=>adminIdentifier(id))} : {}),
        ...(hasFlightPlan ? {flightPlan:parseFlightPlan(p.flightPlan)} : {}),
        ...(org ? {organization: {expectedVersion:integer(org.expectedVersion,'organization.expectedVersion',0,Number.MAX_SAFE_INTEGER-1),
            positions:parseWingPositions(org.positions)}} : {}),
        schedule: { firstSunday, firstTrainingWeek: integer(s.firstTrainingWeek, 'firstTrainingWeek', 1, 99), weeks: integer(s.weeks, 'weeks', 1, 20), mando: meeting(s.mando, 'mando'), llab: meeting(s.llab, 'llab') } };
}
/** Preserve inactive/exceptional records. These suggestions have no mutation path until reviewed. */
export type SemesterProgression = 'fall-spring' | 'spring-fall' | 'hold';
export function semesterAsYear(year: DirectoryRecord['asYear'], progression: SemesterProgression): DirectoryRecord['asYear'] {
    if (progression === 'hold') return year;
    if (year === 'AS100' || year === 'AS150') return progression === 'fall-spring' ? 'AS100' : 'AS200';
    if (year === 'AS200' || year === 'AS250') return progression === 'fall-spring' ? 'AS200' : 'AS300';
    if (year === 'AS300' && progression === 'spring-fall') return 'AS400';
    return year;
}

export function suggestAcademicProgression(person: DirectoryRecord, progression: SemesterProgression = 'spring-fall'): {
    asYear: DirectoryRecord['asYear'];
    rank: string;
    requiresReview: true;
} {
    const asYear = operationallyActive(person) ? semesterAsYear(person.asYear, progression) : person.asYear;
    const ranks: Record<string, string> = { AS100: 'C/4C', AS150: 'C/4C', AS200: 'C/3C', AS250: 'C/3C', AS500: 'C/3C', AS300: 'C/2d Lt', AS400: 'C/2d Lt' };
    return { asYear, rank: operationallyActive(person) ? ranks[asYear] ?? person.rank : person.rank, requiresReview: true };
}
function offsetDate(date: string, days: number): string { const d = new Date(date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); }
let localTimeFormatter: Intl.DateTimeFormat | undefined;
/** Resolve a local wall time and reject DST gaps/ambiguity instead of silently shifting an event. */
function localInstant(date: string, hour: number, minute: number): string {
    const desired = `${date}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    const formatter = localTimeFormatter ??= new Intl.DateTimeFormat('sv-SE', { timeZone: TRANSITION_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const utc = Date.parse(desired + ':00Z');
    const candidates = [4, 5].map(offset => new Date(utc + offset * 3600000)).filter(d => formatter.format(d).replace(' ', 'T') === desired);
    if (candidates.length !== 1)
        return invalid('schedule', 'A scheduled local time is ambiguous or unavailable at a daylight-saving change.');
    return candidates[0].toISOString();
}
export interface PreparedTransitionRoster {people:DirectoryRecord[];flightIds:string[];eligiblePersonIds:string[];}
export function prepareTransitionRoster(plan: TransitionPlan, snapshot: FrontendSnapshot): PreparedTransitionRoster {
    const current = snapshot.terms.filter(t => t.isCurrent);
    if (snapshot.diagnostics.length || current.length !== 1 || current[0].termId !== plan.sourceTermId
        || snapshot.terms.some(t => t.termId === plan.targetTerm.termId || t.sortOrder === plan.targetTerm.sortOrder)
        || plan.targetTerm.sortOrder <= current[0].sortOrder)
        return invalid('sourceTermId', 'Resolve the current term and catalog before preparing a new term.');
    if (plan.organization) {
        const anchors = new Set(['wing', 'operations', 'detachment', 'cadre-operations',
            ...snapshot.flights.map(f => f.flightId), ...snapshot.squadrons.map(s => s.squadronId)]);
        const positions = plan.organization.positions;
        if (!positions.some(p => p.id === 'wing' && p.semester)
            || positions.some(p => p.id.startsWith('job:')
                ? !p.parentId.startsWith('job:') && !anchors.has(p.parentId)
                : !anchors.has(p.id.replace(/:deputy$/, ''))))
            return invalid('organization', 'Check the Wing Commander and the current Flight and Squadron catalog.');
    }
    const changes = new Map(plan.people.map(p => [p.personId, p]));
    if (plan.people.some(p => !snapshot.people.some(existing => existing.personId === p.personId && existing.version === p.expectedVersion)))
        return invalid('people', 'A reviewed person or version is no longer current.');
    const people = snapshot.people.map(person => { const change = changes.get(person.personId); return change ? { ...person, ...change, version: person.version + 1, active: operationallyActive(change) } : person; });
    if (people.some(p => p.flightId && !snapshot.flights.some(f => f.flightId === p.flightId && f.squadronId)))
        return invalid('flightId');
    if (plan.excludedPersonIds?.some(id=>!people.some(p=>p.personId===id && p.flightId===null)))
        return invalid('excludedPersonIds','Check excluded cadets before preparing the semester.');
    const omitted=new Set(plan.flightPlan?.flights.filter(f=>f.omit).map(f=>f.id));
    if (plan.flightPlan) {
        const check=(base:{id:string;label:string}[],edits:{id:string;label:string}[])=>{
            const names=new Map(base.map(item=>[item.id,item.label]));
            if(new Set(edits.map(e=>e.id)).size!==edits.length) return invalid('flightPlan');
            for(const edit of edits) {
                if(!names.has(edit.id)) return invalid('flightPlan','A Flight or Squadron has changed. Reload the catalog.');
                if(edit.label) names.set(edit.id,edit.label);
            }
            if(new Set([...names.values()].map(label=>label.toLowerCase())).size!==names.size)
                return invalid('flightPlan','Use distinct Flight and Squadron names.');
        };
        check(snapshot.flights.map(f=>({id:f.flightId,label:f.label})),plan.flightPlan.flights);
        check(snapshot.squadrons.map(s=>({id:s.squadronId,label:s.label})),plan.flightPlan.squadrons);
        if(people.some(p=>p.active && p.flightId && omitted.has(p.flightId)))
            return invalid('flightPlan','Reassign cadets in omitted Flights.');
    }
    const flights = snapshot.flights.filter(f => f.squadronId && operationalFlight(f.label) && !omitted.has(f.flightId)).map(f => f.flightId);
    if (!flights.length)
        return invalid('schedule', 'At least one operational Flight is required.');
    const eligible = people.filter(p => p.active && p.flightId && flights.includes(p.flightId)).map(p => p.personId);
    return {people,flightIds:flights,eligiblePersonIds:eligible};
}
/** Bounded schedule calculation for one captured training week. */
export function prepareTransitionWeek(plan:TransitionPlan,roster:PreparedTransitionRoster,week:number):EventUpsert[] {
    if(!Number.isSafeInteger(week)||week<0||week>=plan.schedule.weeks) return invalid('schedule');
    const {flightIds:flights,eligiblePersonIds:eligible}=roster;
    const events: EventUpsert[] = [];
    {
        const trainingWeek = plan.schedule.firstTrainingWeek + week;
        const sunday = offsetDate(plan.schedule.firstSunday, week * 7);
        for (const type of ['mando', 'secondary', 'llab'] as const) {
            const config = type === 'secondary' ? null : plan.schedule[type];
            const startAt = config ? localInstant(offsetDate(sunday, config.weekday), config.hour, config.minute) : localInstant(sunday, 0, 0);
            const endAt = config ? new Date(Date.parse(startAt) + config.durationMinutes * 60000).toISOString() : localInstant(offsetDate(sunday, 6), 23, 59);
            const name = { mando: 'Mando PT', secondary: 'Secondary PT', llab: 'LLAB' }[type];
            events.push({ eventId: `${plan.targetTerm.termId}:tw${trainingWeek}:${type}`, expectedVersion: 0, termId: plan.targetTerm.termId,
                eventType: type, trainingWeek, displayOrder: week * 3 + events.length + 1, label: `TW-${trainingWeek} ${name}`, columnLabel: `${name} TW-${trainingWeek}`,
                expectedGroup: 'All Cadets', flightIds: flights, eligiblePersonIds: eligible, status: 'active', startAt, endAt, location: '', notes: '' });
        }
    }
    return events;
}

export function prepareTransition(plan:TransitionPlan,snapshot:FrontendSnapshot):{people:DirectoryRecord[];events:EventUpsert[]} {
 const roster=prepareTransitionRoster(plan,snapshot);return {people:roster.people,events:Array.from({length:plan.schedule.weeks},(_,week)=>prepareTransitionWeek(plan,roster,week)).flat()};
}
