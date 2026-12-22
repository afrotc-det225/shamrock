import {operationallyActive,type DirectoryRecord} from '../../../packages/domain/src/admin.js';
import {sourceMatchesEnvironment} from '../../../packages/domain/src/environment.js';
import {parseWingPositions} from '../../../packages/domain/src/wing-positions.js';
import {HttpError} from './http-error.js';
import {permissionManagerSql,wingRolePermissions} from './permissions.js';
import {organizationGuard,wingOrganization} from './wing-organization.js';

type Env = {DB:D1Database; ENVIRONMENT:string; GENERATION:string};
type Row = Pick<DirectoryRecord,'personId'|'version'|'role'|'flightPathStatus'>;
const id=(v:unknown):v is string=>typeof v==='string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(v);
const invalid=():never=>{throw new HttpError(400,'INVALID_ASSIGNMENT','Review the selected cadets and duty titles.');};
const stale=():never=>{throw new HttpError(409,'ORGANIZATION_CHANGED','The Directory or Wing chart changed. Reload Leadership and review the assignments again.');};
const forbidden=():never=>{throw new HttpError(403,'NOT_AUTHORIZED','Current Wing and Directory management access is required.');};
const versionsSql='SELECT json_group_array(json_array(person_id,version)) FROM (SELECT person_id,version FROM directory_profiles ORDER BY person_id)';

// One revision for both sides of every replacement. No profile fields other than
// duty titles can be supplied, and a new holder added since the preview also invalidates it.
export async function assignWingRoles(env:Env, input:unknown, digest:string) {
    const command=input as Record<string,unknown>;
    const source=command.source as Record<string,unknown>, actor=command.actor as Record<string,unknown>;
    const payload=command.payload as Record<string,unknown>;
    const generation=Number(env.GENERATION), commandId=command.commandId;
    if(command.contractVersion!==1 || command.operation!=='wing.assignments' || command.environment!==env.ENVIRONMENT ||
       command.generation!==generation || !id(commandId) || !id(actor?.principalId) || actor.evidence!=='authenticated-confirmation' ||
       !id(source?.resourceKey) || !['web','test'].includes(String(source.kind)) || source.revision!==1 || source.submissionId!==commandId ||
       !sourceMatchesEnvironment(env.ENVIRONMENT,source.kind,source.resourceKey,actor.evidence) ||
       !payload || Object.keys(payload).sort().join()!=='assignments,expectedVersion,positions,termId,versions') return invalid();
    const {termId,expectedVersion,assignments,versions}=payload;
    if(!id(termId) || typeof expectedVersion!=='number' || !Number.isSafeInteger(expectedVersion) || expectedVersion<0 ||
        !Array.isArray(assignments) || !assignments.length || assignments.length>500 || !Array.isArray(versions) || versions.length>500) return invalid();
    const positions=parseWingPositions(payload.positions);
    const actorId=actor.principalId, db=env.DB, sourceKind=String(source.kind);
    const sql=(query:string,...values:(string|number|null)[])=>db.prepare(query).bind(...values);
    const roles=new Map<string,string>();
    for(const row of assignments) {
        if(!id(row?.personId) || Object.keys(row).sort().join()!=='personId,role,version' || roles.has(row.personId) ||
           typeof row.role!=='string' || row.role.trim()!==row.role || row.role.length>240 || /[\x00-\x1f\x7f]/.test(row.role)) return invalid();
        roles.set(row.personId,row.role);
    }
    const current=await wingOrganization(env,{environment:env.ENVIRONMENT,generation,principalId:actorId},false);
    if(!current.canEdit) return forbidden();
    const active=`EXISTS(SELECT 1 FROM system_control WHERE singleton=1 AND environment=? AND generation=? AND accepting_commands=1)
        AND EXISTS(SELECT 1 FROM adapter_sources WHERE source_kind=? AND resource_key=? AND active=1)
        AND (SELECT term_id FROM terms WHERE is_current=1)=?`;
    const args=[env.ENVIRONMENT,generation,sourceKind,source.resourceKey,termId];
    if(!(await sql(`SELECT (${active}) AS ok`,...args).first<{ok:number}>())?.ok) return stale();
    const previous=await sql(`SELECT receipt_json AS receipt,actor_id AS actor,payload_hash AS digest,
        (NOT EXISTS(SELECT 1 FROM permission_command_requirements WHERE command_id=?) OR ${permissionManagerSql}) AS allowed
        FROM admin_commands WHERE command_id=?`,commandId,actorId,commandId).first<{receipt:string;actor:string;digest:string;allowed:number}>();
    if(previous) {
        if(!previous.allowed || previous.actor!==actorId) return forbidden();
        if(previous.digest!==digest || current.version!==expectedVersion+1) return stale();
        return JSON.parse(previous.receipt);
    }
    if(current.version!==expectedVersion || current.termId!==termId) return stale();
    const {results}=await sql('SELECT person_id AS personId,version,role,flight_path_status AS flightPathStatus FROM directory_profiles ORDER BY person_id LIMIT 501').all<Row>();
    const versionsJson=JSON.stringify(results.map(p=>[p.personId,p.version]));
    if(versions.some(v=>!Array.isArray(v) || !id(v[0]))) return invalid();
    if(JSON.stringify([...versions].sort(([a],[b])=>a<b?-1:a>b?1:0))!==versionsJson) return stale();
    const before=assignments.map(change=>{
        const prior=results.find(p=>p.personId===change.personId);
        if(!prior || !operationallyActive(prior) || prior.version!==change.version || change.role===prior.role) return stale();
        return {personId:prior.personId,version:prior.version,role:prior.role};
    });
    const now=new Date().toISOString(), revision=expectedVersion+1;
    const policy=await wingRolePermissions(env,roles,actorId,commandId,now,digest);
    const access=organizationGuard(actorId,generation,expectedVersion);
    const receipt={termId,positions,version:revision,canEdit:true,commandId,status:'committed'};
    const changes=JSON.stringify(assignments);
    try {
        await db.batch([
            sql(`INSERT INTO command_assertions VALUES(?,(${active}) AND (${access.sql}) AND (${policy.assertion.sql}) AND (${versionsSql})=?)`,
                commandId,...args,...access.values,...policy.assertion.values,versionsJson),
            sql("INSERT INTO command_registry VALUES(?,'admin')",commandId),
            sql("INSERT INTO admin_commands VALUES(?,?,?,'wing.assignments',?,'directory.manage','[]',?,?,?,1,?,?)",
                commandId,digest,actorId,termId,sourceKind,source.resourceKey,commandId,now,JSON.stringify(receipt)),
            sql(`UPDATE directory_profiles SET role=json_extract(j.value,'$.role'),version=version+1,updated_at=?
                FROM json_each(?) j WHERE person_id=json_extract(j.value,'$.personId')`,now,changes),
            sql(`UPDATE organizational_units SET roster_version=roster_version+1 WHERE unit_id IN
                (SELECT flight_id FROM directory_profiles WHERE person_id IN (SELECT json_extract(value,'$.personId') FROM json_each(?)))`,changes),
            sql('INSERT INTO wing_organization_revisions(generation,version,request_id,term_id,actor_id,recorded_at,positions_json) VALUES(?,?,?,?,?,?,?)',
                generation,revision,commandId,termId,actorId,now,JSON.stringify(positions)),
            ...policy.writes,
            sql(`INSERT INTO admin_audit_events(command_id,actor_id,actor_evidence,operation,target_id,accepted_at,before_json,after_json)
                VALUES(?,?,'authenticated-confirmation','wing.assignments',?,?,?,?)`,commandId,actorId,termId,now,JSON.stringify(before),
                JSON.stringify(assignments.map(a=>({...a,version:a.version+1})))),
            ...['frontend.refresh','forms.refresh'].map(kind=>sql("INSERT INTO admin_effects(effect_id,command_id,kind,state,created_at) VALUES(?,?,?,'pending',?)",
                crypto.randomUUID(),commandId,kind,now)),
            sql('DELETE FROM command_assertions WHERE command_id=?',commandId)
        ]);
    } catch { return stale(); }
    return receipt;
}
