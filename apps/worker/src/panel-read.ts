import { PANEL_PAGE_VERSION, PANEL_SECTIONS, resolvePanelAccess, type PanelAuthority, type PanelAuthorization, type PanelPage, type PanelRevision, type PanelSection } from '../../../packages/domain/src/panel-read.js';
import { FRONTEND_PAGE_MAX_BYTES, FRONTEND_SECTION_BOUNDS } from '../../../packages/domain/src/frontend-transport.js';
import { effectiveAccessGrants, effectiveAdminGrants, effectivePermissionMembers, explicitWingAdministratorSql } from './permission-grants.js';
import { excusalDecisionRowPermission, excusalScopeJoin, excusalScopeSelect } from './excusal-scope.js';
import { HttpError } from './http-error.js';
import { permissionSourceRevisionSql } from './permissions.js';
import { baselineRevisionSql, pairRevisionSql } from './corrections.js';
import type { CommandScopeGuard } from './command-scope.js';

interface Env { DB: D1Database; ENVIRONMENT: string; GENERATION: string; }
type Row = Record<string, unknown>;
const fail = (status: number, code: string): never => { throw new HttpError(status, code, 'Reload the panel with current account access before continuing.'); };
const identifier = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(v);

/** Exactly the fullSnapshot predicate from resolvePanelAccess; broad derived read grants alone do not suffice. */
export const wingPanelReadSql = (principal: string) => `EXISTS(SELECT 1 FROM principals p WHERE p.principal_id=${principal} AND p.active=1 AND (
  EXISTS(SELECT 1 FROM admin_grants g WHERE g.principal_id=p.principal_id AND g.capability='frontend.read' AND g.scope_kind='wing' AND g.scope_key='*')
  OR EXISTS(SELECT 1 FROM permission_managers m JOIN ${effectiveAdminGrants} g ON g.principal_id=m.principal_id
    WHERE m.principal_id=p.principal_id AND m.active=1 AND g.capability='frontend.read' AND g.scope_kind='wing' AND g.scope_key='*')))`;

export const wingPanelAdministratorSql = (principal: string) => `(${wingPanelReadSql(principal)} AND (
  EXISTS(SELECT 1 FROM permission_managers WHERE principal_id=${principal} AND active=1) OR
  ${explicitWingAdministratorSql(principal)}))`;

/** Repeated in the data transaction: revocation/catalog drift cannot race a previously computed scope. */
export function authorityStatements(env: Env, principal: string): D1PreparedStatement[] {
    const db = env.DB;
    return [
        db.prepare(`SELECT EXISTS(SELECT 1 FROM system_control WHERE singleton=1 AND environment=? AND generation=?) AS valid,
          EXISTS(SELECT 1 FROM principals WHERE principal_id=? AND active=1) AS active,
          EXISTS(SELECT 1 FROM permission_managers WHERE principal_id=? AND active=1) AS manager,
          (SELECT COUNT(*) FROM terms WHERE is_current=1) AS termCount,(SELECT term_id FROM terms WHERE is_current=1) AS termId,
          (SELECT COALESCE(MAX(audit_id),0) FROM audit_events) AS operations,(SELECT COALESCE(MAX(audit_id),0) FROM admin_audit_events) AS administration,
          (SELECT version FROM permission_policy_control WHERE singleton=1) AS permissionVersion,
          (SELECT policy_hash FROM permission_policy_control WHERE singleton=1) AS permissionHash,
          NOT EXISTS(SELECT 1 FROM legacy_import_runs WHERE state<>'complete') AND NOT EXISTS(SELECT 1 FROM legacy_operational_adoptions WHERE state<>'complete') AS ready,
          (SELECT COUNT(*) FROM event_roster_refresh_work) AS rosterPending`).bind(env.ENVIRONMENT, Number(env.GENERATION), principal, principal),
        ...['admin_grants', effectiveAdminGrants].map(table => db.prepare(`SELECT capability,scope_kind AS kind,scope_key AS scope FROM ${table} WHERE principal_id=? ORDER BY capability,kind,scope LIMIT 501`).bind(principal)),
        ...['access_grants', effectiveAccessGrants].map(table => db.prepare(`SELECT capability,unit_id AS flightId,subject_scope AS subjectScope FROM ${table} WHERE principal_id=? ORDER BY capability,flightId,subjectScope LIMIT 501`).bind(principal)),
        db.prepare(`SELECT principal_id AS principalId,source_kind AS sourceKind,source_id AS sourceId,source_version AS sourceVersion,linked_contact_id AS linkedContactId,
          linked_contact_version AS linkedContactVersion,source_role AS sourceRole,source_flight_id AS sourceFlightId,source_status AS sourceStatus,linked_contact_active AS linkedContactActive
          FROM ${effectivePermissionMembers} WHERE principal_id=? LIMIT 2`).bind(principal),
        db.prepare(`SELECT json_extract(commander.value,'$.squadronId') AS squadronId FROM permission_policy_control pc
          JOIN principal_accounts a ON a.principal_id=? JOIN ${effectivePermissionMembers} m ON m.principal_id=a.principal_id
          JOIN json_each(pc.policy_json,'$.google.squadronCommanders') commander
          WHERE pc.singleton=1 AND pc.enabled=1 AND json_extract(commander.value,'$.email')=a.email ORDER BY squadronId LIMIT 21`).bind(principal),
        db.prepare('SELECT u.unit_id AS flightId,u.label,h.squadron_id AS squadronId,u.roster_version AS rosterVersion FROM organizational_units u LEFT JOIN flight_hierarchy h ON h.unit_id=u.unit_id ORDER BY u.unit_id LIMIT 51'),
        db.prepare('SELECT squadron_id AS squadronId,label FROM squadrons ORDER BY squadron_id LIMIT 21'),
    ];
}
function authorityFrom(rows: Row[][]): PanelAuthority {
    if (rows[0][0]?.valid !== 1 || rows[0][0]?.active !== 1) fail(403, 'NOT_AUTHORIZED');
    if (rows.slice(1, 5).some(r => r.length > 500) || rows[5].length > 1 || rows[6].length > 20 || rows[7].length > 50 || rows[8].length > 20) fail(409, 'PANEL_SCOPE_TOO_LARGE');
    return {
        active: true, permissionManager: rows[0][0].manager === 1,
        explicitAdminGrants: rows[1] as unknown as PanelAuthority['explicitAdminGrants'], effectiveAdminGrants: rows[2] as unknown as PanelAuthority['effectiveAdminGrants'],
        explicitAccessGrants: rows[3] as unknown as PanelAuthority['explicitAccessGrants'], effectiveAccessGrants: rows[4] as unknown as PanelAuthority['effectiveAccessGrants'],
        member: (rows[5][0] ?? null) as unknown as PanelAuthority['member'], commanderSquadronIds: rows[6].map(r => String(r.squadronId)),
        flights: rows[7] as unknown as PanelAuthority['flights'], squadrons: rows[8] as unknown as PanelAuthority['squadrons'],
    };
}
export function panelSectionQueries() {
    const people = 'd.person_id AS personId,d.version,d.flight_id AS flightId,d.last_name AS lastName,d.first_name AS firstName,d.rank,d.as_year AS asYear,d.flight_path_status AS flightPathStatus';
    const queries: Record<PanelSection, { select: string; from: string; countFrom?: string; order: string; limit: number; }> = {
        people: { select: people, from: 'FROM directory_profiles d WHERE d.person_id IN(SELECT person_id FROM scoped_people)', order: 'd.person_id', limit: 64 },
        flights: { select: 'u.unit_id AS flightId,u.label,h.squadron_id AS squadronId,u.roster_version AS rosterVersion', from: 'FROM organizational_units u LEFT JOIN flight_hierarchy h ON h.unit_id=u.unit_id WHERE u.unit_id IN(SELECT flight_id FROM scoped_flights)', order: 'u.unit_id', limit: 50 },
        squadrons: { select: 's.squadron_id AS squadronId,s.label', from: 'FROM squadrons s WHERE s.squadron_id IN(SELECT h.squadron_id FROM flight_hierarchy h WHERE h.unit_id IN(SELECT flight_id FROM scoped_flights)) OR s.squadron_id IN(SELECT captured_squadron_id FROM visible_requests)', order: 's.squadron_id', limit: 20 },
        terms: { select: 'term_id AS termId,label,sort_order AS sortOrder,is_current AS isCurrent', from: 'FROM terms WHERE is_current=1', order: 'term_id', limit: 1 },
        events: { select: `e.event_id AS eventId,d.version,d.term_id AS termId,d.event_type AS eventType,d.training_week AS trainingWeek,d.display_order AS displayOrder,e.label,d.column_label AS columnLabel,d.expected_group AS expectedGroup,d.status,d.start_at AS startAt,d.end_at AS endAt,d.location,EXISTS(SELECT 1 FROM event_roster_versions v WHERE v.event_id=e.event_id AND v.version=d.version) AS hasRoster`, from: 'FROM events e JOIN event_details d ON d.event_id=e.event_id WHERE e.event_id IN(SELECT event_id FROM scoped_events)', order: 'd.display_order,e.event_id', limit: 32 },
        eventRosters: { select: 'm.event_id AS eventId,m.person_id AS personId', from: 'FROM event_roster_members m JOIN event_details d ON d.event_id=m.event_id AND d.version=m.version WHERE m.event_id IN(SELECT event_id FROM scoped_events) AND m.person_id IN(SELECT person_id FROM scoped_people)', countFrom: 'FROM event_details d CROSS JOIN event_roster_members m ON d.event_id=m.event_id AND d.version=m.version WHERE d.event_id IN(SELECT event_id FROM scoped_events) AND m.person_id IN(SELECT person_id FROM scoped_people)', order: 'm.event_id,m.person_id', limit: 256 },
        eventFlights: { select: 'event_id AS eventId,unit_id AS flightId', from: 'FROM event_units WHERE event_id IN(SELECT event_id FROM scoped_events) AND unit_id IN(SELECT flight_id FROM scoped_flights)', order: 'event_id,unit_id', limit: 256 },
        observations: { select: `'observation:'||o.observation_id AS factId,o.person_id AS personId,o.event_id AS eventId,a.audit_id AS 'order',o.code`, from: 'FROM attendance_observations o JOIN attendance_reports r ON r.report_id=o.report_id JOIN audit_events a ON a.command_id=r.command_id WHERE o.event_id IN(SELECT event_id FROM scoped_events) AND o.person_id IN(SELECT person_id FROM scoped_people)', order: 'o.observation_id', limit: 256 },
        requests: { select: `r.request_id AS requestId,r.person_id AS personId,p.display_name AS personDisplayName,r.event_id AS eventId,r.unit_id AS flightId,${excusalScopeSelect},COALESCE(a.audit_id,0) AS 'order',(r.origin='legacy' AND r.last_command_id IS NULL) AS legacyStateOnly,r.status,r.requested_outcome AS requestedOutcome,r.version,r.reason,r.submitted_at AS submittedAt,r.updated_at AS updatedAt,r.decided_at AS decidedAt,r.decision_reason AS decisionReason,r.can_decide AS canDecide`, from: `FROM visible_requests r JOIN people p ON p.person_id=r.person_id ${excusalScopeJoin} LEFT JOIN audit_events a ON a.command_id=r.last_command_id`, order: 'r.request_id', limit: 32 },
        corrections: { select: `'correction:'||c.correction_id AS factId,c.person_id AS personId,c.event_id AS eventId,a.audit_id AS 'order',c.code`, from: 'FROM attendance_corrections c JOIN audit_events a ON a.command_id=c.command_id WHERE c.event_id IN(SELECT event_id FROM scoped_events) AND c.person_id IN(SELECT person_id FROM scoped_people)', order: 'a.audit_id', limit: 256 },
        legacyBaselines: { select: `b.baseline_id AS baselineId,b.person_id AS personId,b.event_id AS eventId,b.code,${baselineRevisionSql} AS baselineRevision`, from: "FROM legacy_attendance_baselines b JOIN legacy_import_runs i ON i.import_run_id=b.import_run_id AND i.state='complete' WHERE b.event_id IN(SELECT event_id FROM scoped_events) AND b.person_id IN(SELECT person_id FROM scoped_people)", countFrom: "FROM legacy_attendance_baselines b WHERE b.import_run_id IN(SELECT import_run_id FROM legacy_import_runs WHERE state='complete') AND b.event_id IN(SELECT event_id FROM scoped_events) AND b.person_id IN(SELECT person_id FROM scoped_people)", order: 'b.person_id,b.event_id', limit: 256 },
    };
    return queries;
}

const wingOperationsCapabilities = ['frontend.read', 'directory.manage', 'leadership.manage', 'events.manage', 'attendance.correct'];
function hasWingOperations(authority: PanelAuthority) {
    const grants = new Set(authority.explicitAdminGrants.filter(g => g.kind === 'wing' && g.scope === '*').map(g => g.capability));
    return wingOperationsCapabilities.every(capability => grants.has(capability));
}

export function scopedPanelSource(principal: string, flightIds: readonly string[], mode: 'page' | 'counts' | 'browse', squadronCommander = false, wingDecision = false) {
    const decision = wingDecision ? {sql:'1',values:[]} : excusalDecisionRowPermission(principal);
    // Manifest counts reuse the same small scope sets in eleven subqueries. Keep
    // them within this transaction instead of recalculating decisions per count.
    // Page queries retain streaming plans so LIMIT can stop reads early.
    const browse = mode === 'browse';
    const materialized = mode === 'page' ? '' : 'MATERIALIZED ';
    // Compute this actor's decision scopes once per browse query. The row's
    // captured Squadron still controls commander access after a Flight moves.
    const decisionScopes = browse ? `decision_actor AS MATERIALIZED (
        SELECT principal_id FROM principals WHERE principal_id=? AND active=1),
      decision_flights AS MATERIALIZED (SELECT g.unit_id FROM decision_actor p JOIN access_grants g
        ON g.principal_id=p.principal_id WHERE g.capability='excusal.decide' AND g.subject_scope='unit'),
      decision_squadrons AS MATERIALIZED (SELECT json_extract(c.value,'$.squadronId') FROM decision_actor p
        JOIN principal_accounts a ON a.principal_id=p.principal_id
        JOIN ${effectivePermissionMembers} m ON m.principal_id=p.principal_id
        JOIN permission_policy_control pc ON pc.singleton=1 AND pc.enabled=1
        JOIN json_each(pc.policy_json,'$.google.squadronCommanders') c
        WHERE json_extract(c.value,'$.email')=a.email),` : '';
    const canDecide = browse ? '(r.unit_id IN(SELECT * FROM decision_flights) OR coalesce(sc.squadron_id IN(SELECT * FROM decision_squadrons),0))' : decision.sql;
    const admittedRequests = browse ? `WHERE r.event_id IN(SELECT d.event_id FROM event_details d
        WHERE d.term_id=(SELECT term_id FROM terms WHERE is_current=1))
        AND (r.origin='native' OR r.legacy_adoption_id IN(SELECT adoption_id FROM legacy_operational_adoptions WHERE state='complete'))
        AND (r.unit_id IN(SELECT flight_id FROM scoped_flights) OR r.person_id IN(SELECT person_id FROM scoped_people)
          OR r.unit_id IN(SELECT * FROM decision_flights) OR r.request_id IN(
            SELECT request_id FROM excusal_request_scopes WHERE squadron_id IN(SELECT * FROM decision_squadrons)))`
      : `JOIN event_details d ON d.event_id=r.event_id JOIN terms t ON t.term_id=d.term_id AND t.is_current=1
        WHERE r.origin='native' OR EXISTS(SELECT 1 FROM legacy_operational_adoptions a WHERE a.adoption_id=r.legacy_adoption_id AND a.state='complete')`;
    const cte = `WITH scoped_flights AS ${materialized}(SELECT value AS flight_id FROM json_each(?)), ${decisionScopes}
      scoped_people AS ${materialized}(SELECT d.person_id FROM directory_profiles d WHERE d.flight_id IN(SELECT flight_id FROM scoped_flights)
        AND d.flight_path_status NOT IN ('Inactive','Commissioned','Dropped') AND EXISTS(SELECT 1 FROM memberships m WHERE m.person_id=d.person_id AND m.unit_id=d.flight_id AND m.active=1)),
      candidates AS (SELECT r.request_id,r.event_id,r.person_id,r.unit_id,r.origin,r.last_command_id,r.status,r.requested_outcome,r.version,r.reason,
        r.submitted_at,r.updated_at,r.decided_at,r.decision_reason,sc.squadron_id AS captured_squadron_id,${canDecide} AS can_decide FROM excusal_records r ${excusalScopeJoin}
        ${admittedRequests}),
      visible_requests AS ${materialized}(SELECT * FROM candidates ${squadronCommander ? 'WHERE can_decide=1' : browse ? '' : 'WHERE can_decide=1 OR unit_id IN(SELECT flight_id FROM scoped_flights) OR person_id IN(SELECT person_id FROM scoped_people)'}),
      scoped_events AS ${materialized}(SELECT d.event_id FROM event_details d JOIN terms t ON t.term_id=d.term_id AND t.is_current=1
        WHERE EXISTS(SELECT 1 FROM event_units eu WHERE eu.event_id=d.event_id AND eu.unit_id IN(SELECT flight_id FROM scoped_flights))
          OR EXISTS(SELECT 1 FROM visible_requests r WHERE r.event_id=d.event_id)
          OR EXISTS(SELECT 1 FROM event_roster_members m WHERE m.event_id=d.event_id AND m.version=d.version AND m.person_id IN(SELECT person_id FROM scoped_people))
          OR EXISTS(SELECT 1 FROM attendance_observations o WHERE o.event_id=d.event_id AND o.person_id IN(SELECT person_id FROM scoped_people))
          OR EXISTS(SELECT 1 FROM attendance_corrections c WHERE c.event_id=d.event_id AND c.person_id IN(SELECT person_id FROM scoped_people))
          OR EXISTS(SELECT 1 FROM legacy_attendance_baselines b WHERE b.event_id=d.event_id AND b.person_id IN(SELECT person_id FROM scoped_people))) `;
    const bind = [JSON.stringify(flightIds), ...decision.values];
    return {cte, bind};
}

export async function readPanelContext(env:Env, principal:string) {
    const first = (await env.DB.batch<Row>(authorityStatements(env, principal))).map(r => r.results);
    return panelContextFromRows(first,principal);
}

export async function panelContextFromRows(first:Row[][], principal:string) {
    const authority = authorityFrom(first), access = resolvePanelAccess(authority);
    if (!access) return fail(403, 'NOT_AUTHORIZED');
    const control = first[0][0];
    if (control.ready !== 1) fail(409, 'SNAPSHOT_IMPORT_ACTIVE');
    if (Number(control.rosterPending)) fail(409, 'EVENT_ROSTERS_PENDING');
    if (control.termCount !== 1 || !control.termId) fail(409, 'TERM_SCOPE_UNAVAILABLE');
    const hashInput = JSON.stringify({ principalId: principal, authority, permissionVersion: control.permissionVersion, permissionHash: control.permissionHash, termId: control.termId });
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(hashInput));
    const revision: PanelRevision = { operations: Number(control.operations), administration: Number(control.administration), access: [...new Uint8Array(digest)].map(v => v.toString(16).padStart(2, '0')).join('') };
    return {first,access,control,revision,squadronCommander:authority.commanderSquadronIds.length > 0,wingDecision:hasWingOperations(authority)};
}

/** Signed adapter route; principalId must come from the panel server's verified session, never browser JSON. */
export async function panelSnapshotPage(env: Env, input: unknown, authorityOnly: boolean | "bookmark" = false): Promise<PanelPage> {
    if (!input || typeof input !== 'object' || Array.isArray(input)) fail(400, 'INVALID_PANEL_REQUEST');
    const req = input as Row;
    const selected = Object.hasOwn(req, 'sections');
    if (Object.keys(req).sort().join(',') !== `environment,generation,offset,principalId,revision,section${selected ? ',sections' : ''}` || !identifier(req.principalId)
        || !['manifest', 'verify', ...PANEL_SECTIONS].includes(String(req.section)) || !Number.isSafeInteger(req.offset) || Number(req.offset) < 0) fail(400, 'INVALID_PANEL_REQUEST');
    if (selected && (authorityOnly || req.section !== 'manifest' || !Array.isArray(req.sections)
        || req.sections.length > PANEL_SECTIONS.length || new Set(req.sections).size !== req.sections.length
        || req.sections.some(s => !PANEL_SECTIONS.includes(s as PanelSection)))) fail(400, 'INVALID_PANEL_REQUEST');
    const selectedSections = selected ? PANEL_SECTIONS.filter(s => (req.sections as unknown[]).includes(s)) : PANEL_SECTIONS;
    const partial = selectedSections.length !== PANEL_SECTIONS.length;
    if (req.environment !== env.ENVIRONMENT || req.generation !== Number(env.GENERATION)) fail(409, 'WRONG_GENERATION');
    const section = req.section as PanelPage['section'], offset = Number(req.offset), expected = req.revision as PanelRevision | null, principal = String(req.principalId);
    if (section === 'manifest' ? expected !== null || offset !== 0 : !expected || typeof expected !== 'object' || Array.isArray(expected)
        || Object.keys(expected).sort().join(',') !== 'access,administration,operations' || typeof expected.access !== 'string' || !/^[a-f0-9]{64}$/.test(expected.access)
        || ![expected.operations, expected.administration].every(v => Number.isSafeInteger(v) && v >= 0)) fail(400, 'INVALID_PANEL_REQUEST');
    if (section === 'verify' && offset !== 0 || section !== 'manifest' && section !== 'verify' && offset > FRONTEND_SECTION_BOUNDS[section]) fail(400, 'INVALID_PANEL_REQUEST');
    const {first,access,control,revision,squadronCommander,wingDecision} = await readPanelContext(env,principal);
    if (expected && (expected.operations !== revision.operations || expected.administration !== revision.administration || expected.access !== revision.access)) fail(409, 'SNAPSHOT_CHANGED');
    const response: PanelPage = { contractVersion: PANEL_PAGE_VERSION, environment: env.ENVIRONMENT as PanelPage['environment'], generation: Number(env.GENERATION), section, revision, scope: { termId: String(control.termId), currentTermId: String(control.termId) }, access };
    // All authority inputs came from one transactional D1 batch. There are no business rows to fence.
    if (authorityOnly === "bookmark") return {...response, section:'verify', verified:true};
    const {cte, bind} = scopedPanelSource(principal, access.flightIds, section === "manifest" ? "counts" : "page", squadronCommander && !access.capabilities.fullSnapshot, wingDecision);
    const allQueries = panelSectionQueries(), statements = authorityStatements(env, principal), dataIndex = statements.length;
    if (!authorityOnly && section === 'manifest' && selectedSections.length) statements.push(env.DB.prepare(`${cte} SELECT ${selectedSections.map(s => `(SELECT COUNT(*) ${allQueries[s].countFrom ?? allQueries[s].from}) AS ${s}`).join(',')}`).bind(...bind));
    else if (section !== 'verify' && section !== 'manifest') {
        const q = allQueries[section];
        statements.push(env.DB.prepare(`${cte} SELECT ${q.select} ${q.from} ORDER BY ${q.order} LIMIT ? OFFSET ?`).bind(...bind, q.limit + 1, offset));
    }
    const second = await env.DB.batch<Row>(statements);
    if (JSON.stringify(first) !== JSON.stringify(second.slice(0, dataIndex).map(r => r.results))) fail(409, 'SNAPSHOT_CHANGED');
    if (authorityOnly || section === 'verify') return { ...response, section: 'verify', verified: true };
    if (section === 'manifest') {
        const counts = second[dataIndex]?.results[0] ?? {}, sections = selectedSections.map(section => ({ section, count: Number(counts[section]) }));
        if (sections.some(s => s.count > FRONTEND_SECTION_BOUNDS[s.section])) fail(409, 'SNAPSHOT_TOO_LARGE');
        return { ...response, sections, ...(partial ? { partial: true as const } : {}) };
    }
    const q = allQueries[section], source = second[dataIndex].results, rows: Row[] = [];
    let bytes = new TextEncoder().encode(JSON.stringify(response)).length + 100;
    for (const raw of source.slice(0, q.limit)) {
        const row = section === 'requests' ? { ...raw, canDecide: raw.canDecide === 1, legacyStateOnly: raw.legacyStateOnly === 1 } : raw;
        const size = new TextEncoder().encode(JSON.stringify(row)).length + 1;
        if (bytes + size > FRONTEND_PAGE_MAX_BYTES) { if (!rows.length) fail(409, 'SNAPSHOT_ROW_TOO_LARGE'); break; }
        bytes += size; rows.push(row);
    }
    return { ...response, offset, nextOffset: source.length > rows.length ? offset + rows.length : null, rows };
}

/** A single coherent access/revision read without recounting business records. */
export async function panelReadAuthority(env: Env, input: unknown, bookmark?:string): Promise<PanelPage> {
    if (!input || typeof input !== 'object' || Array.isArray(input)
        || Object.keys(input).sort().join(',') !== 'environment,generation,principalId') fail(400, 'INVALID_PANEL_REQUEST');
    return panelSnapshotPage(env, { ...(input as Row), section: 'manifest', offset: 0, revision: null }, bookmark ? 'bookmark' : true);
}

/** Capture exactly the authority inputs used by resolvePanelAccess, including out-of-band revocation.
 * The JSON is private SQL guard material, never returned to the browser or treated as a bearer token. */
function scopeRevision(principal: string): CommandScopeGuard {
    const grant = (table: string, columns: string) => `(SELECT json_group_array(json_array(${columns})) FROM (SELECT * FROM ${table} WHERE principal_id=(SELECT principal_id FROM panel_actor) ORDER BY ${columns}))`;
    return {
        sql: `WITH panel_actor AS (SELECT ? AS principal_id) SELECT json_array((${permissionSourceRevisionSql}),
          (SELECT json_array(environment,generation) FROM system_control WHERE singleton=1),
          (SELECT json_array(enabled,version,policy_hash,config_json) FROM permission_policy_control WHERE singleton=1),
          (SELECT json_group_array(json_array(term_id,is_current)) FROM (SELECT term_id,is_current FROM terms ORDER BY term_id)),
          ${grant('admin_grants', 'capability,scope_kind,scope_key')},${grant('access_grants', 'capability,unit_id,subject_scope')},
          ${grant('role_admin_grants', 'capability,scope_kind,scope_key')},${grant('role_access_grants', 'capability,unit_id,subject_scope')},
          ${grant('role_permission_members', 'source_kind,source_id,source_version,linked_contact_id,linked_contact_version,policy_version,source_role,source_flight_id,source_status,linked_contact_active')},
          (SELECT COUNT(*) FROM legacy_import_runs WHERE state<>'complete'),(SELECT COUNT(*) FROM legacy_operational_adoptions WHERE state<>'complete'),(SELECT COUNT(*) FROM event_roster_refresh_work)) AS revision`,
        values: [principal],
    };
}

/** Targeted preview and an internal atomic commit/replay guard. No state is changed or grant inferred. */
export async function preparePanelAuthorization(env: Env, input: unknown, { allowWingDecision = true, correctionCommit = false } = {}): Promise<{ authorization: PanelAuthorization; guard: CommandScopeGuard }> {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return fail(400, 'INVALID_PANEL_REQUEST');
    const req = input as Row, target = req.target as Row;
    if (Object.keys(req).sort().join(',') !== 'environment,generation,operation,principalId,target' || !identifier(req.principalId)
        || !['excusal.decide', 'attendance.correct'].includes(String(req.operation)) || !target || typeof target !== 'object' || Array.isArray(target)) return fail(400, 'INVALID_PANEL_REQUEST');
    const decision = req.operation === 'excusal.decide';
    const commit = !decision && correctionCommit;
    if (Object.keys(target).sort().join(',') !== (decision ? 'requestId' : 'eventId,personId') || Object.values(target).some(v => !identifier(v))) return fail(400, 'INVALID_PANEL_REQUEST');
    if (req.environment !== env.ENVIRONMENT || req.generation !== Number(env.GENERATION)) return fail(409, 'WRONG_GENERATION');
    const principal = String(req.principalId), source = scopeRevision(principal);
    const authorityQueries = authorityStatements(env, principal), sourceIndex = authorityQueries.length;
    const initial = await env.DB.batch<Row>([...authorityQueries, env.DB.prepare(source.sql).bind(...source.values)]);
    const authority = authorityFrom(initial.slice(0, sourceIndex).map(r => r.results));
    const access = resolvePanelAccess(authority);
    if (!access) return fail(403, 'NOT_AUTHORIZED');
    const control = initial[0].results[0];
    if (control.ready !== 1) return fail(409, 'SNAPSHOT_IMPORT_ACTIVE');
    if (Number(control.rosterPending)) return fail(409, 'EVENT_ROSTERS_PENDING');
    if (control.termCount !== 1 || !control.termId) return fail(409, 'TERM_SCOPE_UNAVAILABLE');
    const sourceValue = String(initial[sourceIndex].results[0].revision), full = access.capabilities.fullSnapshot ? 1 : 0;
    let from: string, select: string, targetValues: (string | number | null)[], selectValues: (string | number | null)[] = [];
    const wingExcusalDecision = decision && allowWingDecision && hasWingOperations(authority);
    if (decision) {
        const permission = wingExcusalDecision ? {sql:'1',values:[]} : excusalDecisionRowPermission(principal);
        from = `FROM excusal_records r JOIN event_details d ON d.event_id=r.event_id WHERE r.request_id=? AND d.status='active'
          AND (r.origin='native' OR EXISTS(SELECT 1 FROM legacy_operational_adoptions a WHERE a.adoption_id=r.legacy_adoption_id AND a.state='complete'))
          AND (?=1 OR EXISTS(SELECT 1 FROM terms t WHERE t.term_id=d.term_id AND t.is_current=1)) AND ${permission.sql}`;
        select = 'r.version AS expectedVersion,r.status,r.requested_outcome AS requestedOutcome,r.reason,r.decision_reason AS decisionReason';
        targetValues = [String(target.requestId), full, ...permission.values];
    } else {
        from = `FROM event_details d JOIN event_roster_members m ON m.event_id=d.event_id AND m.version=d.version
          LEFT JOIN directory_profiles p ON p.person_id=m.person_id WHERE d.event_id=? AND m.person_id=?
          AND (d.status='active' OR EXISTS(SELECT 1 FROM terms t WHERE t.term_id=d.term_id AND t.is_current=0))
          AND EXISTS(SELECT 1 FROM principals actor JOIN ${effectiveAdminGrants} g ON g.principal_id=actor.principal_id WHERE actor.principal_id=? AND actor.active=1
            AND g.capability='attendance.correct' AND (g.scope_kind='wing' AND g.scope_key='*' OR g.scope_kind='flight' AND g.scope_key=m.flight_id))
          AND (?=1 OR (EXISTS(SELECT 1 FROM terms t WHERE t.term_id=d.term_id AND t.is_current=1)
            AND p.flight_id IN(SELECT value FROM json_each(?)) AND m.flight_id IN(SELECT value FROM json_each(?))
            AND p.flight_path_status NOT IN('Inactive','Commissioned','Dropped')
            AND EXISTS(SELECT 1 FROM memberships current_member WHERE current_member.person_id=p.person_id AND current_member.unit_id=p.flight_id AND current_member.active=1)))`;
        select = 'd.version AS expectedEventVersion,m.flight_id AS flightId';
        if (!commit) {
            select += `,(${pairRevisionSql}) AS expectedBaseVersion`;
            selectValues = [String(target.eventId), String(target.personId)];
        }
        const flights = JSON.stringify(access.capabilities.attendanceCorrectionFlightIds);
        targetValues = [String(target.eventId), String(target.personId), principal, full, flights, flights];
    }
    const targetStatement = env.DB.prepare(`SELECT ${select} ${from}`).bind(...selectValues, ...targetValues);
    // The correction write and receipt replay both fence the source revision.
    // The write also checks the cell version; a standalone preview must read it here.
    let current: Row | null;
    if (commit) {
        current = await targetStatement.first<Row>();
    } else {
        const rows = await env.DB.batch<Row>([env.DB.prepare(source.sql).bind(...source.values), targetStatement]);
        if (rows[0].results[0]?.revision !== sourceValue) return fail(409, 'SNAPSHOT_CHANGED');
        current = rows[1].results[0] ?? null;
    }
    if (!current && decision)
        throw new HttpError(403, 'EXCUSAL_DECISION_NOT_AUTHORIZED', 'Your account cannot decide this excusal. The Squadron Commander or an authorized reviewer can help.');
    if (!current) return fail(403, 'NOT_AUTHORIZED');
    return {
        authorization: { contractVersion: 'panel-authorization-v1', environment: env.ENVIRONMENT as PanelAuthorization['environment'], generation: Number(env.GENERATION), allowed: true,
            operation: req.operation, target, current } as PanelAuthorization,
        guard: { ...(wingExcusalDecision ? { wingExcusalDecision: true } : {}), sql: `(${source.sql})=? AND EXISTS(SELECT 1 ${from})`, values: [...source.values, sourceValue, ...targetValues] },
    };
}
