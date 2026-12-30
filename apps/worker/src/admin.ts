import { type Environment, panelSource } from '../../../packages/domain/src/environment.js';
import { parsePublicationPin, retainedPublicationPin, reviewedPublicationGuard, reviewedPublicationState, reviewedPublicationToken } from './reviewed-publication.js';
import { excusalScopeSelect, excusalScopeJoin } from './excusal-scope.js';
import { frontendAttendanceVersions } from '../../../packages/domain/src/frontend-transport.js';
import { markManagedFutureRosters } from './event-rosters.js';
import { preparePermissionMutation, permissionManagerSql } from './permissions.js';
import { explicitWingAdministratorSql, effectiveAdminGrants } from './permission-grants.js';
import { attendanceVersionsSql, baselineRevisionSql, correctionReceipt } from './corrections.js';
import { adminIdentifier, DIRECTORY_FIELDS, directoryLeadershipRole, operationallyActive, parseAdminCommand, type AdminCommand, type DirectoryRecord, type FrontendSnapshot, type LeadershipRecord, } from '../../../packages/domain/src/admin.js';
import { selfServiceRoles } from "../../../packages/domain/src/flight-roles.js";
import {profileFieldIssue} from "../../../packages/domain/src/profile-fields.js";
import { HttpError } from './http-error.js';
interface AdminEnv {
  DB: D1Database;
  ENVIRONMENT: string;
  GENERATION: string;
}
type Value = string | number | null;
const stmt = (db: D1Database, sql: string, ...values: Value[]) => db.prepare(sql).bind(...values);
const digest = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))), b => b.toString(16).padStart(2, '0')).join('');
const control = (write = true) => `EXISTS(SELECT 1 FROM system_control WHERE singleton=1 AND environment=? AND generation=?${write ? ' AND accepting_commands=1' : ''})`;
// Empty scope is wing-only. Flight grants cannot mutate a wing-wide event or Leadership contact.
function permission(principal: string, capability: string, scopes: string[]): {
  sql: string;
  values: Value[];
} {
  return { sql: `EXISTS(SELECT 1 FROM principals WHERE principal_id=? AND active=1) AND (
  EXISTS(SELECT 1 FROM ${effectiveAdminGrants} WHERE principal_id=? AND capability=? AND scope_kind='wing' AND scope_key='*') OR
  (json_array_length(?)>0 AND NOT EXISTS(SELECT 1 FROM json_each(?) s WHERE NOT EXISTS(
   SELECT 1 FROM ${effectiveAdminGrants} WHERE principal_id=? AND capability=? AND scope_kind='flight' AND scope_key=s.value))))`,
    values: [principal, principal, capability, JSON.stringify(scopes), JSON.stringify(scopes), principal, capability] };
}
function commandAuth(env: AdminEnv, c: AdminCommand, capability: string, scopes: string[], targetId: string, directoryDelegation: boolean) {
  const p = c.operation === 'directory.selfUpdate'
    ? { sql: 'EXISTS(SELECT 1 FROM principals WHERE principal_id=? AND person_id=? AND active=1)', values: [c.actor.principalId, c.payload.personId] }
    : c.operation === 'directory.enroll' ? { sql: '(NOT EXISTS(SELECT 1 FROM principals WHERE principal_id=?) OR EXISTS(SELECT 1 FROM principals WHERE principal_id=? AND person_id=? AND active=1))', values: [c.actor.principalId, c.actor.principalId, targetId] }
    : permission(c.actor.principalId, capability, scopes);
  if (!directoryDelegation && c.operation === 'directory.selfUpdate' && c.source.resourceKey === panelSource(env.ENVIRONMENT).resourceKey) {
    p.sql += ` AND EXISTS(SELECT 1 FROM principals p JOIN principal_accounts a USING(principal_id)
      JOIN directory_profiles d ON d.person_id=p.person_id AND lower(d.email)=a.email
      JOIN memberships m ON m.person_id=p.person_id AND m.unit_id=d.flight_id AND m.active=1
      WHERE p.principal_id=? AND d.flight_path_status NOT IN ('Inactive','Dropped','Commissioned'))`;
    p.values.push(c.actor.principalId);
  }
  return { sql: `${control()} AND ${p.sql} AND EXISTS(SELECT 1 FROM adapter_sources WHERE source_kind=? AND resource_key=? AND active=1)`, values: [env.ENVIRONMENT, Number(env.GENERATION), ...p.values, c.source.kind, c.source.resourceKey] };
}
interface Receipt {
  commandId: string;
  status: 'committed';
  operation: AdminCommand['operation'];
  result: {
    targetId: string;
    version: number;
  };
  pendingEffects: true;
}
interface StoredReceipt {
  hash: string;
  receipt: string;
  actorId: string;
  capability: string;
  scopes: string;
  sourceKind: string;
  sourceResource: string;
  targetId: string;
  operation: string;
  managerRequired: number;
  wingAdmin: number;
}
async function priorReceipt(env: AdminEnv, c: AdminCommand, hash: string): Promise<Receipt | null> {
  // All authorization facts and the receipt are read in one transaction, even on replay.
  const rows = await env.DB.batch<Record<string, unknown>>([
    stmt(env.DB, `SELECT payload_hash AS hash,receipt_json AS receipt,actor_id AS actorId,capability,scopes_json AS scopes,
   source_kind AS sourceKind,source_resource AS sourceResource,target_id AS targetId,operation,EXISTS(SELECT 1 FROM permission_command_requirements pr WHERE pr.command_id=admin_commands.command_id) AS managerRequired,
   CASE WHEN capability IN ('directory.drop','directory.correctEmail') THEN (${explicitWingAdministratorSql('admin_commands.actor_id')}) ELSE 0 END AS wingAdmin FROM admin_commands WHERE command_id=?`, c.commandId),
    stmt(env.DB, `SELECT (${control()}) AS allowed`, env.ENVIRONMENT, Number(env.GENERATION)),
    stmt(env.DB, `SELECT active,person_id AS personId FROM principals WHERE principal_id=?`, c.actor.principalId),
    stmt(env.DB, `SELECT capability,scope_kind AS kind,scope_key AS scope FROM ${effectiveAdminGrants} WHERE principal_id=?`, c.actor.principalId),
    stmt(env.DB, `SELECT active FROM adapter_sources WHERE source_kind=? AND resource_key=?`, c.source.kind, c.source.resourceKey),
  ]);
  const row = rows[0].results[0] as unknown as StoredReceipt | undefined;
  if (!row)
    return null;
  if (row.managerRequired && !(await stmt(env.DB, `SELECT (${permissionManagerSql}) AS allowed`, c.actor.principalId).first<{allowed:number}>())?.allowed) throw new HttpError(403, 'NOT_AUTHORIZED', 'Current permission-manager authority is required.');
  const scopes = JSON.parse(row.scopes) as string[];
  const grants = rows[3].results as {
    capability: string;
    kind: string;
    scope: string;
  }[];
  const relevant = grants.filter(g => g.capability === row.capability);
  let authorized: boolean;
  if (row.capability === 'directory.drop' || row.capability === 'directory.correctEmail') authorized = !!row.wingAdmin;
  else if (['directory.selfUpdate','directory.enroll'].includes(row.operation)) authorized = rows[2].results[0]?.personId === row.targetId;
  else authorized = relevant.some(g => g.kind === 'wing' && g.scope === '*') ||
    (scopes.length > 0 && scopes.every(s => relevant.some(g => g.kind === 'flight' && g.scope === s)));
  if (row.actorId !== c.actor.principalId || rows[1].results[0]?.allowed !== 1 || rows[2].results[0]?.active !== 1 || rows[4].results[0]?.active !== 1 || !authorized) {
    throw new HttpError(403, 'NOT_AUTHORIZED', 'The actor, source or operation is not currently authorized.');
  }
  if (row.hash !== hash)
    throw new HttpError(409, 'COMMAND_ID_CONFLICT', 'This command ID was already used for different input.');
  return JSON.parse(row.receipt) as Receipt;
}
const profileColumns = ['last_name', 'first_name', 'as_year', 'rank', 'role', 'university', 'email', 'phone', 'dorm', 'cip_broad_area', 'cip_code', 'afsc', 'home_town', 'home_state', 'class_year', 'date_of_birth', 'flight_path_status', 'photo_link'];
const profileSelect = profileColumns.map((column, i) => `d.${column} AS ${DIRECTORY_FIELDS[i]}`).join(',');
const profileProjection = `SELECT d.person_id AS personId,d.version,d.flight_id AS flightId,${profileSelect} FROM directory_profiles d`;
export async function acceptAdminCommand(env: AdminEnv, input: unknown, directoryDelegation=false): Promise<Receipt> {
  const c = parseAdminCommand(input);
  if (c.environment !== env.ENVIRONMENT || c.generation !== Number(env.GENERATION))
    throw new HttpError(409, 'WRONG_GENERATION', 'Reload the current environment before submitting.');
  const hash = await digest(JSON.stringify(c));
  const previous = await priorReceipt(env, c, hash);
  if (previous)
    return previous;
  function validateWebFields(fields: object, original: object = {}) {
    if (c.source.resourceKey !== panelSource(env.ENVIRONMENT).resourceKey && !(env.ENVIRONMENT === "local" && c.source.resourceKey === "admin-panel")) return;
    const saved = original as Record<string, unknown>;
    const broadArea = (fields as Partial<DirectoryRecord>).cipBroadArea;
    for (const [key,value] of Object.entries(fields)) {
      if (value === saved[key] && !(key === "cipCode" && broadArea !== saved.cipBroadArea)) continue;
      const issue = profileFieldIssue(key,value,broadArea);
      if (issue) throw new HttpError(400,"INVALID_PROFILE_FIELD",issue);
    }
  }
  const now = new Date().toISOString();
  const writes: D1PreparedStatement[] = [], identityWrites: D1PreparedStatement[] = [];
  let rosterFlights:string[]=[];
  let resultVersion = c.operation === 'directory.enroll' ? 1 : c.payload.expectedVersion + 1;
  let before: unknown = null;
  let scopes: string[] = [];
  let targetId: string;
  let capability: string;
  let condition: string;
  let conditionValues: Value[];
  let enrollmentDuplicate: {sql:string;values:Value[]}|null=null;
  if (c.operation === 'directory.enroll') {
    const p = c.payload, emailHash = await digest(p.verifiedEmail);
    if (c.actor.principalId !== `google.${emailHash}`) throw new HttpError(400, 'INVALID_IDENTITY', 'Enrollment must bind the attested verified account.');
    const facts = await env.DB.batch<Record<string,unknown>>([
      stmt(env.DB, 'SELECT person_id AS personId,active FROM principals WHERE principal_id=?', c.actor.principalId),
      stmt(env.DB, `${profileProjection} WHERE lower(d.email)=? ORDER BY d.person_id LIMIT 2`, p.verifiedEmail),
    ]);
    const principal = facts[0].results[0] as {personId:string|null;active:number}|undefined;
    const matches = facts[1].results as unknown as DirectoryRecord[];
    if (matches.length > 1 || (principal && (!principal.active || !principal.personId))) throw new HttpError(409, 'ENROLLMENT_REVIEW_REQUIRED', 'Resolve duplicate or revoked enrollment identity before activation.');
    targetId = principal?.personId ?? matches[0]?.personId ?? `person.${emailHash}`;
    const existing = await stmt(env.DB, `${profileProjection} WHERE d.person_id=?`, targetId).first<DirectoryRecord>();
    if (matches[0] && matches[0].personId !== targetId) throw new HttpError(409, 'ENROLLMENT_REVIEW_REQUIRED', 'Verified account identity conflicts with an existing profile.');
    if (existing && !operationallyActive(existing)) throw new HttpError(409, 'ENROLLMENT_REVIEW_REQUIRED', 'A Directory manager must review a previously inactive enrollment.');
    before = { principal: principal ?? null, profile: existing };
    capability = 'directory.enroll'; scopes = [existing?.flightId ?? p.flightId].filter((v):v is string=>!!v); resultVersion = existing?.version ?? 1;
    condition = `COALESCE((SELECT version FROM directory_profiles WHERE person_id=?),0)=?
      AND (SELECT COUNT(*) FROM directory_profiles WHERE lower(email)=?)=?
      AND EXISTS(SELECT 1 FROM flight_hierarchy WHERE unit_id=?)
      AND (SELECT COUNT(*) FROM principals WHERE principal_id=?)=?`;
    conditionValues = [targetId, existing?.version ?? 0, p.verifiedEmail, matches.length, scopes[0], c.actor.principalId, principal ? 1 : 0];
    if (!existing) {
      enrollmentDuplicate={sql:`SELECT person_id FROM directory_profiles
        WHERE lower(trim(first_name))=lower(trim(?)) AND lower(trim(last_name))=lower(trim(?))
        AND date_of_birth=? AND lower(email)<>? LIMIT 1`,values:[p.profile.firstName,p.profile.lastName,p.profile.dateOfBirth,p.verifiedEmail]};
      condition+=` AND NOT EXISTS(${enrollmentDuplicate.sql})`;
      conditionValues.push(...enrollmentDuplicate.values);
      validateWebFields(p.profile);
      rosterFlights=[p.flightId];
      identityWrites.push(stmt(env.DB, 'INSERT INTO people(person_id,display_name) VALUES(?,?) ON CONFLICT(person_id) DO UPDATE SET display_name=excluded.display_name', targetId, `${p.profile.lastName}, ${p.profile.firstName}`));
      const columns = ['person_id','version','flight_id',...profileColumns,'updated_at'];
      writes.push(stmt(env.DB, `INSERT INTO directory_profiles(${columns.join(',')}) VALUES(${columns.map(()=>'?').join(',')})`, targetId,1,p.flightId,...DIRECTORY_FIELDS.map(k=>p.profile[k]),now));
      writes.push(stmt(env.DB, 'INSERT INTO memberships(person_id,unit_id,active) VALUES(?,?,1)', targetId,p.flightId));
      writes.push(stmt(env.DB, 'UPDATE organizational_units SET roster_version=roster_version+1 WHERE unit_id=?',p.flightId));
      writes.push(stmt(env.DB, 'INSERT INTO directory_membership_history(command_id,person_id,previous_flight_id,flight_id,active,accepted_at) VALUES(?,?,NULL,?,1,?)',c.commandId,targetId,p.flightId,now));
      writes.push(stmt(env.DB, `INSERT INTO term_roster_snapshots SELECT term_id,?,?,?,?,?,?,?,? FROM terms WHERE is_current=1`,targetId,p.profile.lastName,p.profile.firstName,p.profile.asYear,p.flightId,p.profile.flightPathStatus,p.profile.dateOfBirth,c.commandId));
    }
    if (!principal) identityWrites.push(stmt(env.DB, 'INSERT INTO principals(principal_id,person_id,active) VALUES(?,?,1)',c.actor.principalId,targetId));
    // A fixed self-only cadet capability, never derived from the claimed rank or role.
    if (!principal) writes.push(stmt(env.DB, `INSERT INTO access_grants(principal_id,capability,unit_id,subject_scope) VALUES(?,'excusal.submit',?,'self') ON CONFLICT DO NOTHING`,c.actor.principalId,scopes[0]));
  } else if (c.operation === 'directory.upsert' || c.operation === 'directory.selfUpdate') {
    const target = c.payload;
    targetId = target.personId;
    capability = c.operation === 'directory.selfUpdate' ? 'directory.selfUpdate' : 'directory.manage';
    const rows = await env.DB.batch<Record<string, unknown>>([
      stmt(env.DB, `${profileProjection} WHERE d.person_id=?`, target.personId),
      stmt(env.DB, 'SELECT unit_id AS flightId,active FROM memberships WHERE person_id=? ORDER BY unit_id', target.personId),
    ]);
    const existing = rows[0].results[0] as unknown as DirectoryRecord | undefined;
    if (c.operation === 'directory.selfUpdate' && !existing) throw new HttpError(409, 'ENROLLMENT_REQUIRED', 'A Directory manager must review this enrollment first.');
    const p = c.operation === 'directory.upsert' ? c.payload : { personId: target.personId, expectedVersion: target.expectedVersion, flightId: existing!.flightId, profile: { ...existing!, ...c.payload.changes } };
    if (c.operation === "directory.selfUpdate") {
      const {role,contactEmail} = c.payload.changes;
      if (role !== undefined && role !== existing!.role) {
        const flight = await stmt(env.DB,"SELECT label FROM organizational_units WHERE unit_id=?",existing!.flightId).first<string>("label");
        const allowed = flight ? selfServiceRoles(flight) : [];
        if (!allowed.includes(role) || !allowed.includes(existing!.role))
          throw new HttpError(403,"ROLE_REVIEW_REQUIRED","A Directory manager must change this assignment.");
      }
      if (contactEmail !== undefined) {
        const issue = profileFieldIssue("email",contactEmail);
        if (issue) throw new HttpError(400,"INVALID_PROFILE_FIELD",issue);
        writes.push(contactEmail ? stmt(env.DB,`INSERT INTO directory_contact_emails VALUES(?,?)
          ON CONFLICT(person_id) DO UPDATE SET email=excluded.email`,targetId,contactEmail)
          : stmt(env.DB,"DELETE FROM directory_contact_emails WHERE person_id=?",targetId));
      }
    }
    validateWebFields(p.profile, existing);
    if(!existing||existing.flightId!==p.flightId||(['lastName','firstName','asYear','flightPathStatus','dateOfBirth'] as const).some(key=>existing[key]!==p.profile[key]))rosterFlights=[existing?.flightId,p.flightId].filter((id):id is string=>!!id);
    const memberships = rows[1].results as {
      flightId: string;
      active: number;
    }[];
    if (memberships.filter(m => m.active).length > 1)
      throw new HttpError(409, 'AMBIGUOUS_SCOPE', 'Resolve multiple active Flight memberships before changing the Directory.');
    before = { profile: existing ?? null, memberships };
    scopes = [...new Set([existing?.flightId, ...memberships.filter(m => m.active).map(m => m.flightId), p.flightId].filter((v): v is string => !!v))].sort();
    // Guard both the profile version and membership topology captured before authorization.
    condition = `COALESCE((SELECT version FROM directory_profiles WHERE person_id=?),0)=? AND
   (SELECT json_group_array(json_array(unit_id,active)) FROM
    (SELECT unit_id,active FROM memberships WHERE person_id=? ORDER BY unit_id))=?
   AND (? IS NULL OR EXISTS(SELECT 1 FROM flight_hierarchy WHERE unit_id=?))`;
    conditionValues = [p.personId, p.expectedVersion, p.personId, JSON.stringify(memberships.map(m => [m.flightId, m.active])), p.flightId, p.flightId];
    writes.push(stmt(env.DB, `INSERT INTO people(person_id,display_name) VALUES(?,?) ON CONFLICT(person_id) DO UPDATE SET display_name=excluded.display_name`, p.personId, `${p.profile.lastName}, ${p.profile.firstName}`));
    const columns = ['person_id', 'version', 'flight_id', ...profileColumns, 'updated_at'];
    writes.push(stmt(env.DB, `INSERT INTO directory_profiles(${columns.join(',')}) VALUES(${columns.map(() => '?').join(',')})
   ON CONFLICT(person_id) DO UPDATE SET ${columns.slice(1).map(k => `${k}=excluded.${k}`).join(',')}`, p.personId, p.expectedVersion + 1, p.flightId, ...DIRECTORY_FIELDS.map(k => p.profile[k]), now));
    writes.push(stmt(env.DB, `INSERT INTO term_roster_snapshots
      SELECT term_id,?,?,?,?,?,?,?,? FROM terms WHERE is_current=1
      ON CONFLICT(term_id,person_id) DO UPDATE SET last_name=excluded.last_name,first_name=excluded.first_name,
        as_year=excluded.as_year,flight_id=excluded.flight_id,flight_path_status=excluded.flight_path_status,
        date_of_birth=excluded.date_of_birth,command_id=excluded.command_id`,
      p.personId,p.profile.lastName,p.profile.firstName,p.profile.asYear,p.flightId,p.profile.flightPathStatus,p.profile.dateOfBirth,c.commandId));
    // Preserve old membership rows and evidence. Deactivation and transfer never delete attendance or requests.
    writes.push(stmt(env.DB, 'UPDATE memberships SET active=0 WHERE person_id=?', p.personId));
    if (p.flightId !== null)
      writes.push(stmt(env.DB, `INSERT INTO memberships(person_id,unit_id,active) VALUES(?,?,?)
   ON CONFLICT(person_id,unit_id) DO UPDATE SET active=excluded.active`, p.personId, p.flightId, operationallyActive(p.profile) ? 1 : 0));
    writes.push(stmt(env.DB, `UPDATE organizational_units SET roster_version=roster_version+1 WHERE unit_id IN (SELECT value FROM json_each(?))`, JSON.stringify(scopes)));
    writes.push(stmt(env.DB, `INSERT INTO directory_membership_history(command_id,person_id,previous_flight_id,flight_id,active,accepted_at) VALUES(?,?,?,?,?,?)`, c.commandId, p.personId, existing?.flightId ?? memberships.find(m => m.active)?.flightId ?? null, p.flightId, operationallyActive(p.profile) ? 1 : 0, now));
  }
  else if (c.operation === 'leadership.upsert') {
    const p = c.payload;
    targetId = p.contactId;
    capability = 'leadership.manage';
    before = await stmt(env.DB, 'SELECT * FROM leadership_contacts WHERE contact_id=?', p.contactId).first();
    condition = `COALESCE((SELECT version FROM leadership_contacts WHERE contact_id=?),0)=? AND
   NOT EXISTS(SELECT 1 FROM leadership_contacts WHERE contact_id=? AND person_id IS NOT ?) AND
   (? IS NULL OR EXISTS(SELECT 1 FROM directory_profiles WHERE person_id=?))`;
    conditionValues = [p.contactId, p.expectedVersion, p.contactId, p.personId, p.personId, p.personId];
    const previousContact = before as {cell_phone: string; office_phone: string; email: string} | null;
    validateWebFields({officePhone:p.officePhone, cellPhone:p.profile?.cellPhone, email:p.profile?.email},
      {officePhone:previousContact?.office_phone, cellPhone:previousContact?.cell_phone, email:previousContact?.email});
    const profile = p.profile ?? { lastName: '', firstName: '', rank: '', role: '', email: '', cellPhone: '' };
    writes.push(stmt(env.DB, `INSERT INTO leadership_contacts VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
   ON CONFLICT(contact_id) DO UPDATE SET version=excluded.version,last_name=excluded.last_name,first_name=excluded.first_name,
   rank=excluded.rank,role=excluded.role,email=excluded.email,cell_phone=excluded.cell_phone,reports_to=excluded.reports_to,
   office_phone=excluded.office_phone,office_location=excluded.office_location,active=excluded.active,updated_at=excluded.updated_at`, p.contactId, p.expectedVersion + 1, p.personId, profile.lastName, profile.firstName, profile.rank, profile.role, profile.email, profile.cellPhone, p.reportsTo, p.officePhone, p.officeLocation, p.active ? 1 : 0, now));
  }
  else {
    const p = c.payload;
    targetId = p.eventId;
    capability = 'events.manage';
    const current = await env.DB.batch<Record<string, unknown>>([
      stmt(env.DB, 'SELECT e.label,e.active,d.* FROM events e LEFT JOIN event_details d ON d.event_id=e.event_id WHERE e.event_id=?', p.eventId),
      stmt(env.DB, 'SELECT unit_id AS flightId FROM event_units WHERE event_id=? ORDER BY unit_id', p.eventId),
    ]);
    before = { event: current[0].results[0] ?? null, flights: current[1].results };
    const oldStart=current[0].results[0]?.start_at;
    const captureCurrent=p.startAt!==null&&Date.parse(p.startAt)>Date.parse(now)&&(!current[0].results[0]||typeof oldStart==='string'&&Date.parse(oldStart)>Date.parse(now));
    condition = `COALESCE((SELECT version FROM event_details WHERE event_id=?),0)=? AND
   EXISTS(SELECT 1 FROM terms WHERE term_id=?) AND NOT EXISTS(SELECT 1 FROM json_each(?) f WHERE NOT EXISTS(SELECT 1 FROM flight_hierarchy WHERE unit_id=f.value))
   AND NOT EXISTS(SELECT 1 FROM event_details WHERE event_id=? AND term_id<>?)`;
    conditionValues = [p.eventId, p.expectedVersion, p.termId, JSON.stringify(p.flightIds), p.eventId, p.termId];
    condition += ` AND NOT EXISTS(SELECT 1 FROM json_each(?) selected WHERE NOT EXISTS(
      SELECT 1 FROM directory_profiles d LEFT JOIN event_roster_members prior ON prior.person_id=d.person_id AND prior.event_id=? AND prior.version=? AND ?=0
      WHERE d.person_id=selected.value AND COALESCE(prior.flight_id,d.flight_id) IN (SELECT value FROM json_each(?))
      AND (prior.person_id IS NOT NULL OR (d.flight_path_status NOT IN ('Inactive','Commissioned','Dropped')
        AND EXISTS(SELECT 1 FROM memberships m WHERE m.person_id=d.person_id AND m.unit_id=d.flight_id AND m.active=1)))))`;
    conditionValues.push(JSON.stringify(p.eligiblePersonIds),p.eventId,p.expectedVersion,captureCurrent?1:0,JSON.stringify(p.flightIds));
    writes.push(stmt(env.DB, 'INSERT INTO events VALUES(?,?,?) ON CONFLICT(event_id) DO UPDATE SET label=excluded.label,active=excluded.active', p.eventId, p.label, p.status === 'active' ? 1 : 0));
    writes.push(stmt(env.DB, `INSERT INTO event_details VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(event_id) DO UPDATE SET
   version=excluded.version,event_type=excluded.event_type,training_week=excluded.training_week,display_order=excluded.display_order,
   column_label=excluded.column_label,expected_group=excluded.expected_group,status=excluded.status,start_at=excluded.start_at,
   end_at=excluded.end_at,location=excluded.location,notes=excluded.notes,updated_at=excluded.updated_at`, p.eventId, p.expectedVersion + 1, p.termId, p.eventType, p.trainingWeek, p.displayOrder, p.columnLabel, p.expectedGroup, p.status, p.startAt, p.endAt, p.location, p.notes, now, c.actor.principalId, now));
    writes.push(stmt(env.DB, 'INSERT INTO event_roster_versions VALUES(?,?,?,?)', p.eventId,p.expectedVersion+1,c.commandId,now));
    writes.push(stmt(env.DB, `INSERT INTO event_roster_members
      SELECT ?,?,d.person_id,COALESCE(prior.flight_id,d.flight_id),COALESCE(prior.last_name,d.last_name),
        COALESCE(prior.first_name,d.first_name),COALESCE(prior.as_year,d.as_year),COALESCE(prior.flight_path_status,d.flight_path_status),
        CASE WHEN prior.person_id IS NOT NULL THEN prior.date_of_birth ELSE d.date_of_birth END
      FROM json_each(?) selected JOIN directory_profiles d ON d.person_id=selected.value
      LEFT JOIN event_roster_members prior ON prior.person_id=d.person_id AND prior.event_id=? AND prior.version=? AND ?=0`,
      p.eventId,p.expectedVersion+1,JSON.stringify(p.eligiblePersonIds),p.eventId,p.expectedVersion,captureCurrent?1:0));
    writes.push(stmt(env.DB, 'DELETE FROM event_units WHERE event_id=?', p.eventId));
    writes.push(stmt(env.DB, 'INSERT INTO event_units(event_id,unit_id) SELECT ?,value FROM json_each(?)', p.eventId, JSON.stringify(p.flightIds)));
    writes.push(stmt(env.DB,'UPDATE event_roster_policies SET selected_flight_ids_json=? WHERE event_id=?',JSON.stringify(p.flightIds),p.eventId));
    if(p.status!=='active')writes.push(stmt(env.DB,'DELETE FROM event_roster_refresh_work WHERE event_id=?',p.eventId));
    else writes.push(stmt(env.DB,`INSERT INTO event_roster_refresh_work SELECT event_id,?,? FROM event_roster_policies WHERE event_id=? AND enabled=1 AND EXISTS(SELECT 1 FROM event_details WHERE event_id=? AND julianday(start_at)>julianday(?))
      ON CONFLICT(event_id) DO UPDATE SET cause_command_id=excluded.cause_command_id,requested_at=excluded.requested_at`,c.commandId,now,p.eventId,p.eventId,now));
  }
  if(rosterFlights.length)writes.push(markManagedFutureRosters(env.DB,c.commandId,now,[...new Set(rosterFlights)]));
  const permissionChange = await preparePermissionMutation(env, c, now, targetId, hash);
  const auth = commandAuth(env, c, capability, scopes, targetId, directoryDelegation);
  if (permissionChange?.managerRequired) { auth.sql += ` AND ${permissionManagerSql}`; auth.values.push(c.actor.principalId); }
  if (permissionChange) { condition += ` AND (${permissionChange.assertion.sql})`; conditionValues.push(...permissionChange.assertion.values); }

  const allowed = await stmt(env.DB, `SELECT (${auth.sql}) AS allowed`, ...auth.values).first<{
    allowed: number;
  }>();
  if (allowed?.allowed !== 1)
    throw new HttpError(403, 'NOT_AUTHORIZED', 'The actor, source or operation is not currently authorized.');
  if(enrollmentDuplicate && await stmt(env.DB,enrollmentDuplicate.sql,...enrollmentDuplicate.values).first())
    throw new HttpError(409,'EXISTING_PROFILE','You may already have a SHAMROCK profile. Choose “Use my existing profile” and verify the email you used before.');
  const receipt: Receipt = { commandId: c.commandId, status: 'committed', operation: c.operation, result: { targetId, version: resultVersion }, pendingEffects: true };
  const effects = (c.operation === 'leadership.upsert' ? ['frontend.refresh'] : ['frontend.refresh', 'forms.refresh']).map(kind => ({ effectId: crypto.randomUUID(), kind }));
  try {
    await env.DB.batch<Record<string, unknown>>([
      stmt(env.DB, `INSERT INTO command_assertions(command_id,ok) VALUES(?,(${auth.sql}) AND (${condition}))`, c.commandId, ...auth.values, ...conditionValues),
      stmt(env.DB, `INSERT INTO command_registry VALUES(?,'admin')`, c.commandId),
      ...identityWrites,
      stmt(env.DB, `INSERT INTO admin_commands VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`, c.commandId, hash, c.actor.principalId, c.operation, targetId, permissionChange?.wingCapability ?? capability, JSON.stringify(scopes), c.source.kind, c.source.resourceKey, c.source.submissionId, c.source.revision, now, JSON.stringify(receipt)),
      ...writes,
      ...(permissionChange?.writes ?? []),
      stmt(env.DB, `INSERT INTO admin_audit_events(command_id,actor_id,actor_evidence,operation,target_id,accepted_at,before_json,after_json) VALUES(?,?,?,?,?,?,?,?)`, c.commandId, c.actor.principalId, c.actor.evidence, c.operation, targetId, now, JSON.stringify(before), JSON.stringify(c.payload)),
      stmt(env.DB, `INSERT INTO admin_effects(effect_id,command_id,kind,state,created_at) SELECT json_extract(value,'$.effectId'),?,json_extract(value,'$.kind'),'pending',? FROM json_each(?)`, c.commandId, now, JSON.stringify(effects)),
      stmt(env.DB, 'DELETE FROM command_assertions WHERE command_id=?', c.commandId),
    ]);
  }
  catch {
    const raced = await priorReceipt(env, c, hash);
    if (raced)
      return raced;
    throw new HttpError(409, 'ADMIN_CONFLICT', 'The record, authority or source changed. Reload and review before retrying.');
  }
  return receipt;
}
interface ReadInput {
  environment: string;
  generation: number;
  principalId: string;
}
function readInput(input: unknown, env: AdminEnv, extra: string[] = []): ReadInput & Record<string, string | number> {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new HttpError(400, 'INVALID_ADMIN_REQUEST', 'Expected a bounded administrative request.');
  const row = input as Record<string, unknown>;
  const keys = ['environment', 'generation', 'principalId', ...extra];
  if (Object.keys(row).length !== keys.length || keys.some(k => !Object.hasOwn(row, k)) || row.environment !== env.ENVIRONMENT || row.generation !== Number(env.GENERATION))
    throw new HttpError(400, 'INVALID_ADMIN_REQUEST', 'Invalid request fields or environment.');
  for (const key of ['principalId', ...extra])
    adminIdentifier(row[key], key);
  return row as ReadInput & Record<string, string | number>;
}
const readerGuard = (env: AdminEnv, principalId: string, write = false) => {
  const p = permission(principalId, 'frontend.read', []);
  return { sql: `${control(write)} AND ${p.sql}`, values: [env.ENVIRONMENT, Number(env.GENERATION), ...p.values] };
};
/** Private pending Directory submissions are visible only to a current Wing Directory manager. */
export async function authorizeDirectoryReview(env: AdminEnv, input: unknown): Promise<{ authorized: true }> {
  const req = readInput(input, env), grant = permission(req.principalId, 'directory.manage', []);
  const row = await stmt(env.DB, `SELECT (${control(false)} AND ${grant.sql}) AS allowed`, env.ENVIRONMENT, Number(env.GENERATION), ...grant.values).first<{ allowed: number }>();
  if (row?.allowed !== 1) throw new HttpError(403, 'NOT_AUTHORIZED', 'Directory review requires current Wing Directory authority.');
  return { authorized: true };
}
/** Internal policy slice only; never use this partial context as a frontend publication. */
export interface FrontendReadScope { eventIds:string[]; personIds?:string[]; requestId?:string; includeAttendanceFacts?:boolean; expectedRevision:FrontendSnapshot['revision']; }
export async function frontendSnapshot(env: AdminEnv, input: unknown, scope?:FrontendReadScope): Promise<FrontendSnapshot> {
  const req = readInput(input, env);
  const guard = readerGuard(env, req.principalId);
  if(scope && (scope.eventIds.length>200 || new Set(scope.eventIds).size!==scope.eventIds.length || scope.personIds && (scope.personIds.length>50 || new Set(scope.personIds).size!==scope.personIds.length))) throw new HttpError(409,'CONTEXT_TOO_LARGE','Use a bounded reporting scope.');
  scope?.eventIds.forEach(id=>adminIdentifier(id));scope?.personIds?.forEach(id=>adminIdentifier(id));if(scope?.requestId)adminIdentifier(scope.requestId);
  const eventFilter=(event:string,person?:string)=>scope?`${event} IN(SELECT value FROM json_each(?))${person&&scope.personIds?` AND ${person} IN(SELECT value FROM json_each(?))`:''}`:'1';
  const eventParams=(person=false):Value[]=>scope?[JSON.stringify(scope.eventIds),...(person&&scope.personIds?[JSON.stringify(scope.personIds)]:[])]:[];
  const personFilter=(person:string)=>scope?.personIds?`${person} IN(SELECT value FROM json_each(?))`:'1';
  const personParams:Value[]=scope?.personIds?[JSON.stringify(scope.personIds)]:[];
  const facts=scope?.includeAttendanceFacts===false?'0':'1';
  const bounds = [0, 0, 500, 200, 50, 20, 20, 200, 10000, 10000, 5000, 0, 10000, 25000, 10000, 25000];
  const results = await env.DB.batch<Record<string, unknown>>([
    stmt(env.DB, `SELECT (${guard.sql}) AS allowed,(SELECT COUNT(*) FROM event_roster_refresh_work) AS rosterPending`, ...guard.values),
    stmt(env.DB, `SELECT (SELECT COALESCE(MAX(audit_id),0) FROM audit_events) AS operations,(SELECT COALESCE(MAX(audit_id),0) FROM admin_audit_events) AS administration`),
    stmt(env.DB, `${profileProjection} WHERE ${personFilter("d.person_id")} ORDER BY d.person_id LIMIT 501`,...personParams),
    stmt(env.DB, `SELECT contact_id AS contactId,version,person_id AS personId,last_name AS lastName,first_name AS firstName,rank,role,email,cell_phone AS cellPhone,reports_to AS reportsTo,office_phone AS officePhone,office_location AS officeLocation,active FROM leadership_contacts c WHERE NOT EXISTS(SELECT 1 FROM legacy_operational_adoption_rows r JOIN legacy_operational_adoptions a ON a.adoption_id=r.adoption_id WHERE r.kind='leadership' AND r.target_id=c.contact_id AND a.state<>'complete') ORDER BY contact_id LIMIT 201`),
    stmt(env.DB, `SELECT u.unit_id AS flightId,u.label,h.squadron_id AS squadronId,u.roster_version AS rosterVersion FROM organizational_units u LEFT JOIN flight_hierarchy h ON h.unit_id=u.unit_id ORDER BY u.unit_id LIMIT 51`),
    stmt(env.DB, 'SELECT squadron_id AS squadronId,label FROM squadrons ORDER BY squadron_id LIMIT 21'),
    stmt(env.DB, `SELECT term_id AS termId,label,sort_order AS sortOrder,is_current AS isCurrent FROM terms ${scope?`WHERE is_current=1 OR term_id IN(SELECT term_id FROM event_details WHERE ${eventFilter('event_id')})`:''} ORDER BY sort_order LIMIT 21`,...eventParams()),
    stmt(env.DB, `SELECT e.event_id AS eventId,d.version,d.term_id AS termId,d.event_type AS eventType,d.training_week AS trainingWeek,d.display_order AS displayOrder,e.label,d.column_label AS columnLabel,d.expected_group AS expectedGroup,d.status,d.start_at AS startAt,d.end_at AS endAt,d.location,d.notes,
      CASE WHEN EXISTS(SELECT 1 FROM event_roster_versions v WHERE v.event_id=e.event_id AND v.version=d.version) THEN
        (SELECT json_group_array(person_id) FROM (SELECT person_id FROM event_roster_members m WHERE m.event_id=e.event_id AND m.version=d.version AND ${personFilter("person_id")} ORDER BY person_id))
      ELSE NULL END AS eligibleJson FROM events e JOIN event_details d ON d.event_id=e.event_id WHERE ${eventFilter("e.event_id")} ORDER BY d.display_order,e.event_id LIMIT 201`,...personParams,...eventParams()),
    stmt(env.DB, `SELECT event_id AS eventId,unit_id AS flightId FROM event_units WHERE ${eventFilter('event_id')} ORDER BY event_id,unit_id LIMIT 10001`,...eventParams()),
    stmt(env.DB, `SELECT 'observation:'||o.observation_id AS factId,o.person_id AS personId,o.event_id AS eventId,a.audit_id AS 'order',o.code FROM attendance_observations o JOIN attendance_reports r ON r.report_id=o.report_id JOIN audit_events a ON a.command_id=r.command_id WHERE ${facts} AND ${eventFilter("o.event_id","o.person_id")} ORDER BY o.observation_id LIMIT 10001`,...eventParams(true)),
    stmt(env.DB, `SELECT r.request_id AS requestId,r.person_id AS personId,r.event_id AS eventId,r.unit_id AS flightId,${excusalScopeSelect},COALESCE(a.audit_id,0) AS 'order',(r.origin='legacy' AND r.last_command_id IS NULL) AS legacyStateOnly,r.status,r.requested_outcome AS requestedOutcome,r.version,r.reason,r.submitted_at AS submittedAt,r.submitted_by AS submittedBy,
      r.updated_at AS updatedAt,r.decided_at AS decidedAt,r.decided_by AS decidedBy,r.decision_reason AS decisionReason FROM excusal_records r ${excusalScopeJoin} LEFT JOIN audit_events a ON a.command_id=r.last_command_id WHERE (r.origin='native' OR EXISTS(SELECT 1 FROM legacy_operational_adoptions l WHERE l.adoption_id=r.legacy_adoption_id AND l.state='complete')) AND ${scope?.includeAttendanceFacts===false&&!scope.requestId?'0':'1'} AND ${eventFilter('r.event_id','r.person_id')}${scope?.requestId?' AND r.request_id=?':''} ORDER BY r.request_id LIMIT 5001`,...eventParams(true),...(scope?.requestId?[scope.requestId]:[])),
    stmt(env.DB, `SELECT (SELECT COUNT(*) FROM people p WHERE NOT EXISTS(SELECT 1 FROM directory_profiles d WHERE d.person_id=p.person_id)) AS peopleMissingProfiles,
   (SELECT COUNT(*) FROM events e WHERE NOT EXISTS(SELECT 1 FROM event_details d WHERE d.event_id=e.event_id)) AS eventsMissingDetails`),
    stmt(env.DB, `SELECT 'correction:'||c.correction_id AS factId,c.person_id AS personId,c.event_id AS eventId,a.audit_id AS 'order',c.code
      FROM attendance_corrections c JOIN audit_events a ON a.command_id=c.command_id WHERE ${facts} AND ${eventFilter("c.event_id","c.person_id")} ORDER BY a.audit_id LIMIT 10001`,...eventParams(true)),
    stmt(env.DB, scope?"SELECT NULL AS personId WHERE 0":attendanceVersionsSql),
    stmt(env.DB, `SELECT term_id AS termId,person_id AS personId,last_name AS lastName,first_name AS firstName,as_year AS asYear,
      flight_id AS flightId,flight_path_status AS flightPathStatus,date_of_birth AS dateOfBirth
      FROM term_roster_snapshots WHERE ${personFilter("person_id")}${scope?` AND term_id IN(SELECT term_id FROM event_details WHERE ${eventFilter("event_id")})`:""} ORDER BY term_id,person_id LIMIT 10001`,...personParams,...eventParams()),
    stmt(env.DB, `SELECT b.baseline_id AS baselineId,b.person_id AS personId,b.event_id AS eventId,b.code,${baselineRevisionSql} AS baselineRevision
      FROM legacy_attendance_baselines b JOIN legacy_import_runs i ON i.import_run_id=b.import_run_id AND i.state='complete'
      WHERE ${facts} AND ${eventFilter("b.event_id","b.person_id")} ORDER BY b.person_id,b.event_id LIMIT 25001`,...eventParams(true)),
  ]);
  if (results[0].results[0]?.allowed !== 1)
    throw new HttpError(403, 'NOT_AUTHORIZED', 'A current Wing frontend read grant is required.');
  if(results[0].results[0]?.rosterPending)throw new HttpError(409,'EVENT_ROSTERS_PENDING','Future event eligibility is refreshing before publication.');
  if(scope && (results[1].results[0].operations!==scope.expectedRevision.operations || results[1].results[0].administration!==scope.expectedRevision.administration)) throw new HttpError(409,'SNAPSHOT_CHANGED','The reporting scope changed before its coherent read.');
  if (results.some((r, i) => bounds[i] > 0 && r.results.length > bounds[i]))
    throw new HttpError(409, 'SNAPSHOT_TOO_LARGE', 'This snapshot exceeds its reviewed bounds. Use a reviewed term-scoped export.');
  const people = (results[2].results as unknown as DirectoryRecord[]).map(p => ({ ...p, active: operationallyActive(p) }));
  const flights = results[4].results as unknown as FrontendSnapshot['flights'];
  const squadrons = results[5].results as unknown as FrontendSnapshot['squadrons'];
  const contacts = results[3].results as unknown as (Omit<LeadershipRecord, 'active' | 'contactVersion' | 'profileVersion' | 'publicationVersion'> & {
    version: number; active: number;
  })[];
  const leadership: LeadershipRecord[] = contacts.filter(c => c.personId === null).map(c => {
    const {version, ...record} = c;
    return {...record, contactVersion:version, profileVersion:null, publicationVersion:version, active:!!c.active};
  });
  const contactsByPerson = new Map(contacts.filter(c => c.personId !== null).map(c => [c.personId, c]));
  const flightsById = new Map(flights.map(f => [f.flightId, f]));
  const squadsById = new Map(squadrons.map(s => [s.squadronId, s]));
  for (const p of people) {
    if (!p.active)
      continue;
    const f = p.flightId ? flightsById.get(p.flightId) : undefined;
    const role = directoryLeadershipRole(p.role, f?.label ?? '', f?.squadronId ? squadsById.get(f.squadronId)?.label ?? '' : '');
    if (!role)
      continue;
    const contact = contactsByPerson.get(p.personId);
    const contactVersion = contact?.version ?? 0;
    const publicationVersion = p.version + contactVersion;
    if (!Number.isSafeInteger(publicationVersion)) throw new HttpError(409, 'SNAPSHOT_VERSION_INVALID', 'The linked Leadership revision needs review.');
    leadership.push({ contactId: contact?.contactId ?? `cadet:${await digest(p.personId)}`, contactVersion, profileVersion:p.version, publicationVersion, personId: p.personId, lastName: p.lastName, firstName: p.firstName, rank: p.rank, role, email: p.email, cellPhone: p.phone, reportsTo: contact?.reportsTo ?? '', officePhone: contact?.officePhone ?? '', officeLocation: contact?.officeLocation ?? '', active: contact ? !!contact.active : true });
  }
  const rosters = new Map<string, NonNullable<FrontendSnapshot['terms'][number]['roster']>>();
  for (const row of results[14].results) {
    const {termId, ...person} = row;
    const roster = rosters.get(String(termId)) ?? [];
    roster.push(person as NonNullable<FrontendSnapshot['terms'][number]['roster']>[number]);
    rosters.set(String(termId), roster);
  }
  const events = results[7].results.map(row => {
    const {eligibleJson, ...event} = row;
    return {...event, eligiblePersonIds: typeof eligibleJson === 'string' ? JSON.parse(eligibleJson) as string[] : null};
  }) as FrontendSnapshot['events'];
  const counts = results[11].results[0];
  const diagnostics = [{ code: 'PEOPLE_MISSING_PROFILES', count: Number(counts.peopleMissingProfiles) }, { code: 'EVENTS_MISSING_DETAILS', count: Number(counts.eventsMissingDetails) },
    { code: 'FLIGHTS_MISSING_SQUADRON', count: flights.filter(f => f.squadronId === null).length },
    { code: 'EVENTS_MISSING_ROSTER', count: events.filter(event => event.eligiblePersonIds === null).length }].filter(d => d.count > 0);
  return { contractVersion: 1, environment: req.environment as Environment, generation: req.generation, revision: results[1].results[0] as unknown as FrontendSnapshot['revision'], people, leadership, flights, squadrons,
    terms: results[6].results.map(t => ({ ...t, isCurrent: !!t.isCurrent, ...(rosters.has(String(t.termId)) ? {roster:rosters.get(String(t.termId))} : {}) })) as unknown as FrontendSnapshot['terms'], events, corrections: results[12].results as unknown as FrontendSnapshot['corrections'], attendanceVersions: scope?frontendAttendanceVersions([...results[9].results,...results[10].results,...results[12].results,...results[15].results]):results[13].results as unknown as FrontendSnapshot['attendanceVersions'], eventFlights: results[8].results as unknown as FrontendSnapshot['eventFlights'], observations: results[9].results as unknown as FrontendSnapshot['observations'], requests: results[10].results.map(r=>({...r,legacyStateOnly:r.legacyStateOnly===1})) as unknown as FrontendSnapshot['requests'], legacyBaselines:results[15].results as unknown as FrontendSnapshot['legacyBaselines'], diagnostics };
}
export async function getAdminReceipt(env: AdminEnv, url: URL): Promise<unknown> {
  const id = adminIdentifier(url.pathname.slice('/v1/admin/commands/'.length));
  const principal = adminIdentifier(url.searchParams.get('principalId'));
  if ([...url.searchParams.keys()].some(k => k !== 'principalId') || url.searchParams.getAll('principalId').length !== 1)
    throw new HttpError(400, 'INVALID_RECEIPT_QUERY', 'Specify a command and principal.');
  // Authorize in SQL against the stored command scopes and current grants, not a cached role.
  const row = await stmt(env.DB, `SELECT c.receipt_json AS receipt FROM admin_commands c JOIN principals p ON p.principal_id=c.actor_id
  WHERE c.command_id=? AND c.actor_id=? AND p.active=1 AND ${control()}
  AND (NOT EXISTS(SELECT 1 FROM permission_command_requirements pr WHERE pr.command_id=c.command_id) OR EXISTS(SELECT 1 FROM permission_managers pm WHERE pm.principal_id=c.actor_id AND pm.active=1)) AND
  EXISTS(SELECT 1 FROM adapter_sources s WHERE s.source_kind=c.source_kind AND s.resource_key=c.source_resource AND s.active=1) AND (
   (c.capability IN ('directory.drop','directory.correctEmail') AND (${explicitWingAdministratorSql('p.principal_id')})) OR
   (c.operation IN ('directory.selfUpdate','directory.enroll') AND p.person_id=c.target_id) OR
   EXISTS(SELECT 1 FROM ${effectiveAdminGrants} g WHERE g.principal_id=c.actor_id AND g.capability=c.capability AND g.scope_kind='wing' AND g.scope_key='*') OR
   (json_array_length(c.scopes_json)>0 AND NOT EXISTS(SELECT 1 FROM json_each(c.scopes_json) s WHERE NOT EXISTS(
    SELECT 1 FROM ${effectiveAdminGrants} g WHERE g.principal_id=c.actor_id AND g.capability=c.capability AND g.scope_kind='flight' AND g.scope_key=s.value))))`, id, principal, env.ENVIRONMENT, Number(env.GENERATION)).first<{
    receipt: string;
  }>();
  if (!row) {
    const correction = await correctionReceipt(env, id, principal);
    if (correction) return correction;
    throw new HttpError(404, 'NOT_FOUND', 'The requested receipt is unavailable.');
  }
  return JSON.parse(row.receipt);
}
export async function adminEffect(env: AdminEnv, action: 'claim' | 'project' | 'ack', input: unknown): Promise<unknown> {
  const obj = input && typeof input === 'object' ? input as Record<string,unknown> : {};
  const named = action === 'claim' && Object.hasOwn(obj,'expectedEffectId');
  const {expectedRevision,...claimInput} = obj;
  const req = readInput(named ? claimInput : input, env, action === 'claim'
    ? ['workerId','kind',...(named ? ['expectedEffectId'] : [])] : ['workerId','effectId','claimToken']);
  const pin = named ? parsePublicationPin(expectedRevision) : action !== 'claim' ? await retainedPublicationPin(String(req.claimToken),req.principalId) : undefined;
  if (pin && env.ENVIRONMENT !== 'staging') throw new HttpError(403,'NOT_AUTHORIZED','Reviewed refreshes require the isolated staging environment.');
  const guard = pin ? reviewedPublicationGuard(String(named ? req.expectedEffectId : req.effectId),req.principalId,Number(env.GENERATION),pin) : readerGuard(env,req.principalId,true);
  const now = new Date().toISOString();
  if (action === 'claim') {
    if (!['frontend.refresh', 'forms.refresh'].includes(String(req.kind)))
      throw new HttpError(400, 'INVALID_ADMIN_REQUEST', 'Unsupported refresh effect kind.');
    const token = pin ? await reviewedPublicationToken(req.principalId,pin) : crypto.randomUUID();
    const effect = await stmt(env.DB, `UPDATE admin_effects SET state='leased',worker_id=?,claim_token=?,lease_expires_at=?,
      claim_operations_revision=CASE WHEN kind='frontend.refresh' THEN (SELECT COALESCE(MAX(audit_id),0) FROM audit_events) ELSE NULL END,
      claim_administration_revision=CASE WHEN kind='frontend.refresh' THEN (SELECT COALESCE(MAX(audit_id),0) FROM admin_audit_events) ELSE NULL END
   WHERE effect_id=(SELECT j.effect_id FROM admin_effects j WHERE j.state='pending' AND j.kind=?${named?' AND j.effect_id=?':''} AND ${guard.sql}
    AND NOT EXISTS(SELECT 1 FROM admin_effects l WHERE l.kind=j.kind AND l.state='leased') ORDER BY j.created_at,j.effect_id LIMIT 1)
   RETURNING effect_id AS effectId,kind,claim_token AS claimToken,lease_expires_at AS leaseExpiresAt`, req.workerId, token, new Date(Date.now() + 600000).toISOString(), req.kind, ...(named?[req.expectedEffectId]:[]), ...guard.values).first();
    if (!effect && named) {
      // Recover a lost claim response, or signal that this particular publication
      // already finished so the next scheduler tick may advance to the next kind.
      const receipt = await stmt(env.DB,`SELECT effect_id AS effectId,kind,claim_token AS claimToken,lease_expires_at AS leaseExpiresAt,state
        FROM admin_effects WHERE effect_id=? AND kind=? AND worker_id=?
        AND ((state='leased' AND lease_expires_at>?) OR (state='done' AND completed_by_effect_id=effect_id))
        AND substr(claim_token,1,length(?))=? AND ${guard.sql}`,req.expectedEffectId,req.kind,req.workerId,now,
        token.slice(0,-36),token.slice(0,-36),...guard.values).first();
      if (!receipt) throw new HttpError(409,'REVIEWED_PUBLICATION_CONFLICT','The named refresh or its reviewed conditions changed.');
      const {state,...retainedEffect} = receipt;
      return {effect:state === 'done' ? null : retainedEffect};
    }
    return { effect };
  }
  const lease = `effect_id=? AND worker_id=? AND claim_token=? AND ${pin?reviewedPublicationState:"state='leased'"} AND lease_expires_at>? AND ${guard.sql}`;
  const values = [req.effectId, req.workerId, req.claimToken, now, ...guard.values];
  if (action === 'ack') {
    const assertionId = crypto.randomUUID();
    try {
      await env.DB.batch([
        stmt(env.DB, `INSERT INTO command_assertions VALUES(?,EXISTS(SELECT 1 FROM admin_effects WHERE ${lease}
          AND (kind<>'frontend.refresh' OR (claim_operations_revision IS NOT NULL AND claim_administration_revision IS NOT NULL))))`,
          assertionId, ...values),
        // Only the immutable claim-time floor is covered. A cached publication may
        // predate a later project read, so never replace this with the current MAX.
        ...(pin ? [] : [stmt(env.DB, `UPDATE admin_effects AS pending SET state='done',completed_at=?,completed_by_effect_id=?
          WHERE pending.state='pending' AND pending.kind='frontend.refresh' AND EXISTS(
            SELECT 1 FROM admin_effects claimed WHERE ${lease} AND claimed.kind='frontend.refresh' AND (
              EXISTS(SELECT 1 FROM command_registry r JOIN audit_events a ON a.command_id=r.command_id
                WHERE r.command_id=pending.command_id AND r.ledger='operation' AND a.audit_id<=claimed.claim_operations_revision)
              OR EXISTS(SELECT 1 FROM command_registry r JOIN admin_audit_events a ON a.command_id=r.command_id
                WHERE r.command_id=pending.command_id AND r.ledger='admin' AND a.audit_id<=claimed.claim_administration_revision)))`,
          now, req.effectId, ...values)]),
        stmt(env.DB, `UPDATE admin_effects SET state='done',completed_at=?,completed_by_effect_id=? WHERE state='leased' AND ${lease}`, now, req.effectId, ...values),
        stmt(env.DB, 'DELETE FROM command_assertions WHERE command_id=?', assertionId),
      ]);
    } catch {
      throw new HttpError(409, 'LEASE_CONFLICT', 'The effect lease is no longer current.');
    }
    return { acknowledged: true };
  }
  const leased = await stmt(env.DB, `SELECT effect_id AS effectId,kind,claim_operations_revision AS operationsFloor,
    claim_administration_revision AS administrationFloor FROM admin_effects WHERE ${lease}`, ...values)
    .first<{effectId:string;kind:string;operationsFloor:number|null;administrationFloor:number|null}>();
  if (!leased)
    throw new HttpError(409, 'LEASE_CONFLICT', 'The effect lease is no longer current.');
  const snapshot = await frontendSnapshot(env, { environment: req.environment, generation: req.generation, principalId: req.principalId });
  if (leased.kind === 'frontend.refresh' && (leased.operationsFloor === null || leased.administrationFloor === null
    || snapshot.revision.operations < leased.operationsFloor || snapshot.revision.administration < leased.administrationFloor)) {
    throw new HttpError(409, 'SNAPSHOT_BEHIND_CLAIM', 'The frontend snapshot does not yet cover its claimed refreshes.');
  }
  // The API shape stays stable; watermarks are server-owned, never caller inputs.
  const effect = {effectId:leased.effectId,kind:leased.kind};
  // A pause/revocation or lease expiry during the snapshot must not authorize publication.
  if (!await stmt(env.DB, `SELECT effect_id FROM admin_effects WHERE ${lease}`, req.effectId, req.workerId, req.claimToken, new Date().toISOString(), ...guard.values).first())
    throw new HttpError(409, 'LEASE_CONFLICT', 'The effect lease is no longer current.');
  return { effect, snapshot };
}
