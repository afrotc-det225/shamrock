import {
  resolveCell,
  type ReportingCorrection,
  type ReportingObservation,
  type ReportingRequest,
  type ReportingLegacyBaseline,
} from "../../../packages/domain/src/frontend-reporting.js";
import { cadetAttendanceFacts } from "./frontend-transport.js";
import { attendancePairRevision } from "./corrections.js";

export type ScheduledFlightEvent = {
  eventId: string;
  termId: string;
  label: string;
  startAt: string;
  endAt: string | null;
};
export function scheduledFlightEvents(
  db: D1Database,
  flight: string,
) {
  return db
    .prepare(
      `SELECT e.event_id AS eventId,e.label,d.term_id AS termId,d.start_at AS startAt,d.end_at AS endAt
    FROM event_units u JOIN events e USING(event_id) JOIN event_details d USING(event_id)
    WHERE u.unit_id=? AND e.active=1 AND d.status='active' AND d.term_id=(SELECT term_id FROM terms WHERE is_current=1)
      AND d.start_at IS NOT NULL
    ORDER BY julianday(d.start_at), d.display_order,e.event_id`,
    )
    .bind(flight);
}
export function currentFlightEvent(
  events: ScheduledFlightEvent[],
  now: string,
) {
  const started = events.filter(
    (e) => Date.parse(e.startAt) <= Date.parse(now) && Date.parse(e.endAt ?? e.startAt) > Date.parse(now),
  );
  const next = events.find((e) => Date.parse(e.startAt) > Date.parse(now));
  const event = started.at(-1) ?? next;
  // A shorter session can start during a week-long event.
  const boundary = [event?.endAt, next?.startAt]
    .filter((t): t is string => !!t && Date.parse(t) > Date.parse(now))
    .sort((a, b) => Date.parse(a) - Date.parse(b))[0];
  return { event, refreshAt: boundary ?? null };
}
// Both My Flight lists use the same Directory contact address.
export const flightContactColumns = `d.first_name AS firstName,d.last_name AS lastName,d.as_year AS asYear,d.rank,d.role,d.phone,
  COALESCE((SELECT email FROM directory_contact_emails WHERE person_id=d.person_id),d.email) AS email`;
// A Flight roster and a correction review must show the same effective mark.
type Row = Record<string, unknown>;
function markQueries(db: D1Database, scope: (alias:string)=>string, ...values: string[]) {
  const fact = (alias: string, source: { select: string; from: string }) =>
    db.prepare("SELECT " + source.select + " " + source.from + scope(alias)).bind(...values);
  return [
    fact("o", cadetAttendanceFacts.observations),
    fact("c", cadetAttendanceFacts.corrections),
    fact("b", cadetAttendanceFacts.baselines),
    db.prepare(
      `SELECT r.person_id AS personId,r.event_id AS eventId,r.request_id AS requestId,r.status,
      r.requested_outcome AS requestedOutcome,COALESCE(a.audit_id,0) AS 'order' FROM excusal_records r LEFT JOIN audit_events a ON a.command_id=r.last_command_id
      ${scope("r")} AND (r.origin='native' OR (r.last_command_id IS NOT NULL AND EXISTS(SELECT 1 FROM legacy_operational_adoptions l
      WHERE l.adoption_id=r.legacy_adoption_id AND l.state='complete')))`,
    ).bind(...values),
  ];
}
function currentMark(event: Pick<ScheduledFlightEvent,"termId"|"eventId">, personId:string, facts: Row[][]) {
  const pair = (index: number) => facts[index].filter(row => row.personId===personId && row.eventId===event.eventId);
  return resolveCell(
    event, personId, pair(0) as unknown as ReportingObservation[],
    pair(1) as unknown as ReportingCorrection[], pair(3) as unknown as ReportingRequest[],
    true, [], pair(2)[0] as unknown as ReportingLegacyBaseline | undefined,
  );
}

// Accept only open requests already visible to this reviewer. The caller
// rechecks the viewer's assignment in the same batch as the marks.
export function correctionMarkQueries(db:D1Database, actionIds:string[]) {
  const pending=`FROM json_each(?) ids JOIN cadet_workspace_actions a ON a.action_id=ids.value
    JOIN memberships m ON m.person_id=a.subject_person_id AND m.unit_id=a.flight_id AND m.active=1
    JOIN directory_profiles p ON p.person_id=m.person_id AND p.flight_id=m.unit_id
    JOIN event_details d ON d.event_id=a.event_id AND d.status='active'
    JOIN terms t ON t.term_id=d.term_id AND t.is_current=1
    WHERE p.flight_path_status NOT IN ('Inactive','Dropped','Commissioned')
      AND NOT EXISTS (SELECT 1 FROM cadet_workspace_actions done WHERE done.parent_id=a.action_id)
      AND (NOT EXISTS(SELECT 1 FROM event_roster_versions v WHERE v.event_id=d.event_id AND v.version=d.version)
        OR EXISTS(SELECT 1 FROM event_roster_members r WHERE r.event_id=d.event_id AND r.version=d.version
          AND r.person_id=m.person_id AND r.flight_id=m.unit_id))`;
  const ids=JSON.stringify(actionIds);
  const scope=(alias:string)=>` WHERE (${alias}.person_id,${alias}.event_id) IN (SELECT m.person_id, d.event_id ${pending})`;
  return [
    db.prepare(`SELECT a.action_id AS actionId,m.person_id AS personId,d.event_id AS eventId,d.term_id AS termId ${pending}`).bind(ids),
    ...markQueries(db,scope,ids),
  ];
}
export function correctionMarks([requests,...facts]:Row[][]) {
  return new Map(requests.map(r=>[r.actionId,currentMark({eventId:String(r.eventId),termId:String(r.termId)},String(r.personId),facts).effectiveCode]));
}

export async function flightAttendance(
  db: D1Database,
  event: ScheduledFlightEvent,
  flight: string,
) {
  const members = db
    .prepare(
      `SELECT d.person_id AS personId,${flightContactColumns},e.version AS eventVersion,
      CASE WHEN v.event_id IS NOT NULL THEN ${attendancePairRevision('e.event_id','m.person_id')} END AS baseVersion
    FROM memberships m JOIN directory_profiles d ON d.person_id=m.person_id AND d.flight_id=m.unit_id
    JOIN event_details e ON e.event_id=?
    LEFT JOIN event_roster_versions v ON v.event_id=e.event_id AND v.version=e.version
    WHERE m.unit_id=? AND m.active=1 AND d.flight_path_status NOT IN ('Inactive','Dropped','Commissioned')
    AND (v.event_id IS NULL
      OR EXISTS(SELECT 1 FROM event_roster_members r WHERE r.event_id=e.event_id AND r.version=e.version AND r.person_id=m.person_id AND r.flight_id=m.unit_id))
    ORDER BY d.last_name,d.first_name,d.person_id`,
    )
    .bind(event.eventId, flight);
  const scope = (alias: string) =>
    ` WHERE ${alias}.event_id=? AND ${alias}.person_id IN (SELECT person_id FROM memberships WHERE unit_id=? AND active=1)`;
  const [roster,...rows] = await db.batch<Row>([members,...markQueries(db,scope,event.eventId,flight)]);
  const facts=rows.map(row=>row.results);
  return roster.results.map((member) => {
    const cell=currentMark(event,String(member.personId),facts);
    return {
      ...member,
      code: cell.effectiveCode,
      needsReview: cell.needsReview,
    };
  });
}
