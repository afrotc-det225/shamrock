import assert from 'node:assert/strict';
import {createHash,createHmac} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import test from 'node:test';
import {Miniflare,Log,LogLevel} from 'miniflare';
import worker from '../../.build/v3/apps/worker/src/index.js';
import {assembleTransitionSnapshot} from '../../.build/v3/packages/domain/src/transition-transport.js';
import {splitMigrationSql} from '../../scripts/lib/v3-migrations.mjs';
const secret='fictional-transition-secret-never-for-deployment';
const migrations=new URL('../../database/migrations/',import.meta.url);
const sql=(await Promise.all((await readdir(migrations)).filter(n=>/^\d{4}_.*\.sql$/.test(n)).sort().map(n=>readFile(new URL(n,migrations),'utf8')))).flatMap(splitMigrationSql);
const profile=()=>({lastName:'Example',firstName:'Cadet',asYear:'AS300',rank:'C/2d Lt',role:'Flight Commander',university:'Notre Dame',email:'cadet@example.invalid',phone:'',dorm:'',cipBroadArea:'14 - Engineering',cipCode:'14.0901',afsc:'',homeTown:'',homeState:'',classYear:'2030',dateOfBirth:'2000-01-02',flightPathStatus:'Active 3/4',photoLink:''});
function envelope(operation,payload,id=operation){return {commandId:id,contractVersion:1,environment:'local',generation:1,actor:{principalId:'admin',evidence:'authenticated-confirmation'},source:{kind:'test',resourceKey:'console',submissionId:id,revision:1},operation,payload};}
function native(input,path){const body=JSON.stringify(input),time=String(Math.floor(Date.now()/1000));return new Request('https://fixture.invalid'+path,{method:'POST',body,headers:{'content-type':'application/json','x-shamrock-key-id':'fixture','x-shamrock-timestamp':time,'x-shamrock-signature':createHmac('sha256',secret).update(`POST\n${path}\n${time}\n${createHash('sha256').update(body).digest('hex')}`).digest('hex')}});}
const identity={environment:'local',generation:1,principalId:'admin'};
const plan=()=>({transitionId:'next-term',kind:'academic-year',sourceTermId:'current',targetTerm:{termId:'next',label:'Next Fall',sortOrder:2},policyVersion:'explicit-term-review-v2',reviewReason:'Reviewed fictional roster and training schedule',people:[{personId:'person',expectedVersion:1,asYear:'AS400',rank:'C/2d Lt',role:'Flight Commander',flightId:'alpha',flightPathStatus:'Active 3/4'}],schedule:{firstSunday:'2026-08-23',firstTrainingWeek:1,weeks:2,mando:{weekday:4,hour:6,minute:30,durationMinutes:60},llab:{weekday:2,hour:15,minute:30,durationMinutes:120}}});
async function fixture(t,handoff=false){
 const mf=new Miniflare({modules:true,scriptPath:resolve('.build/v3-artifacts/worker.mjs'),compatibilityDate:'2026-07-01',d1Databases:{DB:'transition-fixture'},log:new Log(LogLevel.NONE)});t.after(()=>mf.dispose());const db=await mf.getD1Database('DB');await db.batch(sql.map(s=>db.prepare(handoff ? s.replace(/'local',\s*'staging'/, "'local', 'staging', 'production'").replace("'form', 'sheet', 'test'", "'form', 'sheet', 'test', 'web'") : s)));
 await db.batch([db.prepare("INSERT INTO system_control VALUES(1,'local',1,1)"),db.prepare("INSERT INTO principals VALUES('admin',NULL,1),('outsider',NULL,1)"),db.prepare("INSERT INTO transition_authorities VALUES('admin',1)"),db.prepare("INSERT INTO organizational_units VALUES('alpha','Alpha',1)"),db.prepare("INSERT INTO squadrons VALUES('blue','Blue')"),db.prepare("INSERT INTO flight_hierarchy VALUES('alpha','blue')"),db.prepare("INSERT INTO terms VALUES('current','Current Spring',1,1)"),db.prepare("INSERT INTO admin_grants SELECT 'admin',value,'wing','*' FROM json_each('[\"directory.manage\",\"frontend.read\"]')"),db.prepare("INSERT INTO adapter_sources VALUES('test','console',1)")]);
 const env={DB:db,ENVIRONMENT:'local',GENERATION:'1',BRIDGE_KEY_ID:'fixture',BRIDGE_SECRET:secret};
 const send=async(input,path='/v1/admin/transitions/commands',override=env)=>{const response=await worker.fetch(native(input,path),override);return {status:response.status,body:await response.json()};};
 const first=await send(envelope('directory.upsert',{personId:'person',expectedVersion:0,flightId:'alpha',profile:profile()}),'/v1/admin/commands');assert.equal(first.status,200,JSON.stringify(first.body));
 const count=async(table)=>(await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first()).n;
 return {db,env,send,count};
}
async function capture(f,c){let result=await f.send(c,'/v1/admin/transitions/prepare/begin');assert.equal(result.status,200,JSON.stringify(result.body));while(result.body.preparation.state==='capturing'){result=await f.send({...identity,commandId:c.commandId,expectedSequence:result.body.preparation.sequence},'/v1/admin/transitions/prepare/step');assert.equal(result.status,200,JSON.stringify(result.body));}return result.body;}
async function prepared(f,p=plan()) {const c=envelope('transition.prepare',{plan:p});await capture(f,c);const result=await f.send(c);assert.equal(result.status,200,JSON.stringify(result.body));return {c,...result.body.result};}
async function readArchive(f,claim,workerId='archive-adapter') {if(claim.snapshotTransport){const pages=[];for(const entry of claim.snapshotTransport.pages){const page=await f.send({...identity,workerId,transitionId:claim.transitionId,claimToken:claim.claimToken,sequence:entry.sequence},'/v1/admin/transitions/archive/page');assert.equal(page.status,200,JSON.stringify(page.body));assert.equal(page.body.descriptorHash,claim.descriptorHash);pages.push(page.body.page);}const assembled=assembleTransitionSnapshot(claim.snapshotTransport,pages,claim.descriptorHash,text=>createHash('sha256').update(text).digest('hex'));return {...claim,snapshot:assembled.snapshot,snapshotHash:assembled.assembledSnapshotHash};}return claim;}
async function archived(f,p){const result=await f.send({...identity,workerId:'archive-adapter',transitionId:p.transitionId},'/v1/admin/transitions/archive/claim');assert.equal(result.status,200,JSON.stringify(result.body));const claim=await readArchive(f,result.body);const request={...identity,workerId:'archive-adapter',transitionId:p.transitionId,claimToken:claim.claimToken,proof:{snapshotHash:claim.snapshotHash,archiveBinding:'term-archive',protected:true,private:true,valuesOnly:true,...(claim.descriptorHash?{descriptorHash:claim.descriptorHash}:{})}};const ack=await f.send(request,'/v1/admin/transitions/archive/ack');assert.equal(ack.status,200,JSON.stringify(ack.body));return {claim,request};}
function next(operation,p,version=2){return envelope(operation,{transitionId:p.transitionId,expectedVersion:version,planHash:p.planHash});}


test('review, protected archive, acceptance and refresh receipts preserve history and apply advancement exactly once',async t=>{
 const f=await fixture(t), p=await prepared(f);const before=await f.db.prepare('SELECT * FROM directory_profiles').first();
 assert.deepEqual(await f.send(p.c),(await f.send(p.c)));assert.equal(await f.count('term_transitions'),1);
 assert.equal((await f.send(next('transition.accept',p,1))).status,409);
 // Roster turnover must never remove the separately granted administrator role.
 const account={...identity,principalId:'outsider'};
 const access=()=>f.send(account,'/v1/admin/transitions/access');
 await f.db.prepare("UPDATE principals SET person_id='person' WHERE principal_id='outsider'").run();
 await f.db.prepare("INSERT INTO admin_grants SELECT 'outsider',value,'wing','*' FROM json_each(?)")
   .bind(JSON.stringify(['frontend.read','directory.manage','leadership.manage','events.manage','attendance.correct'])).run();
 assert.equal((await access()).body.canPrepare,true);
 const archive=await archived(f,p);assert.equal(archive.claim.snapshot.people[0].asYear,'AS300');
 assert.deepEqual(await f.send(archive.request,'/v1/admin/transitions/archive/ack'),{status:200,body:{status:'done'}});
 const accepted=await f.send(next('transition.accept',p));assert.equal(accepted.status,200,JSON.stringify(accepted.body));assert.equal(accepted.body.result.state,'publishing');
 assert.equal((await f.db.prepare('SELECT as_year FROM directory_profiles').first()).as_year,'AS400');assert.equal((await f.db.prepare('SELECT as_year FROM term_roster_snapshots WHERE term_id=?').bind('current').first()).as_year,before.as_year);
 assert.equal(await f.count('event_roster_versions'),6);assert.equal(await f.count('event_roster_members'),6);assert.equal(await f.count('transition_people_history'),1);assert.equal(await f.count('event_roster_policies'),0);
 assert.deepEqual(await f.send(next('transition.accept',p)),accepted);
 assert.equal((await f.send(next('transition.complete',p,3))).status,409);
 await f.db.prepare("UPDATE admin_effects SET state='done' WHERE command_id='transition.accept' AND kind='frontend.refresh'").run();assert.equal((await f.send(next('transition.complete',p,3))).status,409);
 await f.db.prepare("UPDATE admin_effects SET state='done' WHERE command_id='transition.accept' AND kind='forms.refresh'").run();
 assert.equal((await f.send(next('transition.complete',p,3))).body.result.state,'complete');
 assert.equal((await access()).body.canPrepare,true);
 await f.db.prepare("UPDATE principals SET active=0 WHERE principal_id='outsider'").run();
 assert.equal((await access()).body.canPrepare,false);
 assert.equal((await f.db.prepare('PRAGMA foreign_key_check').all()).results.length,0);assert.equal(await f.count('command_assertions'),0);
});

test('proposal cancellation and stale reviewed source never alter people or current term',async t=>{
 const f=await fixture(t), p=await prepared(f);assert.equal((await f.send(next('transition.cancel',p,1))).status,200);
 assert.equal((await f.db.prepare('SELECT as_year FROM directory_profiles').first()).as_year,'AS300');assert.equal((await f.db.prepare('SELECT term_id FROM terms WHERE is_current=1').first()).term_id,'current');
 assert.equal((await f.send({...identity,workerId:'adapter',transitionId:p.transitionId},'/v1/admin/transitions/archive/claim')).status,409);
 const g=await fixture(t), q=await prepared(g);await archived(g,q);
 const edit=envelope('directory.upsert',{personId:'person',expectedVersion:1,flightId:'alpha',profile:{...profile(),firstName:'Changed'}},'changed-profile');assert.equal((await g.send(edit,'/v1/admin/commands')).status,200);
 assert.equal((await g.send(next('transition.accept',q))).status,409);assert.equal(await g.count('events'),0);assert.equal((await g.db.prepare('SELECT term_id FROM terms WHERE is_current=1').first()).term_id,'current');
});

test('transition receipt retries and archive operations enforce revocation, generation and verified archive proof',async t=>{
 const f=await fixture(t), p=await prepared(f);const bad=next('transition.accept',p,1);bad.actor.principalId='outsider';assert.equal((await f.send(bad)).status,403);
 const claim=(await f.send({...identity,workerId:'adapter',transitionId:p.transitionId},'/v1/admin/transitions/archive/claim')).body;
 const proof={...identity,workerId:'adapter',transitionId:p.transitionId,claimToken:claim.claimToken,proof:{snapshotHash:claim.snapshotHash,descriptorHash:claim.descriptorHash,archiveBinding:'archive',protected:false,private:true,valuesOnly:true}};
 assert.equal((await f.send(proof,'/v1/admin/transitions/archive/ack')).status,409);
 await f.db.prepare('UPDATE transition_authorities SET active=0').run();assert.equal((await f.send(p.c)).status,403);
 const {transitionStatus}=await import('../../.build/v3/apps/worker/src/transitions.js');
 await assert.rejects(transitionStatus(f.env,{...identity,transitionId:p.transitionId}),{code:'NOT_AUTHORIZED'});
});

test('acceptance rolls back every event/profile/receipt if any audit insert fails',async t=>{
 const f=await fixture(t), p=await prepared(f);await archived(f,p);
 await f.db.prepare("CREATE TRIGGER reject_transition_event BEFORE INSERT ON admin_audit_events WHEN NEW.operation='transition.event' BEGIN SELECT RAISE(ABORT,'fixture'); END").run();
 const result=await f.send(next('transition.accept',p));assert.equal(result.status,409);
 assert.equal(await f.count('events'),0);assert.equal(await f.count('transition_people_history'),0);assert.equal((await f.db.prepare('SELECT version FROM directory_profiles').first()).version,1);
 assert.equal((await f.db.prepare("SELECT state FROM term_transitions").first()).state,'ready');assert.equal(await f.count('command_assertions'),0);
});

test('semester activation before training switches terms now and preserves all 16 future weeks starting at TW-17',async t=>{
 const f=await fixture(t),proposal=plan();
 proposal.kind='semester';
 proposal.targetTerm.label='Spring 2035';
 Object.assign(proposal.schedule,{firstSunday:'2035-01-07',firstTrainingWeek:17,weeks:16});
 const p=await prepared(f,proposal);
 assert.equal((await f.db.prepare('SELECT term_id FROM terms WHERE is_current=1').first()).term_id,'current');
 assert.equal((await f.send(next('transition.accept',p,1))).status,409);
 await archived(f,p);
 const status=await f.send({...identity,transitionId:p.transitionId},'/v1/admin/transitions/status');
 assert.equal(status.body.hasTransitionAuthority,true);
 assert.equal(status.body.needsArchiveSetup,false);
 const accepted=await f.send(next('transition.accept',p));
 assert.equal(accepted.status,200,JSON.stringify(accepted.body));
 assert.equal(accepted.body.result.state,'publishing');
 assert.equal((await f.db.prepare('SELECT term_id FROM terms WHERE is_current=1').first()).term_id,'next');
 assert.equal(await f.count('event_roster_policies'),48);
 const {results}=await f.db.prepare("SELECT * FROM event_details WHERE term_id='next' ORDER BY display_order").all();
 assert.equal(results.length,48);
 for(const [i,event] of results.entries()){
   const week=17+Math.floor(i/3);
   assert.equal(event.training_week,week);
   assert.equal(event.event_type,['mando','secondary','llab'][i%3]);
   assert.equal(event.event_id,`next:tw${week}:${event.event_type}`);
   assert.ok(event.column_label.endsWith('TW-'+week));
 }
 assert.equal(results[1].start_at,'2035-01-07T05:00:00.000Z');
 assert.equal(results[2].start_at,'2035-01-09T20:30:00.000Z');
 assert.equal(results.at(-1).start_at,'2035-04-24T19:30:00.000Z');
});

test('largest reviewed schedule uses bounded query count and concurrent acceptance keeps one term',async t=>{
 const f=await fixture(t),proposal=plan();proposal.schedule.weeks=20;proposal.schedule.firstSunday='2035-01-07';
 const p=await prepared(f,proposal);await archived(f,p);let preparedQueries=0;
 const DB={prepare(sql){preparedQueries++;return f.db.prepare(sql);},batch:statements=>f.db.batch(statements)};
 const input=next('transition.accept',p);const first=await f.send(input,undefined,{...f.env,DB});assert.equal(first.status,200,JSON.stringify(first.body));assert.ok(preparedQueries<50,`prepared ${preparedQueries}`);
 assert.equal(await f.count('events'),60);assert.equal(await f.count('event_roster_versions'),60);assert.equal(await f.count('event_roster_policies'),60);assert.deepEqual(JSON.parse((await f.db.prepare('SELECT selected_flight_ids_json AS selected FROM event_roster_policies LIMIT 1').first()).selected),['alpha']);t.diagnostic(`Maximum schedule acceptance uses ${preparedQueries} prepared statements.`);
 const g=await fixture(t),q=await prepared(g);await archived(g,q);const c=next('transition.accept',q);
 const results=await Promise.all([g.send(c),g.send(c)]);assert.deepEqual(results[0],results[1]);assert.equal(results[0].status,200);assert.equal(await g.count('transition_people_history'),1);
});

test('preparation pages resume exactly, reject source drift and keep drafts separate from accepted operations',async t=>{
 const f=await fixture(t),c=envelope('transition.prepare',{plan:plan()}),baseCount=await f.count('admin_commands');assert.equal((await f.send(c)).body.error.code,'TRANSITION_CAPTURE_REQUIRED');
 const begin=await f.send(c,'/v1/admin/transitions/prepare/begin');assert.equal(begin.status,200);assert.equal(await f.count('admin_commands'),baseCount);assert.equal(await f.count('term_transitions'),0);
 const step={...identity,commandId:c.commandId,expectedSequence:0};assert.equal((await f.send(step,'/v1/admin/transitions/prepare/step')).body.preparation.sequence,1);assert.equal((await f.send(step,'/v1/admin/transitions/prepare/step')).body.preparation.sequence,1);assert.equal(await f.count('transition_snapshot_pages'),1);
 const edit=envelope('directory.upsert',{personId:'person',expectedVersion:1,flightId:'alpha',profile:{...profile(),firstName:'Changed'}},'captured-source-changed');assert.equal((await f.send(edit,'/v1/admin/commands')).status,200);
 assert.equal((await f.send({...step,expectedSequence:1},'/v1/admin/transitions/prepare/step')).body.error.code,'SNAPSHOT_CHANGED');assert.equal(await f.count('transition_snapshot_pages'),1);assert.equal((await f.send(c)).status,409);
 assert.equal((await f.send({...identity,commandId:c.commandId},'/v1/admin/transitions/prepare/abandon')).status,200);assert.equal((await f.db.prepare('SELECT state FROM transition_snapshot_preparations').first()).state,'abandoned');assert.equal(await f.count('transition_snapshot_pages'),1);
});
test('frozen archive pages enforce lease and hash bindings; descriptor and assembled snapshot hashes remain distinct',async t=>{
 const f=await fixture(t),p=await prepared(f),raw=(await f.send({...identity,workerId:'archive-adapter',transitionId:p.transitionId},'/v1/admin/transitions/archive/claim')).body;
 assert.equal(raw.snapshotHash,null);assert.equal(raw.snapshot,undefined);assert.match(raw.descriptorHash,/^[a-f0-9]{64}$/);const claim=await readArchive(f,raw);assert.notEqual(claim.snapshotHash,claim.descriptorHash);
 const page={...identity,workerId:'archive-adapter',transitionId:p.transitionId,claimToken:raw.claimToken,sequence:0};assert.equal((await f.send({...page,claimToken:'stolen'},'/v1/admin/transitions/archive/page')).status,409);
 await f.db.prepare("UPDATE transition_snapshot_pages SET page_json='{}' WHERE sequence=0").run();assert.equal((await f.send(page,'/v1/admin/transitions/archive/page')).body.error.code,'TRANSITION_CAPTURE_CORRUPT');
 const bad=structuredClone(raw.snapshotTransport);bad.pages[0].sha256='0'.repeat(64);assert.throws(()=>assembleTransitionSnapshot(bad,[],raw.descriptorHash,text=>createHash('sha256').update(text).digest('hex')),/INVALID_TRANSITION_SNAPSHOT_PAGES/);
 await f.db.prepare('UPDATE transition_authorities SET active=0').run();assert.equal((await f.send(page,'/v1/admin/transitions/archive/page')).status,409);
});
test('previous whole-JSON archives keep their original snapshot hash and acknowledgement shape',async t=>{
 const f=await fixture(t),p=await prepared(f),raw=(await f.send({...identity,workerId:'archive-adapter',transitionId:p.transitionId},'/v1/admin/transitions/archive/claim')).body,claim=await readArchive(f,raw);
 await f.db.batch([f.db.prepare('DELETE FROM transition_snapshot_bindings WHERE transition_id=?').bind(p.transitionId),f.db.prepare('UPDATE term_transitions SET snapshot_json=?,snapshot_hash=? WHERE transition_id=?').bind(JSON.stringify(claim.snapshot),claim.snapshotHash,p.transitionId),f.db.prepare('UPDATE transition_archive_jobs SET snapshot_hash=? WHERE transition_id=?').bind(claim.snapshotHash,p.transitionId)]);
 const legacy=await archived(f,p);assert.deepEqual(legacy.claim.snapshot,claim.snapshot);assert.equal(legacy.claim.snapshotHash,claim.snapshotHash);assert.equal(legacy.claim.snapshotTransport,undefined);assert.equal(legacy.request.proof.descriptorHash,undefined);
});

const withChart=()=>({...plan(),organization:{expectedVersion:0,positions:[
 {id:"wing",title:"",parentId:"",code:"CW/CC",semester:true},
 {id:"job:coordinator",title:"Coordinator",parentId:"wing",code:"CW/C"},
]}});
test("semester organization waits for the protected archive and activates once with the roster",async t=>{
 const f=await fixture(t), proposal=withChart();
 proposal.kind="semester";
 proposal.flightPlan={flights:[{id:"alpha",label:"Aurora",omit:false}],squadrons:[{id:"blue",label:"Sky"}]};
 const p=await prepared(f,proposal);
 const chart=async()=>{const res=await f.send(identity,"/v1/admin/wing-organization");assert.equal(res.status,200,JSON.stringify(res.body));return res.body;};
 assert.equal((await chart()).flightPlan,undefined);
 assert.equal(await f.count("wing_organization_revisions"),0);
 await archived(f,p);
 assert.equal(await f.count("wing_organization_revisions"),0);
 const cmd=next("transition.accept",p);
 const accepted=await f.send(cmd);
 assert.equal(accepted.status,200,JSON.stringify(accepted.body));
 assert.deepEqual(await f.send(cmd),accepted);
 assert.equal(await f.count("wing_organization_revisions"),1);
 const row=await f.db.prepare("SELECT * FROM wing_organization_revisions").first();
 assert.equal(row.term_id,"next");
 assert.equal(row.actor_id,"admin");
 assert.deepEqual(JSON.parse(row.positions_json),withChart().organization.positions);
 assert.deepEqual((await chart()).flightPlan,proposal.flightPlan);
});
test("a concurrent chart edit or lost edit access prevents all semester activation writes",async t=>{
 for(const sql of [
   "INSERT INTO wing_organization_revisions VALUES(1,1,'other','current','admin','now','[]')",
   "DELETE FROM admin_grants WHERE capability='directory.manage'",
 ]) {
   const f=await fixture(t), p=await prepared(f,withChart());
   await archived(f,p);
   await f.db.prepare(sql).run();
   assert.equal((await f.send(next("transition.accept",p))).status,409);
   assert.equal(await f.count("events"),0);
   assert.equal(await f.count("transition_people_history"),0);
   assert.equal((await f.db.prepare("SELECT term_id FROM terms WHERE is_current=1").first()).term_id,"current");
 }
});

test('a semester can clear Flight membership without changing history or deactivating the cadet',async t=>{
 const f=await fixture(t), proposal=plan();
 proposal.kind='semester';
 Object.assign(proposal.people[0],{role:'',flightId:null});
 const p=await prepared(f,proposal);
 assert.equal((await f.db.prepare('SELECT flight_id FROM directory_profiles').first()).flight_id,'alpha');
 const archive=await archived(f,p);
 assert.equal(archive.claim.snapshot.people[0].flightId,'alpha');
 const accepted=await f.send(next('transition.accept',p));
 assert.equal(accepted.status,200,JSON.stringify(accepted.body));
 assert.deepEqual(await f.db.prepare('SELECT flight_id,flight_path_status FROM directory_profiles').first(),{flight_id:null,flight_path_status:'Active 3/4'});
 assert.equal((await f.db.prepare('SELECT active FROM memberships').first()).active,0);
 assert.equal((await f.db.prepare('SELECT flight_id FROM term_roster_snapshots').first()).flight_id,'alpha');
 assert.equal(await f.count('event_roster_members'),0);
 assert.equal(await f.count('events'),6);
 const {readCadetWorkspace,canonicalPrincipal,cadetRoute}=await import('../../.build/v3/apps/worker/src/cadet-workspace.js');
 const email='waiting@nd.edu';
 await f.db.prepare("UPDATE directory_profiles SET email=?").bind(email).run();
 for(const section of ['attendance','profile','directory','leadership','overview','signature','flight','excusals']) {
   const state=await readCadetWorkspace(f.env,email,undefined,section);
   assert.equal(state.awaitingFlight,true,section);
   assert.equal(state.writable,false);
   assert.deepEqual(state.queue,[]);
 }
 const principalId=await canonicalPrincipal(email);
 const input={...identity,email,principalId,action:{kind:'profile',fields:{}}};
 await assert.rejects(cadetRoute(f.env,input,()=>assert.fail('no writes')),{status:403});
 await f.db.prepare("INSERT INTO permission_managers VALUES('admin',1)").run();
 const entry=await f.send({...identity,action:'enter',targetPersonId:'person',auditId:'waiting'},'/v1/admin/panel/view-as/authorize');
 assert.equal(entry.body.directoryWorkspace,true,JSON.stringify(entry));
 const preview=()=>f.send({...identity,entryAuditId:'waiting',targetPersonId:'person',section:'directory'},'/v1/cadet/preview');
 assert.equal((await preview()).body.awaitingFlight,true);
 await f.db.prepare("UPDATE directory_profiles SET flight_path_status='Dropped'").run();
 await assert.rejects(readCadetWorkspace(f.env,email,undefined,'profile'),{status:403});
 assert.equal((await preview()).status,403);
});

test('explicit full Wing administrators can plan and cancel across terms without archive or activation authority',async t=>{
 const f=await fixture(t),access='/v1/admin/transitions/access';
 await f.db.prepare("DELETE FROM transition_authorities").run();
 const denied=await f.send(envelope('transition.prepare',{plan:plan()}),'/v1/admin/transitions/prepare/begin');
 assert.equal(denied.status,403);
 assert.match(JSON.stringify(denied.body),/full SHAMROCK administrator/);
 assert.equal((await f.send(identity,access)).body.canPrepare,false);
 await f.db.prepare("INSERT INTO admin_grants SELECT 'admin',value,'wing','*' FROM json_each(?)")
   .bind(JSON.stringify(['leadership.manage','events.manage','attendance.correct'])).run();
 assert.deepEqual((await f.send(identity,access)).body,{canPrepare:true,needsArchiveSetup:true});
 const p=await prepared(f);
 const status=await f.send({...identity,transitionId:p.transitionId},'/v1/admin/transitions/status');
 assert.equal(status.status,200);
 assert.equal(status.body.needsArchiveSetup,true);
 assert.equal(status.body.hasTransitionAuthority,false);
 assert.equal((await f.send({...identity,workerId:'archive-adapter',transitionId:p.transitionId},'/v1/admin/transitions/archive/claim')).status,409);
 assert.equal((await f.db.prepare('SELECT state FROM transition_archive_jobs').first()).state,'pending');
 assert.equal((await f.send(next('transition.accept',p,1))).status,403);
 assert.equal((await f.send(next('transition.cancel',p,1))).status,200);
 await f.db.prepare("DELETE FROM admin_grants WHERE capability='attendance.correct'").run();
 assert.equal((await f.send(identity,access)).body.canPrepare,false);
 assert.equal((await f.send(p.c)).status,403);
});

test('confirmed early handoff archives before switching, then unassigned command staff can publish and swap', async t=>{
 const {semesterPanel,semesterTick}=await import('../../apps/admin/hosted/semester-handoff.mjs');
 const {semesterWork}=await import('../../apps/admin/hosted/semester-work.mjs');
 const {runFolderJob,scheduleFolderJob}=await import('../../apps/admin/hosted/ogv-folder.mjs');
 const {privateDrive}=await import('../../apps/admin/tests/ogv-drive-fixture.mjs');
 const f=await fixture(t,true), {db}=f;
 const p=withChart();
 p.kind='semester';
 const extra=await f.send(envelope('directory.upsert',{personId:'excluded',expectedVersion:0,flightId:'alpha',
   profile:{...profile(),lastName:'Abroad',role:'Cadet',email:'away@example.invalid'}},'another-person'),'/v1/admin/commands');
 assert.equal(extra.status,200);
 const cadets=Array.from({length:88},(_,i)=>'member-'+i);
 const batch=JSON.stringify(cadets);
 await db.batch([
   db.prepare("INSERT INTO people SELECT value,value FROM json_each(?)").bind(batch),
   db.prepare(`INSERT INTO directory_profiles SELECT j.value,1,'alpha',j.value,'Test','AS100','','Cadet',university,
      j.value||'@example.invalid',phone,dorm,cip_broad_area,cip_code,afsc,home_town,home_state,class_year,date_of_birth,
      flight_path_status,photo_link,updated_at FROM directory_profiles,json_each(?) j WHERE person_id='person'`).bind(batch),
   db.prepare("INSERT INTO memberships SELECT value,'alpha',1 FROM json_each(?)").bind(batch),
 ]);
 p.schedule.weeks=16;
 p.excludedPersonIds=['excluded'];
 p.people.push({...p.people[0],personId:'excluded',flightId:null,role:'Cadet'});
 p.people.push(...cadets.map(personId=>({...p.people[0],personId,asYear:'AS100',flightId:null,role:'Cadet'})));
 p.people[0].role='Operations Group Deputy Commander';
 p.people[2].role='Chief of Operations Group Evaluations';
 p.people[3].role='Cadet; Deputy, Operations Group Evaluator';
 p.people[0].flightId=null;
 p.schedule.firstTrainingWeek=17;
 p.schedule.firstSunday='2028-01-09';
 await db.batch([db.prepare("INSERT INTO organizational_units VALUES('bravo','Bravo',1)"),db.prepare("INSERT INTO flight_hierarchy VALUES('bravo','blue')")]);
 await prepared(f,p);
 await db.batch([
  db.prepare("UPDATE system_control SET environment='production'"),
  db.prepare("INSERT INTO adapter_sources VALUES('web','shamrock-web',1)"),
  db.prepare("DELETE FROM transition_authorities"),
  db.prepare("INSERT INTO admin_grants SELECT 'admin',value,'wing','*' FROM json_each(?)").bind(JSON.stringify(['leadership.manage','events.manage','attendance.correct'])),
  db.prepare("INSERT INTO permission_publishers VALUES('outsider',1)"),
  db.prepare("UPDATE permission_policy_control SET enabled=1,config_json=?").bind(JSON.stringify({operationalSquadronIds:['blue']})),
 ]);
 // The hosted database rejects the combined chart and permission predicate.
 // Miniflare alone permits a deeper expression tree than production.
 const queries=[];
 let revokeFence=false;
 const env={...f.env,ENVIRONMENT:'production',DB:{
   prepare(sql){queries.push(sql);return db.prepare(sql);},
   async batch(statements){
     if(revokeFence && statements.length>20) {
       revokeFence=false;
       await db.prepare("UPDATE permission_change_fences SET expires_at='2000-01-01T00:00:00.000Z'").run();
     }
     return db.batch(statements);
   },
 }};
 const kv=new Map(); kv.put=kv.set; const store=input=>semesterWork(kv,input);
 let alarm=null;
 const storage={kv,getAlarm:async()=>alarm,setAlarm:async time=>{alarm=time;}};
 const driveEnv={...env,FEEDBACK_ENABLED:'1',OGV_DRIVE_ACCOUNT:'archive@example.invalid',OGV_DRIVE_CLIENT_ID:'test',
   OGV_DRIVE_CLIENT_SECRET:'test',OGV_DRIVE_REFRESH_TOKEN:'test',OGV_TERM_ID:'current',OGV_PERSON_IDS:'person,excluded'};
 const drive=privateDrive(driveEnv);
 const setup=async()=>{alarm=null;await runFolderJob(driveEnv,store,drive.send);await scheduleFolderJob(storage);};
 const publisher={environment:'production',generation:1,principalId:'outsider'};
 const tick=async(extra={})=>{
   const result=await semesterTick(env,store,{...publisher,...extra});
   await scheduleFolderJob(storage);
   return result;
 };
 const admin={principal_id:'admin'}, deputy={principal_id:'school.test',schoolEmail:profile().email};
 const panel=(user=admin,body)=>semesterPanel(env,user,store,true,body);
 const one=sql=>db.prepare(sql).first();
 const {attestPermissionFence}=await import('../../.build/v3/apps/worker/src/permissions.js');
 async function commit(){
   const {state,...work}=await tick();
   assert.equal(state,'fence');
   const {version}=await one('SELECT version FROM permission_policy_control');
   await attestPermissionFence(env,{...publisher,...work,expectedVersion:version,checkpointSha256:'a'.repeat(64)});
   assert.equal((await tick(work)).state,'publishing');
   assert.equal((await tick(work)).state,'publishing');
   await db.batch([db.prepare("UPDATE permission_refresh_jobs SET state='done'"),db.prepare("UPDATE admin_effects SET state='done'")]);
   assert.equal((await tick()).state,'done');
 }
 assert.equal((await tick()).state,'idle');
 await assert.rejects(()=>tick({principalId:'admin'}),e=>e.status===403);
 await assert.rejects(()=>panel(deputy),e=>e.status===403);
 const personal={...admin,schoolEmail:"staff@example.invalid"};
 assert.deepEqual(await semesterPanel(env,personal,store,false,null,{accessOnly:true}),{allowed:false});
 await assert.rejects(()=>panel(personal),e=>e.status===403);
 await assert.rejects(()=>panel(personal,{action:"save"}),e=>e.status===403);
 assert.equal((await panel({...personal,administratorView:true})).admin,true);
 const initial=await panel();
 const activation={action:'activate',termId:'current',revision:null,...initial.plan};
 await assert.rejects(()=>panel(admin,{...activation,planHash:'0'.repeat(64)}));
 await panel(admin,activation);
 assert.equal((await one("SELECT state FROM term_transitions")).state,'proposed');
 const {state,...work}=await tick();
 assert.equal(state,'fence');
 await attestPermissionFence(env,{...publisher,...work,expectedVersion:0,checkpointSha256:'a'.repeat(64)});
 revokeFence=true;
 assert.equal((await tick(work)).state,'failed');
 const stopped=store({op:'status'});
 assert.equal(alarm,null);
 assert.deepEqual(stopped,{operation:'transition.accept',state:'failed',updated:stopped.updated,failedAt:'access'});
 assert.equal(await f.count('command_assertions'),0);
 assert.equal(await f.count('transition_people_history'),0);
 assert.equal(await f.count('wing_organization_revisions'),0);
 assert.equal((await one("SELECT term_id FROM terms WHERE is_current=1")).term_id,'current');
 const retry=await panel();
 assert.equal(retry.plan.state,'ready');
 await panel(admin,{...activation,...retry.plan});
 await commit();
 assert.equal(store({op:'status'}).state,'done');
 assert.equal(await f.count('wing_organization_revisions'),1);
 assert.ok(!queries.some(sql=>sql.includes('permission_change_fences') && sql.includes('wing_organization_revisions')));
 assert.equal(await f.count('command_assertions'),0);
 assert.equal((await one("SELECT state FROM term_transitions")).state,'complete');
 assert.ok(alarm && alarm<=Date.now());
 const accepted=store({op:'folderJob'});
 assert.equal(accepted.id,(await one("SELECT accepted_command_id FROM term_transitions")).accepted_command_id);
 drive.fail=true;
 await setup();
 assert.equal(drive.readers.length,1);
 assert.ok(alarm>Date.now());
 assert.equal(await f.count("feedback_archive_settings"),0);
 assert.equal((await tick()).state,'idle');
 drive.fail=false;
 await setup();
 assert.equal(alarm,null);
 assert.deepEqual(drive.folders.map(f=>f.name),['SHAMROCK Next Fall','OGV']);
 assert.deepEqual(drive.readers.map(p=>p.emailAddress).sort(),['member-0@example.invalid','member-1@example.invalid']);
 assert.deepEqual(await one("SELECT term_id,actor_id,folder_id,verified FROM feedback_archive_settings"),
   {term_id:'next',actor_id:'admin',folder_id:'folder-1',verified:1});
 // Simulate interruption between the D1 insert and the private queue acknowledgement.
 kv.set('semester-ogv',accepted);
 await setup();
 assert.equal(alarm,null);
 assert.equal(await f.count("feedback_archive_settings"),1);
 assert.equal(drive.readers.length,2);
 assert.equal((await one("SELECT min(training_week) first FROM event_details")).first,17);
 assert.equal(await f.count("event_roster_members"),0);
 assert.ok([...kv.keys()].some(k=>k.endsWith(':verified')));
 const roster=await panel(deputy);
 assert.equal(roster.admin,false);
 assert.ok(roster.snapshot.people.every(p=>p.flightId===null));
 assert.equal(roster.snapshot.people.find(p=>p.personId==='excluded').active,false);
 // Only the selected command appointment can save or publish a draft.
 const {authorizePanelViewAs}=await import('../../.build/v3/apps/worker/src/panel-view-as.js');
 const {directoryPortrait}=await import('../../apps/admin/hosted/directory-photo.mjs');
 const testEnv={...env,VIEW_AS_ENABLED:'1'};
 const identity={environment:'production',generation:1,principalId:'admin'};
 const view=async id=>{
   const entry='entry-'+id;
   const preview={person_id:id,entry_audit_id:entry,status:'ready'};
   const result=await authorizePanelViewAs(testEnv,{...identity,action:'enter',auditId:entry,targetPersonId:id});
   assert.equal(result.status,'ready');
   return (open,body)=>semesterPanel(testEnv,admin,store,open,body,{preview,accessOnly:!open});
 };
 const file='https://drive.google.com/open?id=fixture';
 await db.prepare("UPDATE directory_profiles SET photo_link=?").bind(file).run();
 const portrait=person=>directoryPortrait({...testEnv,HISTORY_FILES:{get:()=>Uint8Array.of(255,216,255,217).buffer}},
   {},admin,null,new URLSearchParams({person,file:'fixture',scope:'member'}),async()=>({profile:{personId:'member-1'}}));
 assert.equal((await portrait('person')).status,200);
 await assert.rejects(()=>portrait('excluded'),e=>e.status===404);
 await db.prepare("UPDATE directory_profiles SET photo_link='',email=CASE person_id WHEN 'person' THEN ? WHEN 'member-0' THEN ? ELSE email END")
   .bind('fixture-planner@'+'nd.edu','fixture-cadet@'+'nd.edu').run();
 const planner=await view('person'),cadet=await view('member-0');
 assert.deepEqual(await cadet(false),{allowed:false});
 await assert.rejects(()=>cadet(true),e=>e.status===403);
 assert.deepEqual(await planner(false),{allowed:true});
 const read=await planner(true);
 assert.equal(read.admin,false);
 assert.equal(read.entryAuditId,"entry-person");
 assert.deepEqual(read.snapshot,roster.snapshot);
 assert.equal(read.plan,null);
 assert.ok(read.basis);
 for(const action of ['save','publish','activate'])
   await assert.rejects(()=>cadet(true,{...activation,action}),e=>e.status===403);
 await assert.rejects(()=>planner(true,{...activation,action:"activate"}),e=>e.status===403);
 deputy.schoolEmail='fixture-planner@'+'nd.edu';
 await assert.rejects(()=>panel(deputy,{...activation,termId:'next'}),e=>e.status===403);
 const input={termId:'next',action:'save',basis:roster.basis,revision:null,moves:[{personId:'person',version:2,flightId:'alpha'}]};
 await assert.rejects(()=>panel(deputy,{...input,moves:[{...input.moves[0],personId:'excluded'}]}));
 input.moves.push(...cadets.map((personId,i)=>({personId,version:2,flightId:i%2?'bravo':'alpha'})));
 const saved=await planner(true,input);
 assert.equal(store({op:'read',termId:'next'}).draft.delegation.entry,'entry-person');
 await assert.rejects(()=>panel(admin,input));
 assert.equal((await panel()).moves.length,89);
 await planner(true,{...input,revision:saved.revision,action:'publish'});
 const job=store({op:'poll'});
 assert.equal(job.command.actor.admin,false);
 assert.equal(job.command.actor.delegation.actor,'admin');
 await authorizePanelViewAs(testEnv,{...identity,action:'exit',entryAuditId:'entry-person',auditId:'exit-person'});
 await assert.rejects(()=>planner(true),e=>e.status===403);
 await commit();
 assert.equal((await one("SELECT actor_evidence FROM admin_audit_events WHERE operation='flights.publish'")).actor_evidence,'view-as:entry-person');
 assert.equal(alarm,null);
 assert.equal(await f.count("event_roster_members"),89*48);
 const next=await panel(deputy);
 assert.equal(next.moves.length,0);
 await db.prepare("UPDATE event_details SET start_at='2020-01-01T00:00:00Z' WHERE training_week=17").run();
 await panel(deputy,{...input,action:'publish',basis:next.basis,moves:[{personId:'person',version:3,flightId:'bravo'}]});
 await commit();
 const rows=(await db.prepare('SELECT training_week,flight_id FROM event_details JOIN event_roster_members USING(event_id,version) WHERE person_id=?').bind('person').all()).results;
 assert.equal(rows.length,48);
 assert.ok(rows.every(r=>r.flight_id===(r.training_week===17?'alpha':'bravo')));
 for(const role of ['Cadet Wing Commander','Deputy Wing Commander','Operations Group Commander','Operations Group Deputy Commander']){
   await db.prepare('UPDATE directory_profiles SET role=? WHERE person_id=?').bind(role,'person').run();
   assert.equal((await panel(deputy)).allowed,true);
 }
 const final=await panel(deputy);
 await panel(deputy,{...input,action:'publish',basis:final.basis,moves:[{personId:'person',version:4,flightId:'alpha'}]});
 await db.prepare("UPDATE directory_profiles SET role='Blue Squadron Commander'").run();
 assert.equal((await tick()).state,'failed');
 assert.equal((await one("SELECT flight_id FROM directory_profiles WHERE person_id='person'")).flight_id,'bravo');
 await assert.rejects(()=>panel(deputy),e=>e.status===403);
});
