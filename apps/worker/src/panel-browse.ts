import {overviewRoster} from "../../../packages/domain/src/frontend-reporting.js";
import {DIRECTORY_FIELDS} from "../../../packages/domain/src/admin.js";
import type {WingTableCache} from './panel-cache.js';
// Read models for the browser. Commands and native publication retain their own contracts.
import {panelContextFromRows,readPanelContext, authorityStatements, panelSectionQueries, scopedPanelSource} from './panel-read.js';
import {scopeCte, semesterQueries, directoryCatalogQuery, leadershipCatalogQuery} from './frontend-transport.js';
import {baselineRevisionSql} from './corrections.js';
import {HttpError} from './http-error.js';
import {explicitWingAdministratorSql} from './permission-grants.js';
import {excusalDecisionRowPermission} from './excusal-scope.js';
type Env = {DB:D1Database;ENVIRONMENT:string;GENERATION:string};
type Query = {select:string;from:string;order:string};
export const profiles = ['cadets','cadet-details','leadership','attendance','excusals','overview','semester','diagnostics','view-as-people','event-editor','event-list','directory-editor'] as const;
export type Profile = typeof profiles[number];
const error = (code:string,status=409) => new HttpError(status,code,'Reload the page to read current records.');

export async function browsePanel(env:Env, identity:{environment:string;generation:number;principalId:string}, profile:Profile, wingCache?:WingTableCache, recordId?:string) {
  if (!profiles.includes(profile)) throw error('INVALID_PANEL_REQUEST',400);
  if (env.ENVIRONMENT!==identity.environment || Number(env.GENERATION)!==identity.generation) throw error('WRONG_GENERATION');
  if(profile==='view-as-people'){
    const result=await env.DB.batch<Record<string,unknown>>([...authorityStatements(env,identity.principalId),
      env.DB.prepare("SELECT entries FROM cadet_attendance_index WHERE kind='directory_profiles' AND bucket='*'")]);
    const {access,control,revision}=await panelContextFromRows(result.slice(0,-1).map(r=>r.results),identity.principalId);
    if(!access.capabilities.fullSnapshot)throw error('NOT_AUTHORIZED',403);
    const people=Object.values(JSON.parse(String(result.at(-1)?.results[0]?.entries ?? '{}'))) as string[][];
    people.sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
    if(people.length>2000 || JSON.stringify(people).length>900000)throw error('BROWSE_TOO_LARGE');
    return {profile,scope:{termId:String(control.termId),currentTermId:String(control.termId)},revision,tables:{people:JSON.stringify(people)} as Record<string,string|number|null>};
  }
  if(profile==='directory-editor'){

    // Evaluate authorization and the primary-key lookup in one D1 transaction.
    const q=directoryCatalogQuery;
    const result=await env.DB.batch<Record<string,unknown>>([
      ...authorityStatements(env,identity.principalId),
      env.DB.prepare('SELECT '+q.select+' '+q.from+' WHERE d.person_id=?').bind(recordId ?? null),
      env.DB.prepare(`SELECT a.email, a.evidence, p.active FROM principals p
        LEFT JOIN principal_accounts a USING(principal_id)
        WHERE p.person_id=? AND (${explicitWingAdministratorSql('?')})
        ORDER BY p.principal_id LIMIT 6`).bind(recordId ?? null, identity.principalId),
      env.DB.prepare(`SELECT (${explicitWingAdministratorSql('?')}) AS allowed`).bind(identity.principalId),
    ]);
    const {access,control,revision}=await panelContextFromRows(result.slice(0,-3).map(r=>r.results),identity.principalId);
    if(!access.capabilities.fullSnapshot) throw error('NOT_AUTHORIZED',403);
    if(!recordId) throw error('INVALID_PANEL_REQUEST',400);
    const fields=['personId','version','flightId',...DIRECTORY_FIELDS];
    const people=JSON.stringify(result.at(-3)!.results.map(row=>fields.map(field=>row[field])));
    const bindings=result.at(-1)?.results[0]?.allowed === 1 ? JSON.stringify(result.at(-2)?.results ?? []) : null;
    return {profile,scope:{termId:String(control.termId),currentTermId:String(control.termId)},revision,tables:{people,bindings} as Record<string,string|number|null>};
  }
  const authority = await readPanelContext(env,identity.principalId);
  const {first,access,control,revision} = authority;
  const wing = access.capabilities.fullSnapshot;
  if (!wing && profile !== 'attendance' && profile !== 'excusals') throw error('NOT_AUTHORIZED',403);
  const source = wing ? {cte:scopeCte,bind:[null]} : scopedPanelSource(identity.principalId,access.flightIds,'browse',authority.squadronCommander);
  const q = wing ? semesterQueries : panelSectionQueries();
  const people = wing ? directoryCatalogQuery : q.people;
  const limits:Record<string,number>={people:2000,contacts:2000,birthdays:2000,flights:50,squadrons:20,terms:20,events:200,eventFlights:10000,eligible:100000,baselines:25000,observations:10000,corrections:10000,requests:5000};
  const selects:string[]=[];
  // Aggregate in SQLite. Large roster/fact sections use small numeric event and person
  // references; JSON parsing and reporting work belongs to the browser.
  function table(name:string, query:Query, fields:string, where='') {
    const sql = `SELECT '${name}' AS name, CASE WHEN COUNT(*)<= `+limits[name]+
      ' AND COALESCE(SUM(length(CAST(item AS BLOB))),0)<=900000 THEN json_group_array(json(item)) END AS payload FROM ('+
      'SELECT json_array('+fields+') AS item FROM (SELECT '+query.select+' '+query.from+' ORDER BY '+query.order+') x '+where+
      ' LIMIT '+(limits[name]+1)+')';
    selects.push(sql);
  }
  // One dictionary per statement avoids two index probes per attendance cell.
  // Leave the direct indexed path for the small list and excusal profiles.
  function reference(table:'people'|'events',column:'person_id'|'event_id',field:'personId'|'eventId') {
    const lookup = `(SELECT rowid FROM ${table} WHERE ${column}=x.${field})`;
    if (profile!=='attendance') return lookup;
    const dictionary = `(SELECT json_group_object(${column},rowid) FROM ${table})`;
    return `coalesce(json_extract(${dictionary}, '$.'||json_quote(x.${field})),${lookup})`;
  }
  const personRef=reference('people','person_id','personId');
  const eventRef=reference('events','event_id','eventId');
  const activeEvents="eventId IN (SELECT event_id FROM event_details WHERE term_id=(SELECT term_id FROM terms WHERE is_current=1) AND status='active')";
  const activePeople="flightPathStatus NOT IN ('Inactive','Commissioned','Dropped')";
  if(profile==='event-list'){
    table('terms',q.terms,'termId,label,sortOrder,isCurrent');
    table('events',q.events,'eventId,termId,eventType,displayOrder,label,status,startAt,endAt,location,notes');
  } else if(profile==='event-editor'){
    table('people',people,'personId,lastName,firstName,asYear,classYear,flightId,flightPathStatus','WHERE '+activePeople);
    table('flights',q.flights,'flightId,label');
    table('terms',q.terms,'termId,label,sortOrder,isCurrent');
    table('events',q.events,'eventId,version,termId,eventType,trainingWeek,displayOrder,label,columnLabel,expectedGroup,status,startAt,endAt,location,notes,hasRoster');
    table('eventFlights',semesterQueries.eventFlights,'eventId,flightId',recordId?'WHERE eventId=?2':'');
    table('eligible',semesterQueries.eventRosters,'eventId,personId',recordId?'WHERE eventId=?2':'');
  } else if(profile==='cadets'||profile==='cadet-details'||profile==='leadership') {
    const identityFields='personId,version,flightId,lastName,firstName,rank,asYear,flightPathStatus,';
    const fields=profile==='leadership'
      ? 'COALESCE((SELECT c.email FROM directory_contact_emails c WHERE c.person_id=x.personId),x.email),role,phone'
      : 'email,role,afsc,university,classYear,cipCode,cipBroadArea,'+
        (profile==='cadet-details' ? 'phone,dorm,homeTown,homeState,dateOfBirth,photoLink' : 'photoLink');
    table('people',people,identityFields+fields);
    table('flights',q.flights,'flightId,label,squadronId');
    table('squadrons',q.squadrons,'squadronId,label');
    if(profile==='leadership'){
      table('contacts',leadershipCatalogQuery,'contactId,version,personId,lastName,firstName,rank,role,email,officeLocation,active,reportsTo,officePhone,cellPhone');
    }
  } else if(profile==='diagnostics') {
    const counts:Record<string,string>={
      PEOPLE_MISSING_PROFILES:"SELECT count(*) FROM people p WHERE NOT EXISTS(SELECT 1 FROM directory_profiles d WHERE d.person_id=p.person_id) AND EXISTS(SELECT 1 FROM scoped_people sp WHERE sp.person_id=p.person_id)",
      EVENTS_MISSING_DETAILS:"SELECT count(*) FROM events e WHERE e.active=1 AND NOT EXISTS(SELECT 1 FROM event_details d WHERE d.event_id=e.event_id)",
      FLIGHTS_MISSING_SQUADRON:"SELECT count(*) FROM (SELECT "+q.flights.select+" "+q.flights.from+") WHERE squadronId IS NULL",
      EVENTS_MISSING_ROSTER:"SELECT count(*) FROM (SELECT "+q.events.select+" "+q.events.from+") WHERE hasRoster=0",
    };
    for(const [code,sql] of Object.entries(counts)) selects.push("SELECT '"+code+"' AS name, ("+sql+") AS payload");
  } else if(profile==='semester') {
    table('people',directoryCatalogQuery,'personId,version,firstName,lastName,rank,asYear,role,flightId,flightPathStatus');
    table('terms',q.terms,'termId,label,sortOrder,isCurrent');
    table('flights',q.flights,'flightId,label,squadronId');
    table('squadrons',q.squadrons,'squadronId,label');
    table('events',q.events,'termId,eventType,trainingWeek,status,startAt,endAt');
  } else if(profile==='overview') {
    const count=(name:string, query:Query, where:string)=>{
      selects.push(`SELECT '${name}' AS name, count(*) AS payload FROM (SELECT `+query.select+' '+query.from+') WHERE '+where);
    };
    selects.push("SELECT 'rosterGroups' AS name,json_group_array(json_array(asYear,university,n)) AS payload FROM ("+
      "SELECT asYear,university,count(*) AS n FROM (SELECT "+people.select+" "+people.from+") WHERE "+activePeople+" GROUP BY asYear,university)");
    count('activeEvents',q.events,"status='active'");
    count('pending',q.requests,"status='Submitted' AND "+activeEvents);
    table('terms',q.terms,'termId,label');
    table('flights',q.flights,'flightId,label,squadronId');
    table('squadrons',q.squadrons,'squadronId,label');
    table('birthdays',people,"firstName,lastName,substr(dateOfBirth,6,5),flightId",'WHERE '+activePeople+' AND dateOfBirth IS NOT NULL');
  } else {
    table('flights',q.flights,'flightId,label,squadronId');
    table('terms',q.terms,'termId,label,sortOrder,isCurrent');
    table('people',people,personRef+',personId,lastName,firstName,asYear,flightId,flightPathStatus');
    table('events',q.events,eventRef+',eventId,termId,label,columnLabel,eventType,status,trainingWeek,displayOrder,hasRoster,version'+(profile==='excusals'?',startAt':''));
    if(profile==='excusals') {
      const decision = authority.wingDecision ? '1' : excusalDecisionRowPermission(identity.principalId, '?2').sql;
      const requests = wing ? { ...q.requests, select: q.requests.select + ',NULL AS personDisplayName,' + decision + ' AS canDecide' } : q.requests;
      table('requests',requests,"requestId,personId,eventId,flightId,status,requestedOutcome,reason,version,personDisplayName,canDecide,submittedAt,capturedSquadronLabel,capturedFlightLabel,decisionReason",'WHERE '+activeEvents);
    } else {
      table('squadrons',q.squadrons,'squadronId,label');
      const visiblePeople = wing ? '' : ' AND person_id IN(SELECT person_id FROM scoped_people)';
      // Drive the versioned roster by event; its composite FK already requires
      // a matching roster version. Only current event versions are visible.
      table('eligible',{
        select:'d.event_id AS eventId,m.person_id AS personId',
        from:'FROM event_details d CROSS JOIN event_roster_members m ON m.event_id=d.event_id AND m.version=d.version WHERE d.event_id IN(SELECT event_id FROM scoped_events)'+visiblePeople,
        order:'d.event_id,m.person_id',
      },eventRef+','+personRef);
      table('baselines',{
        select:`b.person_id AS personId,b.event_id AS eventId,b.code,json_extract((SELECT json_group_object(i.import_run_id,${baselineRevisionSql}) FROM legacy_import_runs i WHERE i.state='complete'),'$.'||json_quote(b.import_run_id)) AS baselineRevision`,
        from:"FROM legacy_attendance_baselines b WHERE b.import_run_id IN(SELECT import_run_id FROM legacy_import_runs WHERE state='complete') AND b.event_id IN(SELECT event_id FROM scoped_events)"+visiblePeople,
        // Match the event/person index. Consumers resolve these facts by pair.
        order:wing ? 'b.event_id,b.person_id' : 'b.person_id,b.event_id',
      },personRef+','+eventRef+',code,baselineRevision');
      for (const section of ['observations','corrections'] as const)
        table(section,q[section],personRef+','+eventRef+',factId,"order",code');
      table('requests',q.requests,'requestId,'+personRef+','+eventRef+',"order",status,requestedOutcome,legacyStateOnly');
    }
  }
  const fence=authorityStatements(env,identity.principalId);
  // Each compound query lets scoped views reuse materialized Flight membership,
  // visible requests and event scope across tables within the authorization fence.
  const payload:D1PreparedStatement[]=[];
  const secondaryBinding = wing && profile === 'excusals' ? identity.principalId : recordId;
  for(let start=0; start<selects.length; start+=5) {
    const sql=source.cte+selects.slice(start,start+5).join(' UNION ALL ');
    payload.push(env.DB.prepare(sql).bind(...source.bind,...(secondaryBinding && sql.includes('?2') ? [secondaryBinding] : [])));
  }
  const load = async () => {
    const results=await env.DB.batch<Record<string,unknown>>([...fence,...payload]);
    if (JSON.stringify(first)!==JSON.stringify(results.slice(0,fence.length).map(r=>r.results))) throw error('SNAPSHOT_CHANGED');
    const tables=Object.fromEntries(results.slice(fence.length).flatMap(r=>r.results).map(r=>[String(r.name),r.payload as string|number|null]));
    if (Object.values(tables).some(s=>s===null) || Object.values(tables).reduce<number>((n,s)=>n+String(s).length,0)>900000) throw error('BROWSE_TOO_LARGE');
    if (profile === 'overview') {
      Object.assign(tables, overviewRoster(JSON.parse(String(tables.rosterGroups))));
      delete tables.rosterGroups;
    }
    return tables;
  };
  const tables = wing && (profile === 'attendance' || profile === 'semester' || profile === 'leadership') && wingCache ? await wingCache({profile,termId:String(control.termId),principalId:identity.principalId,revision,authority},load) : await load();
  return {profile,scope:{termId:control.termId,currentTermId:control.termId},revision,tables};
}
