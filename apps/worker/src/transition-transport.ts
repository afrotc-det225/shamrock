import { type Environment } from '../../../packages/domain/src/environment.js';
import {parseTransitionPlan,prepareTransitionRoster,prepareTransitionWeek} from '../../../packages/domain/src/transitions.js';
import { operationallyActive,type FrontendSnapshot } from '../../../packages/domain/src/admin.js';
import { FRONTEND_SECTIONS,type FrontendDataPage,type FrontendPageManifest,type FrontendVerifyPage } from '../../../packages/domain/src/frontend-transport.js';
import { TRANSITION_SNAPSHOT_PAGE_VERSION,type TransitionSnapshotDescriptor } from '../../../packages/domain/src/transition-transport.js';
import { frontendSnapshotPage } from './frontend-transport.js';
import { parseTransitionCommand,transitionAuthority,type TransitionEnv,type TransitionCommand } from './transitions.js';
import { HttpError } from './http-error.js';
type Value=string|number|null;
const stmt=(db:D1Database,sql:string,...values:Value[])=>db.prepare(sql).bind(...values);
const hash=async(text:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),b=>b.toString(16).padStart(2,'0')).join('');
const messages: Record<string,string> = {
  NOT_AUTHORIZED: 'Semester preparation requires full SHAMROCK administrator access or semester authority.',
  TRANSITION_CATALOG_INCOMPLETE: 'Resolve missing Directory profiles or event details before preparing this semester.',
  TRANSITION_CAPTURE_CAPACITY: 'The semester archive exceeds the capture limit. Contact the system maintainer.',
  TRANSITION_CAPTURE_CORRUPT: 'The archived data could not be verified. Contact the system maintainer.',
  TRANSITION_CAPTURE_REQUIRED: 'Finish capturing the current semester before submitting the plan.',
  COMMAND_ID_CONFLICT: 'This review is no longer current. Review the plan again.',
  INVALID_TRANSITION: 'Check the semester dates and roster, then review the plan again.',
  LEASE_CONFLICT: 'Renew the archive claim before continuing.',
};
function fail(code='TRANSITION_CAPTURE_CONFLICT',status=409):never {
  throw new HttpError(status,code,messages[code] || 'The semester or source records changed. Check semester progress before reviewing a new plan.');
}
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(v);
interface Preparation {command_id:string;payload_hash:string;actor_id:string;environment:string;generation:number;source_kind:string;source_resource:string;plan_json:string;event_week:number;state:string;manifest_json:string;next_section:number;next_offset:number;page_count:number;total_bytes:number;descriptor_json:string|null;descriptor_hash:string|null;}
function sourceAuth(env:TransitionEnv,principalId:string,kind:string,resource:string){const auth=transitionAuthority(env,principalId,true,true);auth.sql+=' AND EXISTS(SELECT 1 FROM adapter_sources WHERE source_kind=? AND resource_key=? AND active=1)';auth.values.push(kind,resource);return auth;}
const revisionGuard=`(SELECT COALESCE(MAX(audit_id),0) FROM audit_events)=? AND (SELECT COALESCE(MAX(audit_id),0) FROM admin_audit_events)=? AND NOT EXISTS(SELECT 1 FROM legacy_import_runs WHERE state<>'complete') AND NOT EXISTS(SELECT 1 FROM legacy_operational_adoptions WHERE state<>'complete')`;
const progress=(row:Preparation)=>({preparation:{commandId:row.command_id,state:row.state,sequence:row.page_count+row.event_week}});
/** Creates a private capture journal, not an accepted operational transition or a notification. */
export async function beginTransitionPreparation(env:TransitionEnv,input:unknown):Promise<unknown>{
  const c=parseTransitionCommand(input,env);if(c.operation!=='transition.prepare'||!c.plan)fail('INVALID_TRANSITION',400);const digest=await hash(JSON.stringify(input)),auth=sourceAuth(env,c.actor.principalId,c.source.kind,c.source.resourceKey);
  const reads=await env.DB.batch<Record<string,unknown>>([stmt(env.DB,`SELECT (${auth.sql}) AS allowed`,...auth.values),stmt(env.DB,'SELECT * FROM transition_snapshot_preparations WHERE command_id=?',c.commandId),stmt(env.DB,'SELECT payload_hash,actor_id,receipt_json FROM admin_commands WHERE command_id=?',c.commandId)]);
  if(reads[0].results[0]?.allowed!==1)fail('NOT_AUTHORIZED',403);const prior=reads[2].results[0];if(prior){if(prior.payload_hash!==digest||prior.actor_id!==c.actor.principalId)fail('COMMAND_ID_CONFLICT');return {committed:true,receipt:JSON.parse(String(prior.receipt_json))};}
  const old=reads[1].results[0] as unknown as Preparation|undefined;if(old){if(old.payload_hash!==digest||old.actor_id!==c.actor.principalId||old.state==='abandoned')fail('COMMAND_ID_CONFLICT');return progress(old);}
  const manifest=await frontendSnapshotPage(env,{environment:env.ENVIRONMENT,generation:Number(env.GENERATION),principalId:c.actor.principalId,section:'manifest',offset:0,revision:null}) as FrontendPageManifest;
  if(manifest.diagnostics.length)fail('TRANSITION_CATALOG_INCOMPLETE');const now=new Date().toISOString();
  try{await env.DB.batch([stmt(env.DB,`INSERT INTO command_assertions VALUES(?,(${auth.sql}) AND ${revisionGuard} AND NOT EXISTS(SELECT 1 FROM command_registry WHERE command_id=?) AND (SELECT COUNT(*) FROM transition_snapshot_preparations)<32 AND (SELECT COUNT(*) FROM transition_snapshot_preparations WHERE actor_id=? AND state IN ('capturing','complete'))<4 AND NOT EXISTS(SELECT 1 FROM term_transitions WHERE state NOT IN ('complete','cancelled')))`,c.commandId,...auth.values,manifest.revision.operations,manifest.revision.administration,c.commandId,c.actor.principalId),stmt(env.DB,`INSERT INTO transition_snapshot_preparations VALUES(?,?,?,?,?, ?,?,?,0,'capturing',?,0,0,0,0,NULL,NULL,?,?)`,c.commandId,digest,c.actor.principalId,env.ENVIRONMENT,Number(env.GENERATION),c.source.kind,c.source.resourceKey,JSON.stringify(c.plan),JSON.stringify(manifest),now,now),stmt(env.DB,'DELETE FROM command_assertions WHERE command_id=?',c.commandId)]);}catch{return fail();}
  return {preparation:{commandId:c.commandId,state:'capturing',sequence:0}};
}
/** One source page per call; a crash can replay only the identical journal position. */
export async function stepTransitionPreparation(env:TransitionEnv,input:unknown):Promise<unknown>{
  if(!input||typeof input!=='object'||Array.isArray(input))fail('INVALID_TRANSITION',400);const r=input as Record<string,unknown>;if(Object.keys(r).sort().join(',')!=='commandId,environment,expectedSequence,generation,principalId'||!id(r.commandId)||!id(r.principalId)||r.environment!==env.ENVIRONMENT||r.generation!==Number(env.GENERATION)||!Number.isSafeInteger(r.expectedSequence)||Number(r.expectedSequence)<0||Number(r.expectedSequence)>532)fail('INVALID_TRANSITION',400);
  const row=await stmt(env.DB,'SELECT * FROM transition_snapshot_preparations WHERE command_id=?',String(r.commandId)).first<Preparation>();if(!row||row.actor_id!==r.principalId||row.environment!==env.ENVIRONMENT||row.generation!==Number(env.GENERATION)||row.state==='abandoned')fail();const auth=sourceAuth(env,row.actor_id,row.source_kind,row.source_resource);
  if((await stmt(env.DB,`SELECT (${auth.sql}) AS allowed`,...auth.values).first<{allowed:number}>())?.allowed!==1)fail('NOT_AUTHORIZED',403);
  if(Number(r.expectedSequence)>row.page_count+row.event_week)fail();if(row.state==='complete'||row.state==='consumed')return progress(row);
  const manifest=JSON.parse(row.manifest_json) as FrontendPageManifest,identity={environment:env.ENVIRONMENT,generation:Number(env.GENERATION),principalId:row.actor_id,revision:manifest.revision};
  if(Number(r.expectedSequence)<row.page_count+row.event_week){await frontendSnapshotPage(env,{...identity,section:'verify',offset:0});return progress(row);}
  const now=new Date().toISOString(),assertion=crypto.randomUUID();
  if(row.next_section===FRONTEND_SECTIONS.length){
    const verify=await frontendSnapshotPage(env,{...identity,section:'verify',offset:0}) as FrontendVerifyPage;
    const plan=parseTransitionPlan(JSON.parse(row.plan_json));
    if(row.event_week<plan.schedule.weeks){
      const captured=await readFrozenTransitionCatalog(env,row.command_id,true),roster=prepareTransitionRoster(plan,captured.snapshot);
      const events=await Promise.all(prepareTransitionWeek(plan,roster,row.event_week).map(async event=>({...event,commandId:'transition-event-'+await hash(JSON.stringify([row.command_id,event.eventId]))}))),serialized=JSON.stringify(events),digest=await hash(serialized);
      if(new TextEncoder().encode(serialized).length>256000)fail('TRANSITION_CAPTURE_CAPACITY');
      try{await env.DB.batch([stmt(env.DB,`INSERT INTO command_assertions VALUES(?,(${auth.sql}) AND ${revisionGuard} AND EXISTS(SELECT 1 FROM transition_snapshot_preparations WHERE command_id=? AND state='capturing' AND page_count=? AND event_week=?))`,assertion,...auth.values,manifest.revision.operations,manifest.revision.administration,row.command_id,row.page_count,row.event_week),stmt(env.DB,'INSERT INTO transition_prepared_event_pages VALUES(?,?,?,?)',row.command_id,row.event_week,serialized,digest),stmt(env.DB,'UPDATE transition_snapshot_preparations SET event_week=event_week+1,updated_at=? WHERE command_id=?',now,row.command_id),stmt(env.DB,'DELETE FROM command_assertions WHERE command_id=?',assertion)]);}catch{return fail();}
      return progress({...row,event_week:row.event_week+1});
    }
    const pages=(await stmt(env.DB,'SELECT sequence,section,page_offset AS offset,page_hash AS sha256,page_bytes AS bytes FROM transition_snapshot_pages WHERE command_id=? ORDER BY sequence',row.command_id).all<TransitionSnapshotDescriptor['pages'][number]>()).results;
    if(pages.length!==row.page_count||pages.some((p,i)=>p.sequence!==i))fail();const descriptor:TransitionSnapshotDescriptor={contractVersion:TRANSITION_SNAPSHOT_PAGE_VERSION,manifest,verify,pages},serialized=JSON.stringify(descriptor),digest=await hash(serialized);
    try{await env.DB.batch([stmt(env.DB,`INSERT INTO command_assertions VALUES(?,(${auth.sql}) AND ${revisionGuard} AND EXISTS(SELECT 1 FROM transition_snapshot_preparations WHERE command_id=? AND state='capturing' AND page_count=? AND next_section=?))`,assertion,...auth.values,manifest.revision.operations,manifest.revision.administration,row.command_id,row.page_count,FRONTEND_SECTIONS.length),stmt(env.DB,"UPDATE transition_snapshot_preparations SET state='complete',descriptor_json=?,descriptor_hash=?,updated_at=? WHERE command_id=?",serialized,digest,now,row.command_id),stmt(env.DB,'DELETE FROM command_assertions WHERE command_id=?',assertion)]);}catch{return fail();}return progress({...row,state:'complete'});
  }
  const section=FRONTEND_SECTIONS[row.next_section];if(!section||row.page_count>=512)fail('TRANSITION_CAPTURE_CAPACITY');
  const page=await frontendSnapshotPage(env,{...identity,section,offset:row.next_offset}) as FrontendDataPage,serialized=JSON.stringify(page),bytes=new TextEncoder().encode(serialized).length,digest=await hash(serialized);
  if(row.total_bytes+bytes>5242880||bytes>128000)fail('TRANSITION_CAPTURE_CAPACITY');
  const nextSection=page.nextOffset===null?row.next_section+1:row.next_section,nextOffset=page.nextOffset??0;
  try{await env.DB.batch([stmt(env.DB,`INSERT INTO command_assertions VALUES(?,(${auth.sql}) AND ${revisionGuard} AND EXISTS(SELECT 1 FROM transition_snapshot_preparations WHERE command_id=? AND state='capturing' AND page_count=? AND next_section=? AND next_offset=?))`,assertion,...auth.values,manifest.revision.operations,manifest.revision.administration,row.command_id,row.page_count,row.next_section,row.next_offset),stmt(env.DB,'INSERT INTO transition_snapshot_pages VALUES(?,?,?,?,?,?,?)',row.command_id,row.page_count,section,row.next_offset,digest,bytes,serialized),stmt(env.DB,'UPDATE transition_snapshot_preparations SET next_section=?,next_offset=?,page_count=page_count+1,total_bytes=total_bytes+?,updated_at=? WHERE command_id=?',nextSection,nextOffset,bytes,now,row.command_id),stmt(env.DB,'DELETE FROM command_assertions WHERE command_id=?',assertion)]);}catch{return fail();}
  return progress({...row,page_count:row.page_count+1});
}
/** Only the catalog needed for term policy is materialized; attendance history stays in immutable pages. */
export async function readFrozenTransitionCatalog(env:TransitionEnv,commandId:string,allowCapturing=false):Promise<{preparation:Preparation;descriptor:TransitionSnapshotDescriptor;snapshot:FrontendSnapshot}>{
  const results=await env.DB.batch<Record<string,unknown>>([stmt(env.DB,"SELECT * FROM transition_snapshot_preparations WHERE command_id=? AND (state IN ('complete','consumed') OR (?=1 AND state='capturing' AND next_section=13))",commandId,allowCapturing?1:0),stmt(env.DB,"SELECT section,page_json AS page FROM transition_snapshot_pages WHERE command_id=? AND section IN ('people','flights','squadrons','terms','events') ORDER BY sequence",commandId)]);
  const preparation=results[0].results[0] as unknown as Preparation;if(!preparation)fail('TRANSITION_CAPTURE_REQUIRED');
  let descriptor:TransitionSnapshotDescriptor;
  if(preparation.descriptor_json&&preparation.descriptor_hash){if(await hash(preparation.descriptor_json)!==preparation.descriptor_hash)fail('TRANSITION_CAPTURE_CORRUPT');descriptor=JSON.parse(preparation.descriptor_json);}
  else if(allowCapturing&&preparation.state==='capturing'){const manifest=JSON.parse(preparation.manifest_json) as FrontendPageManifest;const pages=(await stmt(env.DB,'SELECT sequence,section,page_offset AS offset,page_hash AS sha256,page_bytes AS bytes FROM transition_snapshot_pages WHERE command_id=? ORDER BY sequence',commandId).all<TransitionSnapshotDescriptor['pages'][number]>()).results;descriptor={contractVersion:TRANSITION_SNAPSHOT_PAGE_VERSION,manifest,verify:{contractVersion:manifest.contractVersion,section:'verify',revision:manifest.revision,verified:true,...(manifest.scope?{scope:manifest.scope}:{})},pages};}
  else fail('TRANSITION_CAPTURE_REQUIRED');
  const values:Record<string,Record<string,unknown>[]>={people:[],flights:[],squadrons:[],terms:[],events:[]};for(const value of results[1].results){const page=JSON.parse(String(value.page)) as FrontendDataPage;const expected=descriptor.pages.find(p=>p.section===page.section&&p.offset===page.offset);if(!expected||await hash(String(value.page))!==expected.sha256)fail('TRANSITION_CAPTURE_CORRUPT');values[page.section].push(...page.rows);}
  for(const key of Object.keys(values)){if(values[key].length!==descriptor.manifest.sections.find(s=>s.section===key)?.count)fail('TRANSITION_CAPTURE_CORRUPT');}
  const people=values.people.map(({virtualContactId,...p})=>({...p,active:operationallyActive(p as unknown as FrontendSnapshot['people'][number])})) as FrontendSnapshot['people'];
  const snapshot:FrontendSnapshot={contractVersion:1,environment:preparation.environment as Environment,generation:preparation.generation,revision:descriptor.manifest.revision,people,leadership:[],flights:values.flights as FrontendSnapshot['flights'],squadrons:values.squadrons as FrontendSnapshot['squadrons'],terms:values.terms.map(t=>({...t,isCurrent:!!t.isCurrent})) as FrontendSnapshot['terms'],events:[],eventFlights:[],observations:[],requests:[],corrections:[],attendanceVersions:[],legacyBaselines:[],diagnostics:[...descriptor.manifest.diagnostics,...(values.flights.some(f=>f.squadronId===null)?[{code:'FLIGHTS_MISSING_SQUADRON',count:1}]:[]),...(values.events.some(e=>e.hasRoster!==1)?[{code:'EVENTS_MISSING_ROSTER',count:1}]:[])]};
  return {preparation,descriptor,snapshot};
}
/** Frozen page reads never change archive state and recheck the current native lease. */
export async function readTransitionArchivePage(env:TransitionEnv,input:unknown):Promise<unknown>{
  if(!input||typeof input!=='object'||Array.isArray(input))fail('INVALID_TRANSITION',400);const r=input as Record<string,unknown>;if(Object.keys(r).sort().join(',')!=='claimToken,environment,generation,principalId,sequence,transitionId,workerId'||['principalId','transitionId','workerId','claimToken'].some(k=>!id(r[k]))||r.environment!==env.ENVIRONMENT||r.generation!==Number(env.GENERATION)||!Number.isSafeInteger(r.sequence)||Number(r.sequence)<0||Number(r.sequence)>=512)fail('INVALID_TRANSITION',400);
  const auth=transitionAuthority(env,String(r.principalId)),now=new Date().toISOString();const row=await stmt(env.DB,`SELECT p.sequence,p.page_hash AS sha256,p.page_json AS page,b.descriptor_hash AS descriptorHash
    FROM transition_snapshot_pages p JOIN transition_snapshot_bindings b ON b.preparation_command_id=p.command_id JOIN transition_archive_jobs j ON j.transition_id=b.transition_id JOIN term_transitions t ON t.transition_id=j.transition_id
    WHERE j.transition_id=? AND p.sequence=? AND j.state='leased' AND t.state='archiving' AND j.claim_token=? AND j.worker_id=? AND j.claimed_by=? AND j.lease_expires_at>? AND (${auth.sql})`,String(r.transitionId),Number(r.sequence),String(r.claimToken),String(r.workerId),String(r.principalId),now,...auth.values).first<{sequence:number;sha256:string;page:string;descriptorHash:string}>();
  if(!row)fail('LEASE_CONFLICT');if(await hash(row.page)!==row.sha256)fail('TRANSITION_CAPTURE_CORRUPT');return {...row,page:JSON.parse(row.page)};
}
/** Release only an unconsumed private draft; immutable captured evidence is retained. */
export async function abandonTransitionPreparation(env:TransitionEnv,input:unknown):Promise<unknown>{
  if(!input||typeof input!=='object'||Array.isArray(input))fail('INVALID_TRANSITION',400);const r=input as Record<string,unknown>;if(Object.keys(r).sort().join(',')!=='commandId,environment,generation,principalId'||!id(r.commandId)||!id(r.principalId)||r.environment!==env.ENVIRONMENT||r.generation!==Number(env.GENERATION))fail('INVALID_TRANSITION',400);
  const auth=transitionAuthority(env,String(r.principalId),true,true);const row=await stmt(env.DB,`UPDATE transition_snapshot_preparations SET state='abandoned',updated_at=? WHERE command_id=? AND actor_id=? AND state IN ('capturing','complete','abandoned') AND (${auth.sql}) RETURNING command_id`,new Date().toISOString(),String(r.commandId),String(r.principalId),...auth.values).first();if(!row)fail();return {abandoned:true};
}
