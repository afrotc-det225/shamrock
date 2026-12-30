import { type Environment } from '../../../packages/domain/src/environment.js';
import { retainedPublicationPin, reviewedPublicationGuard, reviewedPublicationState } from './reviewed-publication.js';
import { excusalScopeSelect, excusalScopeJoin } from './excusal-scope.js';
import { effectiveAdminGrants } from './permission-grants.js';
import { DIRECTORY_FIELDS, operationallyActive, type DirectoryRecord, type SnapshotRevision } from '../../../packages/domain/src/admin.js';
import { FORM_CATALOG_SECTIONS, FRONTEND_PAGE_MAX_BYTES, FRONTEND_PAGE_VERSION, FRONTEND_SECTIONS, FRONTEND_SECTION_BOUNDS, type FrontendPage, type FrontendPageManifest, type FrontendSection } from '../../../packages/domain/src/frontend-transport.js';
import { baselineRevisionSql } from './corrections.js';
import { HttpError } from './http-error.js';
interface Env {DB:D1Database;ENVIRONMENT:string;GENERATION:string}
type Value=string|number|null;
const stmt=(db:D1Database,sql:string,...values:Value[])=>db.prepare(sql).bind(...values);
const fail=(status:number,code:string):never=>{throw new HttpError(status,code,'The coherent frontend read must be retried before publication.');};
const identifier=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(v);
const revisionSql=`SELECT (SELECT COALESCE(MAX(audit_id),0) FROM audit_events) AS operations,(SELECT COALESCE(MAX(audit_id),0) FROM admin_audit_events) AS administration`;
const contactsFrom=`FROM leadership_contacts c WHERE NOT EXISTS(SELECT 1 FROM legacy_operational_adoption_rows r JOIN legacy_operational_adoptions a ON a.adoption_id=r.adoption_id WHERE r.kind='leadership' AND r.target_id=c.contact_id AND a.state<>'complete')`;
const requestsFrom=`FROM excusal_records r ${excusalScopeJoin} LEFT JOIN audit_events a ON a.command_id=r.last_command_id WHERE r.origin='native' OR EXISTS(SELECT 1 FROM legacy_operational_adoptions l WHERE l.adoption_id=r.legacy_adoption_id AND l.state='complete')`;
const baselineFrom=`FROM legacy_attendance_baselines b JOIN legacy_import_runs i ON i.import_run_id=b.import_run_id AND i.state='complete'`;
const eventRosterFrom=`FROM event_details d CROSS JOIN event_roster_members m ON m.event_id=d.event_id AND m.version=d.version`;
const profileColumns=['last_name','first_name','as_year','rank','role','university','email','phone','dorm','cip_broad_area','cip_code','afsc','home_town','home_state','class_year','date_of_birth','flight_path_status','photo_link'];
const queries:Record<FrontendSection,{select:string;from:string;order:string;limit:number}>={
  people:{select:`d.person_id AS personId,d.version,d.flight_id AS flightId,${profileColumns.map((c,i)=>`d.${c} AS ${DIRECTORY_FIELDS[i]}`).join(',')}`,from:'FROM directory_profiles d',order:'d.person_id',limit:32},
  contacts:{select:'contact_id AS contactId,version,person_id AS personId,last_name AS lastName,first_name AS firstName,rank,role,email,cell_phone AS cellPhone,reports_to AS reportsTo,office_phone AS officePhone,office_location AS officeLocation,active',from:contactsFrom,order:'contact_id',limit:32},
  flights:{select:'u.unit_id AS flightId,u.label,h.squadron_id AS squadronId,u.roster_version AS rosterVersion',from:'FROM organizational_units u LEFT JOIN flight_hierarchy h ON h.unit_id=u.unit_id',order:'u.unit_id',limit:50},
  squadrons:{select:'squadron_id AS squadronId,label',from:'FROM squadrons',order:'squadron_id',limit:20},
  terms:{select:'term_id AS termId,label,sort_order AS sortOrder,is_current AS isCurrent',from:'FROM terms',order:'sort_order,term_id',limit:20},
  events:{select:`e.event_id AS eventId,d.version,d.term_id AS termId,d.event_type AS eventType,d.training_week AS trainingWeek,d.display_order AS displayOrder,e.label,d.column_label AS columnLabel,d.expected_group AS expectedGroup,d.status,d.start_at AS startAt,d.end_at AS endAt,d.location,d.notes,EXISTS(SELECT 1 FROM event_roster_versions v WHERE v.event_id=e.event_id AND v.version=d.version) AS hasRoster`,from:'FROM events e JOIN event_details d ON d.event_id=e.event_id',order:'d.display_order,e.event_id',limit:32},
  // Drive the composite roster index from current event details. The member's
  // foreign key already requires the corresponding version row.
  eventRosters:{select:'m.event_id AS eventId,m.person_id AS personId',from:eventRosterFrom,order:'d.event_id,m.person_id',limit:512},
  eventFlights:{select:'event_id AS eventId,unit_id AS flightId',from:'FROM event_units',order:'event_id,unit_id',limit:512},
  observations:{select:`'observation:'||o.observation_id AS factId,o.person_id AS personId,o.event_id AS eventId,a.audit_id AS 'order',o.code`,from:'FROM attendance_observations o JOIN attendance_reports r ON r.report_id=o.report_id JOIN audit_events a ON a.command_id=r.command_id',order:'o.observation_id',limit:256},
  requests:{select:`r.request_id AS requestId,r.person_id AS personId,r.event_id AS eventId,r.unit_id AS flightId,${excusalScopeSelect},COALESCE(a.audit_id,0) AS 'order',(r.origin='legacy' AND r.last_command_id IS NULL) AS legacyStateOnly,r.status,r.requested_outcome AS requestedOutcome,r.version,r.reason,r.submitted_at AS submittedAt,r.submitted_by AS submittedBy,r.updated_at AS updatedAt,r.decided_at AS decidedAt,r.decided_by AS decidedBy,r.decision_reason AS decisionReason`,from:requestsFrom,order:'r.request_id',limit:32},
  corrections:{select:`'correction:'||c.correction_id AS factId,c.person_id AS personId,c.event_id AS eventId,a.audit_id AS 'order',c.code`,from:'FROM attendance_corrections c JOIN audit_events a ON a.command_id=c.command_id',order:'a.audit_id',limit:256},
  termRosters:{select:'term_id AS termId,person_id AS personId,last_name AS lastName,first_name AS firstName,as_year AS asYear,flight_id AS flightId,flight_path_status AS flightPathStatus,date_of_birth AS dateOfBirth',from:'FROM term_roster_snapshots',order:'term_id,person_id',limit:128},
  legacyBaselines:{select:`b.baseline_id AS baselineId,b.person_id AS personId,b.event_id AS eventId,b.code,${baselineRevisionSql} AS baselineRevision`,from:baselineFrom,order:'b.person_id,b.event_id',limit:256},
};
export const cadetAttendanceFacts = {observations:queries.observations,corrections:queries.corrections,baselines:queries.legacyBaselines};
/** A publication reads one semester. Older evidence remains queryable by an explicit term ID. */
export const scopeCte = `WITH selected_term AS (SELECT term_id FROM terms WHERE term_id=COALESCE(?,(SELECT term_id FROM terms WHERE is_current=1))),
 scoped_events AS (SELECT event_id FROM event_details WHERE term_id IN(SELECT term_id FROM selected_term)),
 scoped_people AS (SELECT p.person_id FROM people p WHERE
 EXISTS(SELECT 1 FROM directory_profiles d WHERE d.person_id=p.person_id AND d.flight_path_status NOT IN ('Inactive','Commissioned','Dropped') AND EXISTS(SELECT 1 FROM terms WHERE is_current=1 AND term_id IN(SELECT term_id FROM selected_term)))
 OR EXISTS(SELECT 1 FROM term_roster_snapshots r WHERE r.person_id=p.person_id AND r.term_id IN(SELECT term_id FROM selected_term))
 OR EXISTS(SELECT 1 FROM event_roster_members m JOIN event_details d ON d.event_id=m.event_id AND d.version=m.version WHERE m.person_id=p.person_id AND m.event_id IN(SELECT event_id FROM scoped_events))
 OR EXISTS(SELECT 1 FROM attendance_observations o WHERE o.person_id=p.person_id AND o.event_id IN(SELECT event_id FROM scoped_events))
 OR EXISTS(SELECT 1 FROM attendance_corrections c WHERE c.person_id=p.person_id AND c.event_id IN(SELECT event_id FROM scoped_events))
 OR EXISTS(SELECT 1 FROM excusal_records r WHERE r.person_id=p.person_id AND r.event_id IN(SELECT event_id FROM scoped_events))
 OR EXISTS(SELECT 1 FROM legacy_attendance_baselines b WHERE b.person_id=p.person_id AND b.event_id IN(SELECT event_id FROM scoped_events))) `;
function scopedQueries():typeof queries {
  const result=Object.fromEntries(Object.entries(queries).map(([key,q])=>[key,{...q}])) as typeof queries;
  result.people.from+=' WHERE d.person_id IN(SELECT person_id FROM scoped_people)';
  result.contacts.from+=' AND ((c.person_id IS NULL AND c.active=1) OR c.person_id IN(SELECT person_id FROM scoped_people))';
  result.terms.from+=' WHERE is_current=1 OR term_id IN(SELECT term_id FROM selected_term)';
  result.events.from+=' WHERE d.term_id=(SELECT term_id FROM selected_term)';
  result.events.order='d.display_order,d.event_id';
  result.eventRosters.from+=' WHERE d.event_id IN(SELECT event_id FROM scoped_events)';
  result.eventFlights.from+=' WHERE event_id IN(SELECT event_id FROM scoped_events)';
  result.observations.from+=' WHERE o.event_id IN(SELECT event_id FROM scoped_events)';
  result.requests.from=`FROM excusal_records r ${excusalScopeJoin} LEFT JOIN audit_events a ON a.command_id=r.last_command_id WHERE (r.origin='native' OR EXISTS(SELECT 1 FROM legacy_operational_adoptions l WHERE l.adoption_id=r.legacy_adoption_id AND l.state='complete')) AND r.event_id IN(SELECT event_id FROM scoped_events)`;
  result.corrections.from+=' WHERE c.event_id IN(SELECT event_id FROM scoped_events)';
  result.termRosters.from+=' WHERE term_id IN(SELECT term_id FROM selected_term)';
  result.legacyBaselines.from+=' WHERE b.event_id IN(SELECT event_id FROM scoped_events)';
  return result;
}
export const semesterQueries=scopedQueries();
export const directoryCatalogQuery=queries.people, leadershipCatalogQuery=queries.contacts;
const catalogs=['term-catalog','directory-catalog','contacts-catalog'];
interface CatalogPage {contractVersion:typeof FRONTEND_PAGE_VERSION;section:'term-catalog'|'directory-catalog'|'contacts-catalog';revision:SnapshotRevision;rows:Record<string,unknown>[];nextOffset:number|null;}
/** Every page uses one D1 transaction for authorization, revision and bounded rows. No provider writes. */
export async function frontendSnapshotPage(env:Env,input:unknown,forEffect=false):Promise<FrontendPage|CatalogPage>{
  if(!input||typeof input!=='object'||Array.isArray(input))fail(400,'INVALID_PAGE_REQUEST');const req=input as Record<string,unknown>;
  const selected=Object.hasOwn(req,'sections');
  const hasAfter=Object.hasOwn(req,'afterBaseline');
  const after=req.afterBaseline as {personId:string;eventId:string}|undefined;
  if(hasAfter && (req.section!=='legacyBaselines'||!Number.isSafeInteger(req.offset)||Number(req.offset)<1||
    !after||typeof after!=='object'||Object.keys(after).sort().join(',')!=='eventId,personId'||!identifier(after.personId)||!identifier(after.eventId)))fail(400,'INVALID_PAGE_REQUEST');
  const rosterKey=req.afterRoster as {personId:string;eventId:string}|undefined;
  const requestKey=req.afterRequestId;
  const cursorKeys=['afterRoster','afterRequestId'].filter(key=>Object.hasOwn(req,key));
  if(cursorKeys.length && (!Number.isSafeInteger(req.offset)||Number(req.offset)<1))fail(400,'INVALID_PAGE_REQUEST');
  if(Object.hasOwn(req,'afterRoster') && (req.section!=='eventRosters'||!rosterKey||typeof rosterKey!=='object'||
    Object.keys(rosterKey).sort().join(',')!=='eventId,personId'||!identifier(rosterKey.personId)||!identifier(rosterKey.eventId)))fail(400,'INVALID_PAGE_REQUEST');
  if(Object.hasOwn(req,'afterRequestId') && (req.section!=='requests'||!identifier(requestKey)))fail(400,'INVALID_PAGE_REQUEST');
  const keys=['environment','generation','principalId','section','offset','revision',...cursorKeys,...(Object.hasOwn(req,'termId')?['termId']:[]),...(selected?['sections']:[]),...(hasAfter?['afterBaseline']:[]),...(forEffect?['workerId','effectId','claimToken']:[])];
  const termId=req.termId??null;if(termId!==null&&!identifier(termId))fail(400,'INVALID_PAGE_REQUEST');
  if(Object.keys(req).length!==keys.length||keys.some(k=>!Object.hasOwn(req,k))||!identifier(req.principalId)||forEffect&&['workerId','effectId','claimToken'].some(k=>!identifier(req[k])))fail(400,'INVALID_PAGE_REQUEST');
  if(req.environment!==env.ENVIRONMENT||req.generation!==Number(env.GENERATION))fail(409,'WRONG_GENERATION');
  const section=req.section;if(typeof section!=='string'||!['manifest','verify',...catalogs,...FRONTEND_SECTIONS].includes(section)||!Number.isSafeInteger(req.offset)||Number(req.offset)<0)fail(400,'INVALID_PAGE_REQUEST');
  if(selected&&((forEffect&&(termId!==null||JSON.stringify(req.sections)!==JSON.stringify(FORM_CATALOG_SECTIONS)))||section!=='manifest'||!Array.isArray(req.sections)||req.sections.length>FRONTEND_SECTIONS.length||new Set(req.sections).size!==req.sections.length||req.sections.some(s=>!FRONTEND_SECTIONS.includes(s as FrontendSection))))fail(400,'INVALID_PAGE_REQUEST');
  const selectedSections=selected?FRONTEND_SECTIONS.filter(s=>(req.sections as unknown[]).includes(s)):FRONTEND_SECTIONS;
  const partial=selectedSections.length!==FRONTEND_SECTIONS.length;
  if(section==='manifest'?req.revision!==null||req.offset!==0:catalogs.includes(String(section))&&req.revision===null?req.offset!==0:!req.revision||typeof req.revision!=='object'||Array.isArray(req.revision)||Object.keys(req.revision).sort().join(',')!=='administration,operations'||Object.values(req.revision).some(v=>!Number.isSafeInteger(v)||Number(v)<0))fail(400,'INVALID_PAGE_REQUEST');
  if(catalogs.includes(String(section))&&(forEffect||termId!==null||Number(req.offset)>1000000)||section==='verify'&&req.offset!==0||!['manifest','verify',...catalogs].includes(String(section))&&Number(req.offset)>FRONTEND_SECTION_BOUNDS[section as FrontendSection])fail(400,'INVALID_PAGE_REQUEST');
  const pin=forEffect?await retainedPublicationPin(String(req.claimToken),String(req.principalId)):undefined;
  if(pin && env.ENVIRONMENT!=='staging')fail(403,'NOT_AUTHORIZED');
  const maintenance=pin?reviewedPublicationGuard(String(req.effectId),String(req.principalId),Number(env.GENERATION),pin):undefined;
  const guard=maintenance?.sql??`EXISTS(SELECT 1 FROM system_control WHERE singleton=1 AND environment=? AND generation=?${forEffect?' AND accepting_commands=1':''}) AND EXISTS(SELECT 1 FROM principals p JOIN ${effectiveAdminGrants} g ON g.principal_id=p.principal_id WHERE p.principal_id=? AND p.active=1 AND g.capability='frontend.read' AND g.scope_kind='wing' AND g.scope_key='*')`;
  const statements=[stmt(env.DB,`SELECT (${guard}) AS allowed,NOT EXISTS(SELECT 1 FROM legacy_import_runs WHERE state<>'complete') AND NOT EXISTS(SELECT 1 FROM legacy_operational_adoptions WHERE state<>'complete') AS ready,(SELECT COUNT(*) FROM event_roster_refresh_work) AS rosterPending`,...(maintenance?.values??[env.ENVIRONMENT,Number(env.GENERATION),String(req.principalId)])),stmt(env.DB,revisionSql)];
  if(forEffect)statements.push(stmt(env.DB,`SELECT effect_id AS effectId,kind,claim_operations_revision AS operationsFloor,claim_administration_revision AS administrationFloor FROM admin_effects WHERE effect_id=? AND worker_id=? AND claim_token=? AND ${pin?reviewedPublicationState:"state='leased'"} AND lease_expires_at>?`,String(req.effectId),String(req.workerId),String(req.claimToken),new Date().toISOString()));
  const scopeIndex=statements.length;statements.push(stmt(env.DB,`SELECT (SELECT COUNT(*) FROM terms WHERE is_current=1) AS currentCount,(SELECT term_id FROM terms WHERE is_current=1) AS currentTermId,(SELECT term_id FROM terms WHERE term_id=COALESCE(?,(SELECT term_id FROM terms WHERE is_current=1))) AS termId`,termId as string|null));
  const resultIndex=statements.length;
  if(section==='manifest' && !partial){
    // D1 executes every statement in a batch before JS sees the guard result.
    // Reject an unavailable capture before scheduling its whole-semester counts.
    // Keep these same statements in the data batch to catch a concurrent change.
    const checks=await env.DB.batch<Record<string,unknown>>(statements);
    const flags=checks[0].results[0];
    if(flags?.allowed!==1)fail(403,'NOT_AUTHORIZED');
    if(flags.ready!==1)fail(409,'SNAPSHOT_IMPORT_ACTIVE');
    if(Number(flags.rosterPending))fail(409,'EVENT_ROSTERS_PENDING');
    if(checks[scopeIndex].results[0]?.currentCount!==1 || !checks[scopeIndex].results[0]?.termId)fail(409,'TERM_SCOPE_UNAVAILABLE');
    if(forEffect && !checks[2].results[0])fail(409,'LEASE_CONFLICT');
  }
  if(section==='manifest'){
    // Counts for people and contacts use the same potentially expensive semester membership.
    const countScope=scopeCte.replace('scoped_people AS (','scoped_people AS MATERIALIZED (');
    if(selectedSections.length)statements.push(stmt(env.DB,`${countScope} SELECT ${selectedSections.map(s=>`(SELECT COUNT(*) ${s==='legacyBaselines' ? 'FROM legacy_attendance_baselines WHERE event_id IN(SELECT event_id FROM scoped_events)' : semesterQueries[s].from}) AS ${s}`).join(',')}`,termId as string|null));
    if(!partial){
      statements.push(stmt(env.DB,`${scopeCte} SELECT (SELECT COUNT(*) FROM scoped_people p WHERE NOT EXISTS(SELECT 1 FROM directory_profiles d WHERE d.person_id=p.person_id)) AS peopleMissingProfiles,(SELECT COUNT(*) FROM events e WHERE e.active=1 AND NOT EXISTS(SELECT 1 FROM event_details d WHERE d.event_id=e.event_id)) AS eventsMissingDetails`,termId as string|null));
      statements.push(stmt(env.DB,"SELECT term_id AS termId,label,sort_order AS sortOrder FROM terms WHERE sort_order<(SELECT sort_order FROM terms WHERE is_current=1) ORDER BY sort_order DESC,term_id LIMIT 2"));
    }
  }else if(section==='term-catalog'){statements.push(stmt(env.DB,'SELECT term_id AS termId,label,sort_order AS sortOrder,is_current AS isCurrent FROM terms ORDER BY sort_order DESC,term_id LIMIT 33 OFFSET ?',Number(req.offset)));}
  else if(section==='directory-catalog'||section==='contacts-catalog'){const q=queries[section==='directory-catalog'?'people':'contacts'];statements.push(stmt(env.DB,`SELECT ${q.select} ${q.from} ORDER BY ${q.order} LIMIT 33 OFFSET ?`,Number(req.offset)));}
  else if(section==='legacyBaselines'){
    // Keep the person/event unique index in output order. Unary + prevents SQLite from
    // choosing the event-first index and sorting the whole semester for each page.
    const q=queries.legacyBaselines;
    const seek=after?' AND (b.person_id,b.event_id)>(?,?)':'';
    const args=after?[after.personId,after.eventId,q.limit+1]:[q.limit+1,Number(req.offset)];
    statements.push(stmt(env.DB,`${scopeCte} SELECT ${q.select} ${q.from}
      WHERE EXISTS(SELECT 1 FROM scoped_events e JOIN legacy_attendance_baselines check_row ON check_row.event_id=e.event_id)
      AND +b.event_id IN(SELECT event_id FROM scoped_events)${seek}
      ORDER BY ${q.order} LIMIT ?${after?'':' OFFSET ?'}`,termId as string|null,...args));
  }
  else if(section==='eventRosters' && rosterKey){
    const q=semesterQueries.eventRosters;
    statements.push(stmt(env.DB,`${scopeCte} SELECT ${q.select} ${q.from}
      AND d.event_id>=? AND m.person_id>=CASE WHEN d.event_id=? THEN ? ELSE '' END
      AND (d.event_id,m.person_id)>(?,?) ORDER BY ${q.order} LIMIT ?`,
      termId as string|null,rosterKey.eventId,rosterKey.eventId,rosterKey.personId,rosterKey.eventId,rosterKey.personId,q.limit+1));
  }
  else if(section==='requests'){
    // Seek in publication order. Join scope and audit metadata only for the
    // visible page. The event-first existence probe skips empty semesters.
    const q=queries.requests;
    // Explicit historical captures can be sparse among many semesters.
    // Let SQLite drive those pages from the semester's event index.
    const eventColumn=termId===null?'+r.event_id':'r.event_id';
    const seek=typeof requestKey==='string'?'AND r.request_id>?':'';
    const args=typeof requestKey==='string'?[requestKey,q.limit+1]:[q.limit+1,Number(req.offset)];
    statements.push(stmt(env.DB,`${scopeCte}, page_requests AS MATERIALIZED (
      SELECT r.request_id FROM excusal_records r
      WHERE EXISTS(SELECT 1 FROM scoped_events e JOIN excusal_records hit ON hit.event_id=e.event_id)
      AND ${eventColumn} IN(SELECT event_id FROM scoped_events)
      AND (r.origin='native' OR EXISTS(SELECT 1 FROM legacy_operational_adoptions l WHERE l.adoption_id=r.legacy_adoption_id AND l.state='complete'))
      ${seek} ORDER BY r.request_id LIMIT ?${seek?'':' OFFSET ?'})
      SELECT ${q.select} FROM page_requests page JOIN excusal_records r ON r.request_id=page.request_id
      ${excusalScopeJoin} LEFT JOIN audit_events a ON a.command_id=r.last_command_id ORDER BY r.request_id`,
      termId as string|null,...args));
  }
  else if(section!=='verify'){const q=semesterQueries[section as FrontendSection];statements.push(stmt(env.DB,`${scopeCte} SELECT ${q.select} ${q.from} ORDER BY ${q.order} LIMIT ? OFFSET ?`,termId as string|null,q.limit+1,Number(req.offset)));}
  const results=await env.DB.batch<Record<string,unknown>>(statements);
  if(results[0].results[0]?.allowed!==1)fail(403,'NOT_AUTHORIZED');if(results[0].results[0]?.ready!==1)fail(409,'SNAPSHOT_IMPORT_ACTIVE');if(Number(results[0].results[0]?.rosterPending)>0)fail(409,'EVENT_ROSTERS_PENDING');
  const revision=results[1].results[0] as unknown as SnapshotRevision,expected=req.revision as SnapshotRevision|null;
  if(expected&&(expected.operations!==revision.operations||expected.administration!==revision.administration))fail(409,'SNAPSHOT_CHANGED');
  const rawScope=results[scopeIndex].results[0];if(rawScope.currentCount!==1||!rawScope.termId)fail(409,'TERM_SCOPE_UNAVAILABLE');
  const scope={termId:String(rawScope.termId),currentTermId:String(rawScope.currentTermId)};
  let effect:FrontendPageManifest['effect'];
  if(forEffect){const lease=results[2].results[0];if(!lease)fail(409,'LEASE_CONFLICT');if(lease.kind==='frontend.refresh'&&(lease.operationsFloor===null||lease.administrationFloor===null||revision.operations<Number(lease.operationsFloor)||revision.administration<Number(lease.administrationFloor)))fail(409,'SNAPSHOT_BEHIND_CLAIM');effect={effectId:String(lease.effectId),kind:String(lease.kind)};if(termId!==null)fail(400,'HISTORICAL_EFFECT_SCOPE_FORBIDDEN');}
  if(selected&&forEffect&&effect?.kind!=='forms.refresh')fail(409,'LEASE_CONFLICT');
  if(section==='manifest'){
    const counts=results[resultIndex]?.results[0]??{};
    const sections=selectedSections.map(section=>({section,count:Number(counts[section])}));if(sections.some(s=>s.count>FRONTEND_SECTION_BOUNDS[s.section]))fail(409,'SNAPSHOT_TOO_LARGE');
    if(partial)return {contractVersion:FRONTEND_PAGE_VERSION,section:'manifest',environment:req.environment as Environment,generation:Number(req.generation),revision,scope,sections,diagnostics:[],partial:true,...(effect?{effect}:{})};
    const diagnostics=results[resultIndex+1].results[0];
    return {contractVersion:FRONTEND_PAGE_VERSION,section:'manifest',environment:req.environment as Environment,generation:Number(req.generation),revision,scope,previousTerms:results[resultIndex+2].results as unknown as NonNullable<FrontendPageManifest['previousTerms']>,sections,diagnostics:[{code:'PEOPLE_MISSING_PROFILES',count:Number(diagnostics.peopleMissingProfiles)},{code:'EVENTS_MISSING_DETAILS',count:Number(diagnostics.eventsMissingDetails)}].filter(d=>d.count>0),...(effect?{effect}:{})};
  }
  if(catalogs.includes(String(section))){
    const source=results[resultIndex].results,rows:Record<string,unknown>[]=[];let usedBytes=1000;
    for(const record of source.slice(0,32)){
      const row=section==='directory-catalog'?{...record,active:operationallyActive(record as unknown as DirectoryRecord)}:section==='contacts-catalog'?{...record,active:!!record.active}:{...record,isCurrent:!!record.isCurrent};
      const size=new TextEncoder().encode(JSON.stringify(row)).length+1;
      if(usedBytes+size>FRONTEND_PAGE_MAX_BYTES){if(!rows.length)fail(409,'SNAPSHOT_ROW_TOO_LARGE');break;}
      usedBytes+=size;rows.push(row);
    }
    return {contractVersion:FRONTEND_PAGE_VERSION,section:section as CatalogPage['section'],revision,rows,nextOffset:source.length>rows.length?Number(req.offset)+rows.length:null};
  }
  if(section==='verify')return {contractVersion:FRONTEND_PAGE_VERSION,section:'verify',revision,scope,verified:true,...(effect?{effect}:{})};
  const q=semesterQueries[section as FrontendSection],sourceRows=results[resultIndex].results;let bytes=1000;const rows:Record<string,unknown>[]=[];
  for(const source of sourceRows.slice(0,q.limit)){
    const row=section==='people'?{...source,virtualContactId:`cadet:${Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(String(source.personId)))),b=>b.toString(16).padStart(2,'0')).join('')}`}:source;
    const size=new TextEncoder().encode(JSON.stringify(row)).length+1;if(bytes+size>FRONTEND_PAGE_MAX_BYTES){if(!rows.length)fail(409,'SNAPSHOT_ROW_TOO_LARGE');break;}bytes+=size;rows.push(row);
  }
  const last=rows.at(-1);
  const nextBaselineKey=section==='legacyBaselines'&&sourceRows.length>rows.length&&last&&identifier(last.personId)&&identifier(last.eventId)
    ? {personId:last.personId,eventId:last.eventId}:undefined;
  const more=sourceRows.length>rows.length;
  const nextRosterKey=section==='eventRosters'&&more&&last&&identifier(last.personId)&&identifier(last.eventId)
    ? {personId:last.personId,eventId:last.eventId}:undefined;
  const nextRequestId=section==='requests'&&more&&last&&identifier(last.requestId)?last.requestId:undefined;
  return {...(nextRequestId?{nextRequestId}:{}),...(nextRosterKey?{nextRosterKey}:{}),...(nextBaselineKey?{nextBaselineKey}:{}),contractVersion:FRONTEND_PAGE_VERSION,section:section as FrontendSection,scope,offset:Number(req.offset),nextOffset:sourceRows.length>rows.length?Number(req.offset)+rows.length:null,revision,rows};
}
