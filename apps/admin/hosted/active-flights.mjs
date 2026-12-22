import {explicitWingAdministratorSql} from "../../../.build/v3/apps/worker/src/permission-grants.js";
import {wingPanelAdministratorSql} from "../../../.build/v3/apps/worker/src/panel-read.js";
import {flightPublicationPermissions} from "../../../.build/v3/apps/worker/src/permissions.js";
import {flightCommands,semesterCatalog,isAbroad} from "../src/flight-plan.mjs";
import {PanelError} from "../errors.mjs";
import {hash} from "./semester-work.mjs";

export const stale=()=>{throw new PanelError("SEMESTER_CHANGED","The plan or roster changed. Reopen it before continuing.",409);};
export const forbidden=()=>{throw new PanelError("FORBIDDEN","Current Wing or Operations Group command access is required.",403);};
const active="d.flight_path_status NOT IN ('Inactive','Dropped','Commissioned')";
const full=`EXISTS(SELECT 1 FROM principals p WHERE p.principal_id=? AND p.active=1 AND ${explicitWingAdministratorSql("p.principal_id")}
  AND (p.principal_id NOT LIKE 'school.%' OR EXISTS(
    SELECT 1 FROM directory_profiles d WHERE d.person_id=p.person_id AND ${active})))`;

// These are the chart's command titles. A title must match a whole appointment.
// Membership is deliberately independent of this one capability.
const titles=[
  "wing commander","cadet wing commander","deputy wing commander","wing deputy commander",
  "cadet wing deputy commander","deputy cadet wing commander","cadet deputy wing commander",
  "operations group commander","operations group deputy commander","deputy operations group commander",
];
const leader=`EXISTS(SELECT 1 FROM directory_profiles d WHERE lower(d.email)=? AND ${active}
  AND (SELECT COUNT(*) FROM directory_profiles r WHERE lower(r.email)=lower(d.email))=1
  AND NOT EXISTS(SELECT 1 FROM leadership_contacts c WHERE c.person_id=d.person_id AND c.active=0)
  AND EXISTS(SELECT 1 FROM json_each('['||replace(json_quote(d.role),';','","')||']')
    WHERE lower(trim(value)) IN (SELECT value FROM json_each(?)))
  AND NOT EXISTS(SELECT 1 FROM principals p LEFT JOIN principal_accounts a USING(principal_id)
    WHERE (p.principal_id IN (?,?) OR a.email=lower(d.email) OR p.person_id=d.person_id)
      AND (p.active<>1 OR p.person_id IS NOT d.person_id OR (a.email IS NOT NULL AND a.email<>lower(d.email))
      OR p.principal_id NOT IN (?,?))))`;
export function flightAccess(env,actor) {
  const {principalId,email}=actor;
  const alias="school."+hash(email||"");
  const sql=actor.admin ? full : leader;
  const via=actor.delegation;
  // A confirmed job may finish after Exit view. Verify the original entry,
  // operator authority and the same command appointment at publication.
  const audit=via ? ` AND EXISTS(SELECT 1 FROM panel_view_as_audit a JOIN directory_profiles d
    ON d.person_id=a.target_person_id WHERE a.audit_id=? AND a.actor_id=? AND a.target_person_id=?
    AND a.action='enter' AND a.status='ready' AND a.environment=? AND a.generation=? AND lower(d.email)=?
    AND ${wingPanelAdministratorSql("a.actor_id")})` : "";
  if(!actor.admin && (!email || principalId!=="google."+hash(email))) forbidden();
  return {sql:`EXISTS(SELECT 1 FROM system_control WHERE singleton=1 AND accepting_commands=1 AND environment=? AND generation=?)
    AND EXISTS(SELECT 1 FROM adapter_sources WHERE source_kind='web' AND resource_key='shamrock-web' AND active=1)
    AND (${sql})${audit}`, values:[env.ENVIRONMENT,Number(env.GENERATION),...(actor.admin ? [principalId] : [email,JSON.stringify(titles),principalId,alias,principalId,alias]),
    ...(via ? [via.entry,via.actor,via.person,env.ENVIRONMENT,Number(env.GENERATION),email] : [])]};
}
export async function verifiedActor(env,user) {
  const admin={principalId:user.principal_id,admin:true};
  const email=user.schoolEmail;
  const useAdmin=(!email || user.administratorView===true) && (!user.principal_id.startsWith("school.") || user.wingAccess);
  const actors=useAdmin ? [admin] : [];
  if(email) actors.push({principalId:"google."+hash(email),email,admin:false});
  for(const actor of actors) {
    const access=flightAccess(env,actor);
    if((await env.DB.prepare("SELECT ("+access.sql+") AS allowed").bind(...access.values).first())?.allowed) return actor;
  }
  return null;
}

export async function activeRoster(env,termId) {
  const result=await env.DB.batch([
    env.DB.prepare(`SELECT person_id AS personId,version,last_name AS lastName,first_name AS firstName,
      as_year AS asYear,role,flight_id AS flightId FROM directory_profiles d WHERE ${active} ORDER BY person_id LIMIT 501`),
    env.DB.prepare(`SELECT unit_id AS flightId,u.label,squadron_id AS squadronId FROM organizational_units u
      JOIN flight_hierarchy USING(unit_id) ORDER BY unit_id`),
    env.DB.prepare("SELECT squadron_id AS squadronId,label FROM squadrons ORDER BY squadron_id"),
    env.DB.prepare(`SELECT term_id AS termId,label,json_extract(plan_json,'$.flightPlan') AS plan,
      json_extract(plan_json,'$.excludedPersonIds') AS excluded FROM terms
      LEFT JOIN term_transitions ON target_term_id=term_id AND state IN ('publishing','complete') WHERE is_current=1`),
  ]);
  const [people,flights,squadrons,[term]]=result.map(r=>r.results);
  if(!term || term.termId!==termId || people.length>500) stale();
  const plan=JSON.parse(term.plan||"null") || {flights:[],squadrons:[]};
  const excluded=new Set(JSON.parse(term.excluded||"[]"));
  const roster={people:people.map(p=>({...p,active:true})),flights,squadrons};
  const {leaders}=flightCommands(roster,flights);
  const catalog=semesterCatalog(roster,plan);
  const allowed=catalog.flights.filter(f=>!isAbroad(f)).map(f=>f.flightId);
  const basis=hash(JSON.stringify([term,roster]));
  const snapshot={...roster,people:roster.people.map(p=>({...p,
    active:!excluded.has(p.personId),...(excluded.has(p.personId)?{flightPathStatus:"Excluded"}:{}),role:leaders.has(p.personId)?p.role:""}))};
  return {basis,snapshot,plan,allowed,leaders};
}

export function checkMoves(roster,basis,input) {
  if(basis!==roster.basis || !Array.isArray(input) || input.length>500) stale();
  const seen=new Set();
  const edits=input.map(m=>{
    const p=roster.snapshot.people.find(p=>p.personId===m?.personId);
    if(!p?.active || p.version!==m.version || seen.has(p.personId) || roster.leaders.has(p.personId) ||
      (m.flightId!==null && !roster.allowed.includes(m.flightId)) || p.flightId===m.flightId) stale();
    seen.add(p.personId);
    return {personId:p.personId,version:p.version,flightId:m.flightId,previous:p.flightId};
  });
  if(JSON.stringify(edits).length>90000) stale();
  return edits;
}

// Each changed future event needs its own command and immutable version. Only
// copy affected members into the new version. Never reconstruct a past roster.
function futureRosters(sql,id,actor,now,termId,moves) {
  const affected=`SELECT d.event_id FROM event_details d JOIN events e USING(event_id)
    JOIN event_roster_policies p USING(event_id)
    WHERE d.term_id=? AND p.enabled=1 AND e.active=1 AND d.status='active'
      AND julianday(d.start_at)>julianday(?) AND julianday(d.start_at)>julianday('now')
      AND EXISTS(SELECT 1 FROM event_units u JOIN json_each(?) j
        ON u.unit_id IN (j.value->>'$.previous',j.value->>'$.flightId') WHERE u.event_id=d.event_id)`;
  // The random parent prefix is unique. Child IDs stay within identifier bounds.
  const children=`SELECT command_id,target_id FROM admin_commands WHERE source_resource='shamrock-web'
    AND operation='event.roster.refresh' AND source_submission=?`;
  const versions=`SELECT v.* FROM event_roster_versions v JOIN (${children}) c USING(command_id)`;
  return [
    sql(`INSERT INTO command_registry SELECT ?||row_number() OVER(ORDER BY event_id),'admin' FROM (${affected})`,id+".",termId,now,moves),
    sql(`INSERT INTO admin_commands SELECT ?||n,base.payload_hash,base.actor_id,'event.roster.refresh',a.event_id,
      'flights.publish','[]','web','shamrock-web',?,n,?,json_object('status','committed','operation','event.roster.refresh')
      FROM (SELECT event_id,row_number() OVER(ORDER BY event_id) AS n FROM (${affected})) a
      JOIN admin_commands base ON base.command_id=?`,id+".",id,now,termId,now,moves,id),
    sql(`INSERT INTO event_roster_versions SELECT e.event_id,e.version+1,c.command_id,?
      FROM (${children}) c JOIN event_details e ON e.event_id=c.target_id`,now,id),
    sql(`INSERT INTO event_roster_members SELECT v.event_id,v.version,m.person_id,m.flight_id,m.last_name,m.first_name,
      m.as_year,m.flight_path_status,m.date_of_birth FROM (${versions}) v JOIN event_roster_members m
      ON m.event_id=v.event_id AND m.version=v.version-1 WHERE m.person_id NOT IN (SELECT value->>'$.personId' FROM json_each(?))`,id,moves),
    sql(`INSERT INTO event_roster_members SELECT v.event_id,v.version,d.person_id,d.flight_id,d.last_name,d.first_name,
      d.as_year,d.flight_path_status,d.date_of_birth FROM (${versions}) v JOIN event_units u USING(event_id)
      JOIN directory_profiles d ON d.flight_id=u.unit_id WHERE d.person_id IN (SELECT value->>'$.personId' FROM json_each(?))`,id,moves),
    sql(`INSERT INTO admin_audit_events(command_id,actor_id,actor_evidence,operation,target_id,accepted_at,before_json,after_json)
      SELECT command_id,?,'policy-automation','event.roster.refresh',event_id,?,json_object('version',version-1),
        json_object('version',version,'causeCommandId',?) FROM (${versions})`,actor,now,id,id),
    sql(`UPDATE event_details SET version=version+1,updated_at=? WHERE event_id IN (SELECT target_id FROM (${children}))`,now,id),
    sql(`UPDATE event_roster_policies SET last_refreshed_at=? WHERE event_id IN (SELECT target_id FROM (${children}))`,now,id),
  ];
}

export async function publishFlights(env,command,digest) {
  const {actor,commandId:id,payload:{termId,basis,moves}}=command;
  const principal=actor.principalId, now=new Date().toISOString();
  const roster=await activeRoster(env,termId);
  const changes=checkMoves(roster,basis,moves);
  if(!changes.length) stale();
  const data=JSON.stringify(changes);
  const sql=(query,...values)=>env.DB.prepare(query).bind(...values);
  // Keep the delegation assertion separate from the already deep roster
  // policy expression, inside the same atomic D1 batch.
  const access=flightAccess(env,actor);
  const policy=await flightPublicationPermissions(env,{principalId:principal,commandId:id,payloadHash:digest,now},changes,
    actor.delegation ? flightAccess(env,{...actor,delegation:null}) : access);
  const evidence=["attendance_observations","excusal_records","attendance_corrections","legacy_attendance_baselines"]
    .map(t=>`EXISTS(SELECT 1 FROM ${t} x WHERE x.event_id=m.event_id AND x.person_id=m.person_id)`).join(" OR ");
  await env.DB.batch([
    ...(actor.delegation ? [
      sql(`INSERT INTO command_assertions VALUES(?,(${access.sql}))`,id+"-view",...access.values),
      sql("DELETE FROM command_assertions WHERE command_id=?",id+"-view"),
    ] : []),
    sql(`INSERT INTO command_assertions VALUES(?,(${policy.assertion.sql})
      AND EXISTS(SELECT 1 FROM terms WHERE term_id=? AND is_current=1)
      AND NOT EXISTS(SELECT 1 FROM event_roster_refresh_work)
      AND NOT EXISTS(SELECT 1 FROM json_each(?) j LEFT JOIN directory_profiles d ON d.person_id=j.value->>'$.personId'
        WHERE d.version IS NOT j.value->>'$.version' OR d.flight_id IS NOT j.value->>'$.previous')
      AND NOT EXISTS(SELECT 1 FROM event_roster_members m JOIN event_details e USING(event_id,version)
        JOIN event_roster_policies p USING(event_id) JOIN json_each(?) j ON m.person_id=j.value->>'$.personId'
        WHERE e.term_id=? AND e.status='active' AND p.enabled=1 AND julianday(e.start_at)>julianday(?)
          AND NOT EXISTS(SELECT 1 FROM event_units u WHERE u.event_id=e.event_id AND u.unit_id=j.value->>'$.flightId')
          AND (${evidence})))`,id,...policy.assertion.values,termId,data,data,termId,now),
    ...(!actor.admin ? [sql(`INSERT INTO principals SELECT ?,person_id,1 FROM directory_profiles WHERE lower(email)=?
      ON CONFLICT(principal_id) DO NOTHING`,principal,actor.email)] : []),
    sql("INSERT INTO command_registry VALUES(?,'admin')",id),
    sql(`INSERT INTO admin_commands VALUES(?,?,?,'flights.publish',?,'flights.publish','[]','web','shamrock-web',?,1,?,?)`,
      id,digest,principal,termId,id,now,JSON.stringify({commandId:id,status:"committed",operation:"flights.publish",pendingEffects:true,delegation:actor.delegation})),
    sql(`UPDATE memberships SET active=0 WHERE person_id IN (SELECT value->>'$.personId' FROM json_each(?))`,data),
    sql(`UPDATE directory_profiles SET flight_id=j.value->>'$.flightId',version=version+1,updated_at=?
      FROM json_each(?) j WHERE person_id=j.value->>'$.personId'`,now,data),
    sql(`INSERT INTO memberships SELECT value->>'$.personId',value->>'$.flightId',1 FROM json_each(?)
      WHERE value->>'$.flightId' IS NOT NULL ON CONFLICT(person_id,unit_id) DO UPDATE SET active=1`,data),
    sql(`UPDATE organizational_units SET roster_version=roster_version+1 WHERE unit_id IN
      (SELECT value->>'$.flightId' FROM json_each(?) UNION SELECT value->>'$.previous' FROM json_each(?))`,data,data),
    ...futureRosters(sql,id,principal,now,termId,data),
    ...policy.writes,
    ...["forms.refresh","frontend.refresh"].map(kind=>sql(`INSERT INTO admin_effects(effect_id,command_id,kind,state,created_at)
      VALUES(?,?,?,'pending',?)`,id+"."+kind,id,kind,now)),
    sql(`INSERT INTO admin_audit_events(command_id,actor_id,actor_evidence,operation,target_id,accepted_at,before_json,after_json)
      VALUES(?,?,?,'flights.publish',?,?,?,?)`,id,principal,actor.delegation ? "view-as:"+actor.delegation.entry : "authenticated-confirmation",termId,now,
        JSON.stringify(changes.map(({personId,previous})=>({personId,flightId:previous}))),data),
    sql("DELETE FROM command_assertions WHERE command_id=?",id),
  ]);
}
