import { renamedFlightRole, type CatalogCommand } from '../../../packages/domain/src/organizational-catalog.js';
/** Trusted, revisioned access policy. Google publication is a separate durable, fail-closed operation. */
import { adminIdentifier, DIRECTORY_FIELDS, directoryLeadershipRole, operationallyActive, type AdminCommand, type DirectoryRecord } from '../../../packages/domain/src/admin.js';
import { buildRolePermissionPolicy, permissionCanonical, type PermissionAccount, type PermissionContact, type PermissionFlight, type RolePermissionPolicy } from '../../../packages/domain/src/permissions.js';
import { schoolForEmail } from '../../../packages/domain/src/school-account.js';
import { explicitWingAdministratorSql } from './permission-grants.js';
import { HttpError } from './http-error.js';
interface Env {
    DB: D1Database;
    ENVIRONMENT: string;
    GENERATION: string;
}
type Value = string | number | null;
const stmt = (db: D1Database, sql: string, ...values: Value[]) => db.prepare(sql).bind(...values);
const sha = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))), b => b.toString(16).padStart(2, '0')).join('');
const columns = ['last_name', 'first_name', 'as_year', 'rank', 'role', 'university', 'email', 'phone', 'dorm', 'cip_broad_area', 'cip_code', 'afsc', 'home_town', 'home_state', 'class_year', 'date_of_birth', 'flight_path_status', 'photo_link'];
export const permissionManagerSql = `EXISTS(SELECT 1 FROM permission_managers m JOIN principals p ON p.principal_id=m.principal_id WHERE m.principal_id=? AND m.active=1 AND p.active=1)`;
// Compact optimistic fence over every source affecting permissions, including non-command identity/catalog changes.
const sourceRevisionSql = `SELECT json_array(
 (SELECT json_group_array(json_array(person_id,version,flight_id,email,role,flight_path_status)) FROM (SELECT * FROM directory_profiles ORDER BY person_id)),
 (SELECT json_group_array(json_array(person_id,unit_id,active)) FROM (SELECT * FROM memberships ORDER BY person_id,unit_id)),
 (SELECT json_group_array(json_array(contact_id,version,person_id,role,email,active)) FROM (SELECT * FROM leadership_contacts ORDER BY contact_id)),
 (SELECT json_group_array(json_array(principal_id,person_id,active,email)) FROM (SELECT p.principal_id,p.person_id,p.active,a.email FROM principals p LEFT JOIN principal_accounts a ON a.principal_id=p.principal_id ORDER BY p.principal_id)),
 (SELECT json_group_array(json_array(unit_id,label,squadron_id)) FROM (SELECT u.unit_id,u.label,h.squadron_id FROM organizational_units u LEFT JOIN flight_hierarchy h ON h.unit_id=u.unit_id ORDER BY u.unit_id)),
 (SELECT json_group_array(json_array(squadron_id,label)) FROM (SELECT * FROM squadrons ORDER BY squadron_id)),
 (SELECT json_group_array(json_array(principal_id,active)) FROM (SELECT * FROM permission_managers ORDER BY principal_id))) AS revision`;
/** Shared immutable source capture for narrower panel mutation guards; includes trusted identities and assignments. */
export const permissionSourceRevisionSql = sourceRevisionSql;
interface Facts {
    version: number;
    enabled: boolean;
    hash: string;
    config: {
        operationalSquadronIds: string[];
    };
    sourceRevision: string;
    managerPrincipalIds: string[];
    people: DirectoryRecord[];
    contacts: PermissionContact[];
    accounts: PermissionAccount[];
    flights: PermissionFlight[];
    squadrons: {
        squadronId: string;
        label: string;
    }[];
}
async function facts(env: Env): Promise<Facts> {
    const r = await env.DB.batch<Record<string, unknown>>([
        stmt(env.DB, 'SELECT version,enabled,policy_hash AS hash,config_json AS config FROM permission_policy_control WHERE singleton=1'),
        stmt(env.DB, sourceRevisionSql),
        stmt(env.DB, `SELECT d.person_id AS personId,d.version,d.flight_id AS flightId,${columns.map((c, i) => `d.${c} AS ${DIRECTORY_FIELDS[i]}`).join(',')},
      EXISTS(SELECT 1 FROM memberships m WHERE m.person_id=d.person_id AND m.unit_id=d.flight_id AND m.active=1) AS active FROM directory_profiles d ORDER BY d.person_id LIMIT 501`),
        stmt(env.DB, 'SELECT contact_id AS contactId,version,person_id AS personId,role,email,active FROM leadership_contacts ORDER BY contact_id LIMIT 201'),
        stmt(env.DB, 'SELECT a.principal_id AS principalId,a.email,p.person_id AS personId,p.active FROM principal_accounts a JOIN principals p ON p.principal_id=a.principal_id ORDER BY a.principal_id LIMIT 1001'),
        stmt(env.DB, 'SELECT u.unit_id AS flightId,u.label,h.squadron_id AS squadronId FROM organizational_units u JOIN flight_hierarchy h ON h.unit_id=u.unit_id ORDER BY u.unit_id LIMIT 51'),
        stmt(env.DB, 'SELECT squadron_id AS squadronId,label FROM squadrons ORDER BY squadron_id LIMIT 21'),
        stmt(env.DB, 'SELECT m.principal_id AS principalId FROM permission_managers m JOIN principals p ON p.principal_id=m.principal_id WHERE m.active=1 AND p.active=1 ORDER BY m.principal_id LIMIT 501'),
    ]);
    const c = r[0].results[0];
    return { version: Number(c.version), enabled: !!c.enabled, hash: String(c.hash), config: JSON.parse(String(c.config)), sourceRevision: String(r[1].results[0].revision),
        managerPrincipalIds: r[7].results.map(p => String(p.principalId)), people: r[2].results.map(p => ({ ...p, active: !!p.active })) as unknown as DirectoryRecord[], contacts: r[3].results.map(p => ({ ...p, active: !!p.active })) as unknown as PermissionContact[],
        accounts: r[4].results.map(p => ({ ...p, active: !!p.active })) as unknown as PermissionAccount[], flights: r[5].results as unknown as PermissionFlight[], squadrons: r[6].results as unknown as Facts['squadrons'] };
}
const publisherSql = `EXISTS(SELECT 1 FROM permission_publishers m JOIN principals p ON p.principal_id=m.principal_id WHERE m.principal_id=? AND m.active=1 AND p.active=1)`;
const fenceSql = `EXISTS(SELECT 1 FROM permission_change_fences f JOIN permission_publishers pp ON pp.principal_id=f.publisher_id JOIN principals p ON p.principal_id=pp.principal_id
  WHERE f.command_id=? AND f.payload_hash=? AND f.policy_version=? AND f.expires_at>? AND f.consumed_at IS NULL AND pp.active=1 AND p.active=1)`;
const conflict = () => new HttpError(409, 'PERMISSION_CONFLICT', 'The trusted access policy changed. Reload and review before retrying.');
function guard(env: Env, principalId: string, write: boolean, publisher = false) {
    return { sql: `EXISTS(SELECT 1 FROM system_control WHERE singleton=1 AND environment=? AND generation=?${write ? ' AND accepting_commands=1' : ''}) AND ${publisher ? publisherSql : permissionManagerSql}`,
        values: [env.ENVIRONMENT, Number(env.GENERATION), principalId] as Value[] };
}
function sourceGuard(f: Facts) { return { sql: `(SELECT version FROM permission_policy_control WHERE singleton=1)=? AND (${sourceRevisionSql.replace(' AS revision', '')})=?`, values: [f.version, f.sourceRevision] as Value[] }; }
async function policyWrites(env: Env, f: Facts, commandId: string, actorId: string, now: string): Promise<D1PreparedStatement[]> {
    const policy = buildRolePermissionPolicy({ ...f, operationalSquadronIds: f.config.operationalSquadronIds }), json = JSON.stringify(policy), hash = await sha(json), version = f.version + 1;
    return [
        stmt(env.DB, 'DELETE FROM role_permission_members'),
        stmt(env.DB, `INSERT INTO role_permission_members SELECT json_extract(value,'$.principalId'),json_extract(value,'$.sourceKind'),json_extract(value,'$.sourceId'),json_extract(value,'$.sourceVersion'),json_extract(value,'$.linkedContactId'),json_extract(value,'$.linkedContactVersion'),?,json_extract(value,'$.sourceRole'),json_extract(value,'$.sourceFlightId'),json_extract(value,'$.sourceStatus'),json_extract(value,'$.linkedContactActive') FROM json_each(?)`, version, JSON.stringify(policy.members)),
        stmt(env.DB, `INSERT INTO role_access_grants SELECT json_extract(value,'$.principalId'),json_extract(value,'$.capability'),json_extract(value,'$.flightId'),json_extract(value,'$.subjectScope') FROM json_each(?)`, JSON.stringify(policy.accessGrants)),
        stmt(env.DB, `INSERT INTO role_admin_grants SELECT json_extract(value,'$.principalId'),json_extract(value,'$.capability'),json_extract(value,'$.scopeKind'),json_extract(value,'$.scopeKey') FROM json_each(?)`, JSON.stringify(policy.adminGrants)),
        stmt(env.DB, 'UPDATE permission_policy_control SET enabled=1,version=?,policy_json=?,policy_hash=?,last_command_id=?,config_json=? WHERE singleton=1', version, json, hash, commandId, JSON.stringify(f.config)),
        stmt(env.DB, 'INSERT INTO permission_policy_audit VALUES(?,?,?,?,?,?,?)', version, commandId, actorId, now, f.hash, hash, json),
        stmt(env.DB, "INSERT INTO permission_refresh_jobs(job_id,command_id,version,state) VALUES(?,?,?,'pending')", `permissions.${version}`, commandId, version),
    ];
}
/** Preserve the existing policy and grants. Only the source version and non-command title of an already-bound member can change. */
export async function flightRolePolicy(env:Env,personId:string,oldRole:string,oldVersion:number,role:string,commandId:string,actor:string,now:string){
    const control=await env.DB.prepare("SELECT version,policy_hash AS hash,policy_json AS json FROM permission_policy_control WHERE singleton=1 AND enabled=1")
        .first<{version:number;hash:string;json:string}>();
    if(!control)throw conflict();
    const policy=JSON.parse(control.json) as RolePermissionPolicy;
    const member=policy.members.find(m=>m.sourceKind==="directory" && m.sourceId===personId);
    const assertion={sql:"EXISTS(SELECT 1 FROM permission_policy_control WHERE singleton=1 AND enabled=1 AND version=? AND policy_hash=?)",values:[control.version,control.hash]};
    if(!member){
        assertion.sql+=" AND NOT EXISTS(SELECT 1 FROM role_permission_members WHERE policy_version=? AND source_kind='directory' AND source_id=?)";
        assertion.values.push(control.version,personId);
        return {assertion,writes:[]};
    }
    assertion.sql+=" AND EXISTS(SELECT 1 FROM role_permission_members WHERE policy_version=? AND source_kind='directory' AND source_id=? AND source_role=? AND source_version=?)";
    assertion.values.push(control.version,personId,oldRole,oldVersion);
    if(member.sourceRole!==oldRole || member.sourceVersion!==oldVersion || await sha(control.json)!==control.hash)throw conflict();
    member.sourceRole=role;member.sourceVersion++;
    const json=JSON.stringify(policy),hash=await sha(json),version=control.version+1;
    return {assertion,writes:[
        stmt(env.DB,"UPDATE role_permission_members SET source_role=?,source_version=? WHERE policy_version=? AND source_kind='directory' AND source_id=? AND source_role=? AND source_version=?",role,oldVersion+1,control.version,personId,oldRole,oldVersion),
        stmt(env.DB,"UPDATE role_permission_members SET policy_version=? WHERE policy_version=?",version,control.version),
        stmt(env.DB,"UPDATE permission_policy_control SET version=?,policy_json=?,policy_hash=?,last_command_id=? WHERE singleton=1",version,json,hash,commandId),
        stmt(env.DB,"INSERT INTO permission_policy_audit VALUES(?,?,?,?,?,?,?)",version,commandId,actor,now,control.hash,hash,json),
        stmt(env.DB,"INSERT INTO permission_refresh_jobs(job_id,command_id,version,state) VALUES(?,?,?,'pending')",`permissions.${version}`,commandId,version),
    ]};
}
export interface PermissionMutation {
    managerRequired: boolean;
    wingCapability?: 'directory.drop' | 'directory.correctEmail';
    assertion: {
        sql: string;
        values: Value[];
    };
    writes: D1PreparedStatement[];
}
/** Called before a Directory/Leadership transaction; its guard and writes join that same atomic batch. */
export async function preparePermissionMutation(env: Env, c: AdminCommand, now: string, targetId: string, payloadHash: string): Promise<PermissionMutation | null> {
    if (!c.operation.startsWith('directory.') && c.operation !== 'leadership.upsert')
        return null;
    // Disabled installations retain existing behavior; source-derived grants never activate implicitly.
    const enabled = await stmt(env.DB, 'SELECT enabled FROM permission_policy_control WHERE singleton=1').first<{
        enabled: number;
    }>();
    if (!enabled?.enabled)
        return null;
    const f = await facts(env);
    let managerRequired = false;
    let statusOnly = false;
    let schoolEmailCorrection: { oldEmail: string; email: string; priorGoogle: RolePermissionPolicy['google'] } | null = null;
    let priorPolicy: RolePermissionPolicy | undefined;
    const extra: D1PreparedStatement[] = [];
    if (c.operation === 'directory.upsert') {
        const p = c.payload, prior = f.people.find(x => x.personId === p.personId);
        managerRequired = !prior || prior.role !== p.profile.role || prior.email.toLowerCase() !== p.profile.email.toLowerCase() || prior.flightId !== p.flightId || prior.flightPathStatus !== p.profile.flightPathStatus;
        statusOnly = !!prior && prior.flightPathStatus !== p.profile.flightPathStatus && prior.flightId === p.flightId &&
            DIRECTORY_FIELDS.every(key => key === 'flightPathStatus' || prior[key] === p.profile[key]);
        if (statusOnly && !operationallyActive(p.profile) && f.accounts.some(a => a.personId === targetId))
            priorPolicy = buildRolePermissionPolicy({ ...f, operationalSquadronIds: f.config.operationalSquadronIds });
        if (prior && prior.flightId === p.flightId && prior.email !== p.profile.email &&
            schoolForEmail(p.profile.email) &&
            DIRECTORY_FIELDS.every(key => key === 'email' || prior[key] === p.profile[key])) {
            const flight = f.flights.find(row => row.flightId === prior.flightId);
            const squadron = f.squadrons.find(row => row.squadronId === flight?.squadronId);
            if (!directoryLeadershipRole(prior.role, flight?.label ?? '', squadron?.label ?? ''))
                schoolEmailCorrection = {
                    oldEmail: prior.email.toLowerCase(), email: p.profile.email,
                    priorGoogle: buildRolePermissionPolicy({ ...f, operationalSquadronIds: f.config.operationalSquadronIds }).google,
                };
        }
        f.people = f.people.filter(x => x.personId !== p.personId);
        f.people.push({ ...p.profile, personId: p.personId, flightId: p.flightId, version: p.expectedVersion + 1, active: operationallyActive(p.profile) });
    }
    else if (c.operation === 'directory.selfUpdate') {
        f.people = f.people.map(p => p.personId === c.payload.personId ? { ...p, ...c.payload.changes, version: c.payload.expectedVersion + 1 } : p);
    }
    else if (c.operation === 'directory.enroll') {
        const p = c.payload;
        if (!f.people.some(x => x.personId === targetId))
            f.people.push({ ...p.profile, personId: targetId, flightId: p.flightId, version: 1, active: true });
        const prior = f.accounts.find(a => a.principalId === c.actor.principalId);
        if (prior && (prior.email !== p.verifiedEmail || prior.personId !== targetId))
            throw conflict();
        if (!prior) {
            f.accounts.push({ principalId: c.actor.principalId, email: p.verifiedEmail, personId: targetId, active: true });
            extra.push(stmt(env.DB, "INSERT INTO principal_accounts VALUES(?,?,?,?)", c.actor.principalId, p.verifiedEmail, c.actor.evidence, c.commandId));
        }
    }
    else if (c.operation === 'leadership.upsert') {
        const p = c.payload, prior = f.contacts.find(x => x.contactId === p.contactId);
        managerRequired = !prior || prior.personId !== p.personId || prior.active !== p.active || p.personId === null && (prior.role !== p.profile!.role || prior.email.toLowerCase() !== p.profile!.email.toLowerCase());
        f.contacts = f.contacts.filter(x => x.contactId !== p.contactId);
        f.contacts.push({ contactId: p.contactId, version: p.expectedVersion + 1, personId: p.personId, role: p.profile?.role ?? '', email: p.profile?.email ?? '', active: p.active });
    }
    const assertion = sourceGuard(f);
    if (schoolEmailCorrection) {
        const {oldEmail, email, priorGoogle} = schoolEmailCorrection;
        const destinationHash = await sha(email);
        const wing = explicitWingAdministratorSql('?');
        const available = `NOT EXISTS(SELECT 1 FROM directory_profiles WHERE lower(email)=? AND person_id<>?)
            AND NOT EXISTS(SELECT 1 FROM principals WHERE principal_id IN (?,?))
            AND NOT EXISTS(SELECT 1 FROM principal_accounts WHERE email=?)`;
        const emailArgs = [email, targetId, `google.${destinationHash}`, `school.${destinationHash}`, email];
        const authority = await stmt(env.DB, `SELECT (${wing}) AS wing, (${available}) AS available`,
            c.actor.principalId, ...emailArgs).first<{wing:number; available:number}>();
        if (authority?.wing) {
            if (!authority.available)
                throw new HttpError(409, 'DIRECTORY_EMAIL_IN_USE', 'That school email is already on another SHAMROCK account or cadet record.');
            const wingGuard = ` AND (${wing}) AND (${available})`;
            const wingArgs = [c.actor.principalId, ...emailArgs];
            const unbound = `NOT EXISTS(SELECT 1 FROM principals WHERE person_id=?)
                AND NOT EXISTS(SELECT 1 FROM role_permission_members WHERE source_kind='directory' AND source_id=?)
                AND NOT EXISTS(SELECT 1 FROM permission_policy_control, json_each(policy_json,'$.accounts') account
                    WHERE singleton=1 AND json_extract(account.value,'$.personId')=?)`;
            const unboundArgs = [targetId, targetId, targetId];
            if ((await stmt(env.DB, `SELECT (${unbound}) AS allowed`, ...unboundArgs).first<{allowed:number}>())?.allowed) {
                assertion.sql += wingGuard + ` AND (${unbound})`;
                assertion.values.push(...wingArgs, ...unboundArgs);
                return {managerRequired: false, wingCapability: 'directory.correctEmail', assertion, writes: []};
            }

            // Retire a single verified cadet-only account. Keep evidence and audit
            // attached to the old principal; only the cadet can verify the new address.
            const linked = f.accounts.find(account => account.personId === targetId && account.active && account.email === oldEmail);
            if (linked) {
                const accountGuard = `(SELECT count(*) FROM principals WHERE person_id=?)=1
                    AND EXISTS(SELECT 1 FROM principals p JOIN principal_accounts a USING(principal_id)
                        WHERE p.principal_id=? AND p.person_id=? AND p.active=1 AND a.email=?)
                    AND NOT EXISTS(SELECT 1 FROM admin_grants WHERE principal_id=?)
                    AND NOT EXISTS(SELECT 1 FROM access_grants WHERE principal_id=? AND (capability<>'excusal.submit' OR subject_scope<>'self'))
                    AND NOT EXISTS(SELECT 1 FROM permission_managers WHERE principal_id=?)
                    AND NOT EXISTS(SELECT 1 FROM permission_publishers WHERE principal_id=?)`;
                const account = linked.principalId;
                const accountArgs = [targetId, account, targetId, oldEmail, account, account, account, account];
                // A pending identity-only publication does not change the already
                // published Google sharing. Require an exact match with an actual
                // completed claim, rather than a pending job marked done by coalescing.
                const googleSharingUnchanged = `json_extract(policy_json,'$.google')=(
                    SELECT json_extract(frozen_policy_json,'$.google') FROM permission_refresh_jobs
                    WHERE state='done' AND completed_by_job_id=job_id AND frozen_policy_json IS NOT NULL
                    ORDER BY version DESC LIMIT 1)
                    AND NOT EXISTS(SELECT 1 FROM permission_refresh_jobs
                        WHERE state='leased' AND json_extract(frozen_policy_json,'$.google') IS NOT json_extract(policy_json,'$.google'))`;
                const stored = await stmt(env.DB, `SELECT policy_json AS json, (${googleSharingUnchanged}) AS googleReady
                    FROM permission_policy_control WHERE singleton=1 AND version=? AND (${accountGuard})`,
                    f.version, ...accountArgs).first<{json:string; googleReady:number}>();
                if (stored && await sha(stored.json) === f.hash) {
                    const accounts = f.accounts.filter(row => row.principalId !== account);
                    const next = buildRolePermissionPolicy({ ...f, accounts, operationalSquadronIds: f.config.operationalSquadronIds });
                    if (permissionCanonical(next.google) === permissionCanonical(priorGoogle) &&
                        permissionCanonical(next.google) === permissionCanonical(JSON.parse(stored.json).google)) {
                        if (!stored.googleReady)
                            throw new HttpError(409, 'PERMISSION_REFRESH_PENDING', 'Google access is still being verified. Reload the cadet and try again after the refresh completes.');
                        f.accounts = accounts;
                        assertion.sql += wingGuard + ` AND (${accountGuard})
                            AND EXISTS(SELECT 1 FROM permission_policy_control
                                WHERE singleton=1 AND enabled=1 AND policy_hash=? AND (${googleSharingUnchanged}))`;
                        assertion.values.push(...wingArgs, ...accountArgs, f.hash);
                        return {managerRequired: false, wingCapability: 'directory.correctEmail', assertion, writes: [
                            stmt(env.DB, 'UPDATE principals SET active=0,person_id=NULL WHERE principal_id=?', account),
                            ...await policyWrites(env, f, c.commandId, c.actor.principalId, now),
                        ]};
                    }
                }
            }
        }
    }
    if (managerRequired) {
        const manager = await stmt(env.DB, `SELECT (${permissionManagerSql}) AS allowed`, c.actor.principalId).first<{allowed:number}>();
        const wingDrop = !manager?.allowed && statusOnly && c.operation === 'directory.upsert'
            && c.payload.profile.flightPathStatus === 'Dropped'
            && !!(await stmt(env.DB, `SELECT (${explicitWingAdministratorSql('?')}) AS allowed`, c.actor.principalId).first<{allowed:number}>())?.allowed;
        if (!manager?.allowed && !wingDrop) throw new HttpError(403, 'PERMISSION_MANAGER_REQUIRED', statusOnly
            ? 'Ask a permission manager to review this Flight Path change. Wing administrators can also mark a cadet Dropped.'
            : 'This change affects access. Ask a SHAMROCK permission manager to review it.');
        // The directory.drop receipt rechecks the same explicit Wing grants on replay.
        const requirements = wingDrop ? [] : [stmt(env.DB, 'INSERT INTO permission_command_requirements VALUES(?)', c.commandId)];
        if (wingDrop) {
            assertion.sql += ` AND (${explicitWingAdministratorSql('?')})`;
            assertion.values.push(c.actor.principalId);
        }
        // A roster-only status change for an unbound person cannot affect the
        // published policy. Check both current identities and retained policy
        // membership so a pending turnover cannot be mistaken for an unbound row.
        if (statusOnly && !f.accounts.some(account => account.personId === targetId)) {
            const unbound = `NOT EXISTS(SELECT 1 FROM role_permission_members WHERE source_kind='directory' AND source_id=?) AND
                NOT EXISTS(SELECT 1 FROM permission_policy_control, json_each(policy_json,'$.accounts') account
                    WHERE singleton=1 AND json_extract(account.value,'$.personId')=?)`;
            const args = [targetId, targetId];
            if ((await stmt(env.DB, `SELECT (${unbound}) AS ok`, ...args).first<{ok:number}>())?.ok) {
                assertion.sql += ` AND (${unbound})`;
                assertion.values.push(...args);
                return { managerRequired: !wingDrop, wingCapability: wingDrop ? 'directory.drop' : undefined, assertion, writes: requirements };
            }
        }
        if (priorPolicy) {
            // Retire a linked cadet's web grants atomically when the native
            // publisher has no Drive membership or protected-cell change to make.
            const next = buildRolePermissionPolicy({ ...f, operationalSquadronIds: f.config.operationalSquadronIds });
            const applied = "NOT EXISTS(SELECT 1 FROM permission_refresh_jobs WHERE state<>'done')";
            const stored = await stmt(env.DB, `SELECT policy_json AS json FROM permission_policy_control WHERE singleton=1 AND version=? AND ${applied}`, f.version).first<{json:string}>();
            if (!stored && wingDrop) throw new HttpError(409, 'PERMISSION_REFRESH_PENDING', 'A roster access update is in progress. Wait for it to finish, then review this change again.');
            if (stored && await sha(stored.json) === f.hash &&
                (!wingDrop || permissionCanonical(priorPolicy) === permissionCanonical(JSON.parse(stored.json))) &&
                JSON.stringify(next.google) === JSON.stringify(priorPolicy.google) &&
                JSON.stringify(next.google) === JSON.stringify(JSON.parse(stored.json).google)) {
                assertion.sql += ` AND ${applied} AND EXISTS(SELECT 1 FROM permission_policy_control WHERE singleton=1 AND enabled=1 AND policy_hash=?)`;
                assertion.values.push(f.hash);
                return {managerRequired: !wingDrop, wingCapability: wingDrop ? 'directory.drop' : undefined, assertion, writes:[
                    ...await policyWrites(env, f, c.commandId, c.actor.principalId, now),
                    ...requirements,
                ]};
            }
        }
        if (wingDrop) throw new HttpError(409, 'NATIVE_DROP_REVIEW_REQUIRED',
            'Ask a permission manager to mark this cadet Dropped in the protected Directory sheet so SHAMROCK can verify the associated access changes.');
        const fence = await stmt(env.DB, `SELECT (${fenceSql}) AS allowed`, c.commandId, payloadHash, f.version, now).first<{
            allowed: number;
        }>();
        if (!fence?.allowed)
            throw new HttpError(409, 'PERMISSION_FENCE_REQUIRED', 'The automation publisher must verify the native access fence for this exact command first.');
        assertion.sql += ` AND ${permissionManagerSql} AND ${fenceSql}`;
        assertion.values.push(c.actor.principalId, c.commandId, payloadHash, f.version, now);
        extra.push(stmt(env.DB, 'UPDATE permission_change_fences SET consumed_at=? WHERE command_id=?', now, c.commandId));
    }
    return { managerRequired, assertion, writes: [...extra, ...await policyWrites(env, f, c.commandId, c.actor.principalId, now), ...(managerRequired ? [stmt(env.DB, 'INSERT INTO permission_command_requirements VALUES(?)', c.commandId)] : [])] };
}
/** Catalog scope changes use the same native fence and atomic policy publication as role changes. */
export async function prepareCatalogPermissions(env:Env,c:CatalogCommand,now:string,payloadHash:string,oldLabel?:string,affectedFlightIds:readonly string[]=[]):Promise<(PermissionMutation & {roleLabels:{source:string;id:string;before:string;after:string}[];profileVersions:{personId:string;before:number;after:number}[]})|null> {
    const enabled=await stmt(env.DB,'SELECT enabled FROM permission_policy_control WHERE singleton=1').first<{enabled:number}>();
    const rename=c.operation==='flight.upsert'&&!!oldLabel&&oldLabel!==c.payload.label;
    if(!enabled?.enabled&&!rename&&!affectedFlightIds.length)return null;
    const f=await facts(env),assertion=sourceGuard(f),roleLabels:{source:string;id:string;before:string;after:string}[]=[],roleWrites:D1PreparedStatement[]=[],profileVersions:{personId:string;before:number;after:number}[]=[];
    if(f.people.length>500||f.contacts.length>200)throw new HttpError(409,'CATALOG_TOO_LARGE','The catalog role change exceeds its reviewed bounds.');
    // The editable Flight label is projected from this catalog, but its optimistic
    // token belongs to the Directory profile. Advance every affected profile once,
    // including ordinary cadets and inactive retained records, before rebuilding policy.
    f.people=f.people.map(p=>{
      if(!p.flightId||!affectedFlightIds.includes(p.flightId))return p;
      const role=rename?renamedFlightRole(p.role,oldLabel!,c.payload.label):p.role;
      if(role!==p.role)roleLabels.push({source:'directory',id:p.personId,before:p.role,after:role});
      profileVersions.push({personId:p.personId,before:p.version,after:p.version+1});return {...p,role,version:p.version+1};
    });
    const changedPeople=f.people.filter(p=>profileVersions.some(v=>v.personId===p.personId)).map(p=>({id:p.personId,role:p.role}));
    if(changedPeople.length)roleWrites.push(stmt(env.DB,`UPDATE directory_profiles SET role=(SELECT json_extract(value,'$.role') FROM json_each(?) WHERE json_extract(value,'$.id')=person_id),version=version+1,updated_at=? WHERE person_id IN(SELECT json_extract(value,'$.id') FROM json_each(?))`,JSON.stringify(changedPeople),now,JSON.stringify(changedPeople)));
    if(rename){
      f.contacts=f.contacts.map(p=>{const role=p.personId===null?renamedFlightRole(p.role,oldLabel!,c.payload.label):p.role;
        if(role===p.role)return p;roleLabels.push({source:'leadership',id:p.contactId,before:p.role,after:role});return {...p,role,version:p.version+1};});
      const contacts=roleLabels.filter(r=>r.source==='leadership');
      if(contacts.length)roleWrites.push(stmt(env.DB,`UPDATE leadership_contacts SET role=(SELECT json_extract(value,'$.after') FROM json_each(?) WHERE json_extract(value,'$.id')=contact_id),version=version+1,updated_at=? WHERE contact_id IN(SELECT json_extract(value,'$.id') FROM json_each(?))`,JSON.stringify(contacts),now,JSON.stringify(contacts)));
    }
    if(!enabled?.enabled)return {managerRequired:false,assertion,writes:roleWrites,roleLabels,profileVersions};
    const manager=await stmt(env.DB,`SELECT (${permissionManagerSql}) AS allowed`,c.actor.principalId).first<{allowed:number}>();
    if(!manager?.allowed)throw new HttpError(403,'NOT_AUTHORIZED','Current permission-manager authority is required.');
    const fence=await stmt(env.DB,`SELECT (${fenceSql}) AS allowed`,c.commandId,payloadHash,f.version,now).first<{allowed:number}>();
    if(!fence?.allowed)throw new HttpError(409,'PERMISSION_FENCE_REQUIRED','Verify the exact native access fence before changing Flight or Squadron scope.');
    assertion.sql+=` AND ${permissionManagerSql} AND ${fenceSql}`;
    assertion.values.push(c.actor.principalId,c.commandId,payloadHash,f.version,now);
    if(c.operation==='flight.upsert'){
        const p=c.payload;f.flights=f.flights.filter(x=>x.flightId!==p.flightId);if(p.active)f.flights.push({flightId:p.flightId,label:p.label,squadronId:p.squadronId});
    }else{const p=c.payload;f.squadrons=f.squadrons.filter(x=>x.squadronId!==p.squadronId);f.squadrons.push({squadronId:p.squadronId,label:p.label});}
    return {managerRequired:true,assertion,roleLabels,profileVersions,writes:[...roleWrites,stmt(env.DB,'UPDATE permission_change_fences SET consumed_at=? WHERE command_id=?',now,c.commandId),...await policyWrites(env,f,c.commandId,c.actor.principalId,now),stmt(env.DB,'INSERT INTO permission_command_requirements VALUES(?)',c.commandId)]};
}
// A full Wing administrator may edit ordinary duty titles from Leadership.
// Access-bearing changes still require a permission manager and native review.
export async function wingRolePermissions(env: Env, roles: Map<string,string>, actor: string, commandId: string, now: string, digest: string): Promise<PermissionMutation> {
    const f = await facts(env), assertion = sourceGuard(f);
    assertion.sql += ' AND EXISTS(SELECT 1 FROM permission_policy_control WHERE singleton=1 AND enabled=?)';
    assertion.values.push(Number(f.enabled));
    if (!f.enabled) return {managerRequired:false, assertion, writes:[]};
    const changes = f.people.filter(p=>roles.has(p.personId)).map(p=>({...p,role:roles.get(p.personId)!,version:p.version+1}));
    if (changes.length!==roles.size) throw conflict();
    const before = buildRolePermissionPolicy({...f,operationalSquadronIds:f.config.operationalSquadronIds});
    const protectedChange = changes.some(next=>{
        const prior=f.people.find(p=>p.personId===next.personId)!;
        const flight=f.flights.find(row=>row.flightId===prior.flightId);
        const squadron=f.squadrons.find(row=>row.squadronId===flight?.squadronId);
        const access=(role:string)=>directoryLeadershipRole(role,flight?.label || '',squadron?.label || '');
        return access(prior.role)!==access(next.role);
    });
    if (protectedChange) {
        return protectedRoleChanges(env,f,assertion,{commandId,principalId:actor,people:changes,now,payloadHash:digest});
    }
    const full = explicitWingAdministratorSql('?');
    const allowed = `(${full} OR ${permissionManagerSql})`;
    if (!(await stmt(env.DB,`SELECT ${allowed} AS ok`,actor,actor).first<{ok:number}>())?.ok)
        throw new HttpError(403,'NOT_AUTHORIZED','Full Wing administrator access is required to assign cadets.');
    const settled = "NOT EXISTS(SELECT 1 FROM permission_refresh_jobs WHERE state<>'done')";
    const stored=await stmt(env.DB,`SELECT policy_json AS json FROM permission_policy_control WHERE singleton=1 AND version=? AND ${settled}`,f.version).first<{json:string}>();
    if(!stored)throw new HttpError(409,'PERMISSION_REFRESH_PENDING','Wait for the current access update to finish, then try again.');
    if(await sha(stored.json)!==f.hash || permissionCanonical(before)!==permissionCanonical(JSON.parse(stored.json))) throw conflict();
    f.people=f.people.map(p=>changes.find(n=>n.personId===p.personId) ?? p);
    const after=buildRolePermissionPolicy({...f,operationalSquadronIds:f.config.operationalSquadronIds});
    for(const member of before.members) {
        if(member.sourceKind!=='directory') continue;
        const next=changes.find(p=>p.personId===member.sourceId);
        if(next) { member.sourceRole=next.role; member.sourceVersion=next.version; }
    }
    if(permissionCanonical(before)!==permissionCanonical(after)) throw conflict();
    assertion.sql+=` AND ${allowed} AND ${settled} AND EXISTS(SELECT 1 FROM permission_policy_control WHERE singleton=1 AND policy_hash=?)`;
    assertion.values.push(actor,actor,f.hash);
    return {managerRequired:false,assertion,writes:await policyWrites(env,f,commandId,actor,now)};
}

type RoleChange = {
    commandId: string;
    principalId: string;
    people: DirectoryRecord[];
    now: string;
    payloadHash: string;
};
/** Transition acceptance changes role/scope/status in one batch and must refresh the same policy. */
export async function prepareTransitionPermissions(env: Env, input: RoleChange, hosted = false): Promise<PermissionMutation | null> {
    const enabled = await stmt(env.DB, 'SELECT enabled FROM permission_policy_control WHERE singleton=1').first<{
        enabled: number;
    }>();
    if (!enabled?.enabled) {
        if (hosted) throw conflict();
        return null;
    }
    const f = await facts(env);
    return protectedRoleChanges(env,f,sourceGuard(f),input,hosted ? {sql:explicitWingAdministratorSql('?'),values:[input.principalId]} : undefined);
}
async function protectedRoleChanges(env:Env,f:Facts,assertion:PermissionMutation['assertion'],input:RoleChange, authority:PermissionMutation['assertion']={sql:permissionManagerSql,values:[input.principalId]}):Promise<PermissionMutation> {
    const manager=await stmt(env.DB, `SELECT (${authority.sql}) AS allowed`,...authority.values).first<{allowed:number}>();
    if(!manager?.allowed)throw new HttpError(403,'NOT_AUTHORIZED','These changes affect access. Ask a SHAMROCK permission manager to review them.');
    const fence=await stmt(env.DB,`SELECT (${fenceSql}) AS allowed`,input.commandId,input.payloadHash,f.version,input.now).first<{allowed:number}>();
    if(!fence?.allowed)throw new HttpError(409,'PERMISSION_FENCE_REQUIRED','Verify Google access for this reviewed change.');
    assertion.sql += ` AND (${authority.sql}) AND ${fenceSql}`;
    assertion.values.push(...authority.values, input.commandId, input.payloadHash, f.version, input.now);
    f.people = f.people.map(p => input.people.find(n => n.personId === p.personId) ?? p);
    return { managerRequired: true, assertion, writes: [stmt(env.DB, 'UPDATE permission_change_fences SET consumed_at=? WHERE command_id=?', input.now, input.commandId), ...await policyWrites(env, f, input.commandId, input.principalId, input.now), stmt(env.DB, 'INSERT INTO permission_command_requirements VALUES(?)', input.commandId)] };
}
// Only used in the internal Flight publication batch. Its authority assertion is
// checked in that same transaction, including for a commander's first sign-in.
export async function flightPublicationPermissions(env: Env, input: Omit<RoleChange,'people'>,
    moves: {personId:string;version:number;flightId:string|null}[], access:PermissionMutation['assertion']) {
    const f=await facts(env);
    if(!f.enabled) throw conflict();
    const assertion=sourceGuard(f);
    const people=moves.map(move=>{
        const old=f.people.find(p=>p.personId===move.personId);
        if(!old || old.version!==move.version || !operationallyActive(old)) throw conflict();
        return {...old,version:old.version+1,flightId:move.flightId,active:move.flightId!==null};
    });
    return protectedRoleChanges(env,f,assertion,{...input,people},access);
}

export async function semesterPublisher(env:Env,input:unknown) {
    const r=inputRecord(input,env,[],['commandId','payloadSha256']);
    await authorized(env,String(r.principalId),true,true);
    return r;
}
function inputRecord(input: unknown, env: Env, extra: string[], optional: string[] = []): Record<string, unknown> {
    if (!input || typeof input !== 'object' || Array.isArray(input))
        throw new HttpError(400, 'INVALID_PERMISSIONS', 'Expected a structured permission request.');
    const r = input as Record<string, unknown>, required = ['environment', 'generation', 'principalId', ...extra];
    if (required.some(k => !Object.hasOwn(r, k)) || Object.keys(r).some(k => !required.includes(k) && !optional.includes(k)) || r.environment !== env.ENVIRONMENT || r.generation !== Number(env.GENERATION))
        throw new HttpError(400, 'INVALID_PERMISSIONS', 'Unexpected permission fields or generation.');
    adminIdentifier(r.principalId);
    return r;
}
async function authorized(env: Env, principalId: string, write: boolean, publisher = false) {
    const g = guard(env, principalId, write, publisher), r = await stmt(env.DB, `SELECT (${g.sql}) AS allowed`, ...g.values).first<{
        allowed: number;
    }>();
    if (r?.allowed !== 1)
        throw new HttpError(403, 'NOT_AUTHORIZED', 'Current explicit permission-manager authority is required.');
    return g;
}
/** Explicit identity enrollment/reconciliation; Form claims cannot call this route. */
export async function permissionCommand(env: Env, input: unknown): Promise<unknown> {
    const r = inputRecord(input, env, ['commandId', 'expectedVersion', 'accounts', 'revokePrincipalIds', 'operationalSquadronIds']);
    const principal = String(r.principalId), id = adminIdentifier(r.commandId), auth = await authorized(env, principal, true), digest = await sha(JSON.stringify(input));
    const prior = await stmt(env.DB, 'SELECT actor_id AS actor,payload_hash AS hash,receipt_json AS receipt FROM permission_commands WHERE command_id=?', id).first<{
        actor: string;
        hash: string;
        receipt: string;
    }>();
    if (prior) {
        if (prior.actor !== principal || prior.hash !== digest)
            throw conflict();
        return JSON.parse(prior.receipt);
    }
    if (!Number.isSafeInteger(r.expectedVersion) || Number(r.expectedVersion) < 0 || !Array.isArray(r.accounts) || r.accounts.length > 500 || !Array.isArray(r.revokePrincipalIds) || r.revokePrincipalIds.length > 500 || !Array.isArray(r.operationalSquadronIds) || r.operationalSquadronIds.length > 20)
        throw new HttpError(400, 'INVALID_PERMISSIONS', 'Permission changes exceed their bounded contract.');
    const f = await facts(env), original = sourceGuard(f), changes: D1PreparedStatement[] = [];
    if (f.version !== r.expectedVersion)
        throw conflict();
    const revokes = (r.revokePrincipalIds as unknown[]).map(v => adminIdentifier(v));
    const accounts = (r.accounts as unknown[]).map(v => {
        if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).sort().join(',') !== 'email,personId,principalId')
            throw new HttpError(400, 'INVALID_PERMISSIONS', 'Named account bindings require exact fields.');
        const a = v as Record<string, unknown>, principalId = adminIdentifier(a.principalId), personId = a.personId === null ? null : adminIdentifier(a.personId);
        if (typeof a.email !== 'string' || a.email !== a.email.trim().toLowerCase() || a.email.length > 254 || !/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(a.email))
            throw new HttpError(400, 'INVALID_PERMISSIONS', 'Named account binding requires a normalized email.');
        return { principalId, personId, email: a.email, active: true };
    });
    if (new Set(accounts.map(a => a.principalId)).size !== accounts.length || new Set(accounts.map(a => a.email)).size !== accounts.length || accounts.some(a => revokes.includes(a.principalId)))
        throw conflict();
    const principals = (await stmt(env.DB, 'SELECT principal_id AS principalId,person_id AS personId,active FROM principals ORDER BY principal_id LIMIT 1001').all<{
        principalId: string;
        personId: string | null;
        active: number;
    }>()).results;
    if (principals.length > 1000)
        throw conflict();
    for (const a of accounts) {
        const p = principals.find(p => p.principalId === a.principalId);
        if (p && (!p.active || p.personId !== a.personId) || a.personId !== null && !f.people.some(p => p.personId === a.personId && p.email.toLowerCase() === a.email))
            throw conflict();
        if (!p) {
            if (a.principalId !== `google.${await sha(a.email)}`)
                throw new HttpError(400, 'INVALID_PERMISSIONS', 'New principals must use the verified Google account identifier.');
        }
    }
    const accountJson = JSON.stringify(accounts);
    changes.push(stmt(env.DB, `INSERT INTO principals SELECT json_extract(value,'$.principalId'),json_extract(value,'$.personId'),1 FROM json_each(?) WHERE true ON CONFLICT(principal_id) DO NOTHING`, accountJson));
    changes.push(stmt(env.DB, `INSERT INTO principal_accounts SELECT json_extract(value,'$.principalId'),json_extract(value,'$.email'),'authenticated-confirmation',? FROM json_each(?) WHERE true ON CONFLICT(principal_id) DO UPDATE SET email=excluded.email,evidence=excluded.evidence,bound_command_id=excluded.bound_command_id`, id, accountJson));
    const squads = (r.operationalSquadronIds as unknown[]).map(v => adminIdentifier(v));
    if (new Set(squads).size !== squads.length || squads.some(id => !f.squadrons.some(s => s.squadronId === id && ['blue', 'gold'].includes(s.label.trim().toLowerCase())) || !f.flights.some(x => x.squadronId === id)))
        throw new HttpError(400, 'INVALID_PERMISSIONS', 'Operational Squadron scopes must exist with Flights.');
    f.accounts = f.accounts.filter(a => !revokes.includes(a.principalId) && !accounts.some(x => x.principalId === a.principalId));
    f.accounts.push(...accounts);
    f.config = { operationalSquadronIds: squads.sort() };
    changes.unshift(stmt(env.DB, 'DELETE FROM principal_accounts WHERE principal_id IN (SELECT value FROM json_each(?))', JSON.stringify(revokes)));
    const now = new Date().toISOString();
    const nativeFence = await stmt(env.DB, `SELECT (${fenceSql}) AS allowed`, id, digest, f.version, now).first<{
        allowed: number;
    }>();
    if (!nativeFence?.allowed)
        throw new HttpError(409, 'PERMISSION_FENCE_REQUIRED', 'The automation publisher must verify the native access fence for this exact command first.');
    original.sql += ` AND ${fenceSql}`;
    original.values.push(id, digest, f.version, now);
    const receipt = { commandId: id, status: 'committed', version: f.version + 1, pendingPermissions: true };
    try {
        await env.DB.batch([
            stmt(env.DB, `INSERT INTO command_assertions VALUES(?,(${auth.sql}) AND (${original.sql}))`, id, ...auth.values, ...original.values),
            stmt(env.DB, "INSERT INTO command_registry VALUES(?,'admin')", id), ...changes,
            stmt(env.DB, 'INSERT INTO permission_commands VALUES(?,?,?,?,?)', id, principal, digest, JSON.stringify(receipt), now),
            stmt(env.DB, 'UPDATE permission_change_fences SET consumed_at=? WHERE command_id=?', now, id), ...await policyWrites(env, f, id, principal, now), stmt(env.DB, 'DELETE FROM command_assertions WHERE command_id=?', id),
        ]);
    }
    catch {
        throw conflict();
    }
    return receipt;
}
/** The native host must keep its fence until this exact policy revision has been applied and acknowledged. */
export async function permissionRefresh(env: Env, action: 'claim' | 'project' | 'ack' | 'status', input: unknown): Promise<unknown> {
    const r = inputRecord(input, env, action === 'status' ? [] : action === 'claim' ? ['workerId'] : ['workerId', 'jobId', 'claimToken']);
    const principal = String(r.principalId), auth = await authorized(env, principal, action !== 'status', true), now = new Date().toISOString();
    if (action === 'status')
        return await stmt(env.DB, `SELECT enabled,version,policy_hash AS policyHash,policy_json AS policy,
    NOT EXISTS(SELECT 1 FROM permission_refresh_jobs WHERE state<>'done') AS applied FROM permission_policy_control WHERE singleton=1`).first();
    const workerId = adminIdentifier(r.workerId);
    if (action === 'claim') {
        const job = await stmt(env.DB, `UPDATE permission_refresh_jobs SET state='leased',worker_id=?,claim_token=?,lease_expires_at=?,frozen_policy_json=(SELECT policy_json FROM permission_policy_audit a WHERE a.version=permission_refresh_jobs.version)
      WHERE job_id=(SELECT job_id FROM permission_refresh_jobs WHERE state='pending' AND ${auth.sql}
      AND NOT EXISTS(SELECT 1 FROM permission_refresh_jobs WHERE state='leased') ORDER BY version DESC LIMIT 1)
      RETURNING job_id AS jobId,version,claim_token AS claimToken,lease_expires_at AS leaseExpiresAt`, workerId, crypto.randomUUID(), new Date(Date.now() + 21600000).toISOString(), ...auth.values).first();
        return { job };
    }
    const jobId = adminIdentifier(r.jobId), token = adminIdentifier(r.claimToken), lease = `job_id=? AND worker_id=? AND claim_token=? AND state='leased' AND lease_expires_at>? AND ${auth.sql}`;
    const values = [jobId, workerId, token, now, ...auth.values];
    const job = await stmt(env.DB, `SELECT version,frozen_policy_json AS policy FROM permission_refresh_jobs WHERE ${lease}`, ...values).first<{
        version: number;
        policy: string;
    }>();
    if (!job) {
        if (action === 'ack') {
            const done = await stmt(env.DB, `SELECT version,version=(SELECT version FROM permission_policy_control WHERE singleton=1) AS current FROM permission_refresh_jobs WHERE job_id=? AND worker_id=? AND claim_token=? AND state='done'`, jobId, workerId, token).first<{
                version: number;
                current: number;
            }>();
            if (done)
                return { acknowledged: true, version: done.version, current: !!done.current };
        }
        throw conflict();
    }
    const control = await stmt(env.DB, 'SELECT version,policy_hash AS policyHash FROM permission_policy_control WHERE singleton=1').first<{
        version: number;
        policyHash: string;
    }>();
    // Never reopen Google access using a superseded policy. A stale lease may be finished safely while fenced.
    if (action === 'project')
        return { version: job.version, current: control!.version === job.version, policyHash: await sha(job.policy), policy: JSON.parse(job.policy) };
    const marker = crypto.randomUUID();
    try {
        await env.DB.batch([
            stmt(env.DB, `INSERT INTO command_assertions VALUES(?,EXISTS(SELECT 1 FROM permission_refresh_jobs WHERE ${lease}))`, marker, ...values),
            stmt(env.DB, `UPDATE permission_refresh_jobs SET state='done',completed_at=?,completed_by_job_id=? WHERE job_id=? OR state='pending' AND version<=?`, now, jobId, jobId, job.version),
            stmt(env.DB, 'DELETE FROM command_assertions WHERE command_id=?', marker),
        ]);
    }
    catch {
        throw conflict();
    }
    const latest = await stmt(env.DB, 'SELECT version FROM permission_policy_control WHERE singleton=1').first<{
        version: number;
    }>();
    return { acknowledged: true, version: job.version, current: latest!.version === job.version };
}
/** Only the named automation publisher can attest fresh provider readback, never an ordinary manager. */
export async function attestPermissionFence(env: Env, input: unknown): Promise<unknown> {
    const r = inputRecord(input, env, ['commandId', 'payloadSha256', 'expectedVersion', 'checkpointSha256']);
    const principal = String(r.principalId), auth = await authorized(env, principal, true, true), commandId = adminIdentifier(r.commandId);
    if (!Number.isSafeInteger(r.expectedVersion) || Number(r.expectedVersion) < 0 || ![r.payloadSha256, r.checkpointSha256].every(v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)))
        throw new HttpError(400, 'INVALID_PERMISSIONS', 'Fence evidence requires exact command and private provider-checkpoint hashes.');
    const now = new Date().toISOString(), expiresAt = new Date(Date.now() + 600000).toISOString();
    const prior = await stmt(env.DB, 'SELECT payload_hash AS hash,policy_version AS version,publisher_id AS publisher,checkpoint_sha256 AS checkpoint,expires_at AS expires,consumed_at AS consumed FROM permission_change_fences WHERE command_id=?', commandId).first<Record<string, unknown>>();
    if (prior) {
        if (prior.hash !== r.payloadSha256 || prior.version !== r.expectedVersion || prior.publisher !== principal || prior.checkpoint !== r.checkpointSha256 || prior.consumed || String(prior.expires) <= now)
            throw conflict();
        return { commandId, expiresAt: prior.expires };
    }
    const assertion = crypto.randomUUID();
    try {
        await env.DB.batch([
            stmt(env.DB, `INSERT INTO command_assertions VALUES(?,(${auth.sql}) AND (SELECT version FROM permission_policy_control WHERE singleton=1)=? AND NOT EXISTS(SELECT 1 FROM command_registry WHERE command_id=?))`, assertion, ...auth.values, Number(r.expectedVersion), commandId),
            stmt(env.DB, 'INSERT INTO permission_change_fences VALUES(?,?,?,?,?,?,?,NULL)', commandId, String(r.payloadSha256), Number(r.expectedVersion), principal, String(r.checkpointSha256), now, expiresAt),
            stmt(env.DB, 'DELETE FROM command_assertions WHERE command_id=?', assertion),
        ]);
    }
    catch {
        throw conflict();
    }
    return { commandId, expiresAt };
}
/** Explicit owner-reviewed continuation; never steals a lease, changes its token or silently retries old authority. */
export async function recoverPermissionRefresh(env: Env, input: unknown): Promise<unknown> {
    const r = inputRecord(input, env, ['recoveryId', 'workerId', 'jobId', 'claimToken', 'previousExpiry', 'checkpointSha256']);
    const principal = String(r.principalId), auth = await authorized(env, principal, true, true), recoveryId = adminIdentifier(r.recoveryId), jobId = adminIdentifier(r.jobId), workerId = adminIdentifier(r.workerId), token = adminIdentifier(r.claimToken);
    if (typeof r.previousExpiry !== 'string' || !Number.isFinite(Date.parse(r.previousExpiry)) || typeof r.checkpointSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(r.checkpointSha256))
        throw new HttpError(400, 'INVALID_PERMISSIONS', 'Recovery requires the exact retained expiry and reviewed native checkpoint.');
    const previous = r.previousExpiry, checkpoint = r.checkpointSha256;
    const prior = await stmt(env.DB, 'SELECT * FROM permission_refresh_recoveries WHERE recovery_id=?', recoveryId).first<Record<string, unknown>>();
    if (prior) {
        if (prior.job_id !== jobId || prior.publisher_id !== principal || prior.worker_id !== workerId || prior.claim_token !== token || prior.previous_expiry !== previous || prior.checkpoint_sha256 !== checkpoint)
            throw conflict();
        return { jobId, claimToken: token, leaseExpiresAt: prior.new_expiry };
    }
    const now = new Date().toISOString(), next = new Date(Date.now() + 21600000).toISOString();
    try {
        await env.DB.batch([
            stmt(env.DB, `INSERT INTO command_assertions VALUES(?,(${auth.sql}) AND EXISTS(SELECT 1 FROM permission_refresh_jobs WHERE job_id=? AND worker_id=? AND claim_token=? AND lease_expires_at=? AND lease_expires_at<=? AND state='leased' AND frozen_policy_json IS NOT NULL))`, recoveryId, ...auth.values, jobId, workerId, token, previous, now),
            stmt(env.DB, 'INSERT INTO permission_refresh_recoveries VALUES(?,?,?,?,?,?,?,?,?)', recoveryId, jobId, principal, workerId, token, previous, next, checkpoint, now),
            stmt(env.DB, 'UPDATE permission_refresh_jobs SET lease_expires_at=? WHERE job_id=?', next, jobId),
            stmt(env.DB, 'DELETE FROM command_assertions WHERE command_id=?', recoveryId),
        ]);
    }
    catch {
        throw conflict();
    }
    return { jobId, claimToken: token, leaseExpiresAt: next };
}
