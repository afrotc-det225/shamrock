import {reconciliationEffectCountsSql,reconciliationPairsFrom,reconciliationTargetsSql} from '../../scripts/lib/attendance-reconciliation.mjs';
import {attendancePairRevision} from '../../.build/v3/apps/worker/src/corrections.js';
import {splitMigrationSql} from '../../scripts/lib/v3-migrations.mjs';
import assert from 'node:assert/strict';
import {createHash,createHmac} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import test from 'node:test';
import {Miniflare,Log,LogLevel} from 'miniflare';
import worker from '../../.build/v3/apps/worker/src/index.js';
import {frontendSnapshotPage} from '../../.build/v3/apps/worker/src/frontend-transport.js';
import {FRONTEND_SECTIONS,frontendAttendanceVersions} from '../../.build/v3/packages/domain/src/frontend-transport.js';
import {parseAdminCommand,operationallyActive} from '../../.build/v3/packages/domain/src/admin.js';
import {buildFrontendReporting} from '../../.build/v3/packages/domain/src/frontend-reporting.js';
import {snapshotToFrontendReportingInput} from '../../.build/v3/apps/google-adapter/src/frontend-publication.js';
import {commandsFromManagedForm} from '../../.build/v3/apps/google-adapter/src/forms-intake.js';
const secret='fictional-admin-test-secret-never-for-deployment';
const keyId='admin-fixture';
const directory=new URL('../../database/migrations/',import.meta.url);
const migration=(await Promise.all((await readdir(directory)).filter(n=>/^\d{4}_.*\.sql$/.test(n)).sort().map(n=>readFile(new URL(n,directory),'utf8')))).flatMap(splitMigrationSql);
function nativeRequest(input,path='/v1/admin/commands',method='POST') {
  const body=method==='GET'?'':JSON.stringify(input);const timestamp=String(Math.floor(Date.now()/1000));
  const signature=createHmac('sha256',secret).update(`${method}\n${path}\n${timestamp}\n${createHash('sha256').update(body).digest('hex')}`).digest('hex');
  return new Request(`https://fixture.invalid${path}`,{method,...(method==='GET'?{}:{body}),headers:{'content-type':'application/json','x-shamrock-key-id':keyId,'x-shamrock-timestamp':timestamp,'x-shamrock-signature':signature}});
}
async function fixture(t,production=false) {
  const environment=production?'production':'local',generation=production?2:1;
  const binding={ENVIRONMENT:environment,GENERATION:String(generation),BRIDGE_KEY_ID:keyId,BRIDGE_SECRET:secret,...(production?{PRODUCTION_MAIL_FROM:'2026-01-01T00:00:00.000Z'}:{})};
  const mf=new Miniflare({modules:true,scriptPath:resolve('.build/v3-artifacts/worker.mjs'),compatibilityDate:'2026-07-01',d1Databases:{DB:'admin-fixture-db'},bindings:binding,log:new Log(LogLevel.NONE)});
  t.after(()=>mf.dispose());const db=await mf.getD1Database('DB');
  if(production) {
    const {productionBootstrap,productionSourceRegistryUpgrade,productionMailUpgrade}=await import('../../scripts/lib/production-schema.mjs');
    const base=await productionBootstrap(generation,'a'.repeat(40));
    for(const sql of [...base.statements,...productionSourceRegistryUpgrade(generation),...await productionMailUpgrade(generation)]) await db.prepare(sql).run();
  } else await db.batch(migration.map(sql=>db.prepare(sql)));
  await db.batch([
    production ? db.prepare('UPDATE system_control SET accepting_commands=1') : db.prepare("INSERT INTO system_control VALUES(1,'local',1,1)"),
    db.prepare("INSERT INTO principals VALUES('admin',NULL,1),('flight-admin',NULL,1),('outsider',NULL,1)"),
    db.prepare("INSERT INTO organizational_units VALUES('alpha','Alpha',1),('bravo','Bravo',1)"),
    db.prepare("INSERT INTO squadrons VALUES('blue','Blue'),('gold','Gold')"),
    db.prepare("INSERT INTO flight_hierarchy VALUES('alpha','blue'),('bravo','gold')"),
    db.prepare("INSERT INTO terms VALUES('term-current','Fictional Current',2,1),('term-prior','Fictional Prior',1,0)"),
    db.prepare("INSERT INTO admin_grants SELECT 'admin',value,'wing','*' FROM json_each('[\"directory.manage\",\"leadership.manage\",\"events.manage\",\"frontend.read\"]')"),
    db.prepare("INSERT INTO admin_grants VALUES('flight-admin','directory.manage','flight','alpha')"),
    db.prepare("INSERT INTO adapter_sources VALUES(?,'admin-console',1),('sheet','directory-sheet',1)").bind(production?'sheet':'test'),
  ]);
  const env={DB:db,...binding};
  const send=async(input,path='/v1/admin/commands',method='POST')=>{const request=nativeRequest(input,path,method);const res=await mf.dispatchFetch(request.url,{method,headers:Object.fromEntries(request.headers),...(method==='GET'?{}:{body:await request.text()})});return {status:res.status,body:await res.json()};};
  const count=async(table)=>(await db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).first()).count;
  return {db,env,send,count};
}
const profile=()=>({lastName:'Example',firstName:'Cadet',asYear:'AS200',rank:'C/SSgt',role:'Flight Commander',university:'Notre Dame',email:'cadet@example.invalid',phone:'',dorm:'',cipBroadArea:'14 - Engineering',cipCode:'14.0901',afsc:'',homeTown:'',homeState:'',classYear:'2030',dateOfBirth:'2000-01-02',flightPathStatus:'Active 3/4',photoLink:''});
function command(operation='directory.upsert',changes={}) {
  const defaults={
    'directory.upsert':{personId:'person-a',expectedVersion:0,flightId:'alpha',profile:profile()},
    'leadership.upsert':{contactId:'manual-cadre',expectedVersion:0,personId:null,profile:{lastName:'Example',firstName:'Cadre',rank:'Capt',role:'Cadre',email:'cadre@example.invalid',cellPhone:''},reportsTo:'',officePhone:'',officeLocation:'',active:true},
    'event.upsert':{eventId:'event-one',expectedVersion:0,termId:'term-current',eventType:'llab',trainingWeek:1,displayOrder:1,label:'TW-1 LLAB',columnLabel:'LLAB TW-1',expectedGroup:'All Cadets',flightIds:['alpha','bravo'],eligiblePersonIds:[],status:'active',startAt:'2026-01-01T12:00:00.000Z',endAt:'2026-01-01T13:00:00.000Z',location:'Fictional field',notes:''},
  };
  return {commandId:operation,contractVersion:1,environment:'local',generation:1,actor:{principalId:'admin',evidence:'authenticated-confirmation'},source:{kind:'test',resourceKey:'admin-console',submissionId:operation,revision:1},operation,payload:defaults[operation],...changes};
}
function revised(c,revision=2) {const copy=structuredClone(c);copy.commandId+=`-${revision}`;copy.source.revision=revision;copy.payload.expectedVersion=revision-1;return copy;}
const read=extra=>({environment:'local',generation:1,principalId:'admin',...extra});
const effect=extra=>read({workerId:'adapter-one',...extra});

test('roster pages stream the current-version index without rescanning the full semester',async t=>{
  const f=await fixture(t);assert.equal((await f.send(command())).status,200);
  await f.db.batch([
    f.db.prepare("WITH RECURSIVE n(i) AS(SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<100) INSERT INTO people SELECT printf('sample-%03d',i),'Example Cadet' FROM n"),
    f.db.prepare("INSERT INTO directory_profiles SELECT p.person_id,1,'alpha',d.last_name,d.first_name,d.as_year,d.rank,'Cadet',d.university,'',d.phone,d.dorm,d.cip_broad_area,d.cip_code,d.afsc,d.home_town,d.home_state,d.class_year,d.date_of_birth,d.flight_path_status,d.photo_link,d.updated_at FROM people p CROSS JOIN directory_profiles d WHERE p.person_id LIKE 'sample-%' AND d.person_id='person-a'"),
    f.db.prepare("INSERT INTO memberships SELECT person_id,'alpha',1 FROM people WHERE person_id LIKE 'sample-%'"),
  ]);
  const eligiblePersonIds=(await f.db.prepare('SELECT person_id FROM people ORDER BY person_id').all()).results.map(r=>r.person_id);
  for(let i=0;i<8;i++){
    const c=command('event.upsert');c.commandId=`roster-${i}`;c.source.submissionId=c.commandId;c.payload.eventId=c.commandId;c.payload.eligiblePersonIds=eligiblePersonIds;
    assert.equal((await f.send(c)).status,200);
    if(i===0)assert.equal((await f.send(revised(c))).status,200,'old event versions remain excluded');
  }
  let rowsRead=0;
  const DB={prepare:sql=>f.db.prepare(sql),batch:async statements=>{const results=await f.db.batch(statements);rowsRead+=results.reduce((sum,r)=>sum+r.meta.rows_read,0);return results;}};
  const env={...f.env,DB},manifest=await frontendSnapshotPage(env,read({section:'manifest',offset:0,revision:null}));
  const expected=(await f.db.prepare('SELECT m.event_id AS eventId,m.person_id AS personId FROM event_roster_members m JOIN event_details d ON d.event_id=m.event_id AND d.version=m.version ORDER BY m.event_id,m.person_id').all()).results;
  const actual=[];let offset=0,afterRoster;
  do{
    rowsRead=0;const page=await frontendSnapshotPage(env,read({section:'eventRosters',offset,revision:manifest.revision,...(afterRoster?{afterRoster}:{})}));
    if(offset===0)assert(rowsRead<expected.length,`${rowsRead} reads for the first page of ${expected.length} current members`);
    if(afterRoster)assert(rowsRead<page.rows.length+125,`Roster continuation read ${rowsRead} rows for ${page.rows.length} members`);
    afterRoster=page.nextRosterKey;
    if(page.nextOffset!==null)assert.deepEqual(afterRoster,page.rows.at(-1));
    actual.push(...page.rows);offset=page.nextOffset;
  }while(offset!==null);
  assert.deepEqual(actual,expected);assert.equal(actual.length,808);
});

test('attendance reconciliation seeks only reviewed pairs and counts each matching effect once', async t=>{
  const f=await fixture(t);
  assert.equal((await f.send(command())).status,200);
  const event=command('event.upsert');
  event.payload.eligiblePersonIds=['person-a'];
  assert.equal((await f.send(event)).status,200);
  const person=await f.db.prepare("SELECT display_name FROM people WHERE person_id='person-a'").first();
  const target=await f.db.prepare(reconciliationTargetsSql(attendancePairRevision)).bind(JSON.stringify([
    {name:person.display_name,event:event.payload.label},
    {name:person.display_name,event:'Missing Event'},
  ])).all();
  assert.deepEqual(target.results.map(({personId,eventId,eventVersion,baseVersion})=>({personId,eventId,eventVersion,baseVersion})),
    [{personId:'person-a',eventId:'event-one',eventVersion:1,baseVersion:0}]);

  await f.db.batch([
    f.db.prepare("INSERT INTO legacy_import_runs VALUES('run',?,?,?,'fixture','staging',1,'complete',1,1,1,1,1,'{}','2026-01-01','2026-01-01')").bind(...Array(3).fill('a'.repeat(64))),
    f.db.prepare("INSERT INTO legacy_source_occurrences VALUES('run','row',?,'matrix','evidence-only','{}','[]',NULL,'[]')").bind('a'.repeat(64)),
    f.db.prepare("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<1000) INSERT INTO people SELECT printf('reconciliation-%04d',i),'Out of scope' FROM n"),
    f.db.prepare("INSERT INTO legacy_attendance_baselines SELECT person_id,person_id,'event-one',NULL,'run','row',7 FROM people"),
  ]);
  const scope=JSON.stringify([...target.results,...target.results,{personId:'missing',eventId:'event-one'}]);
  const baselines=await f.db.prepare(`SELECT f.person_id ${reconciliationPairsFrom('legacy_attendance_baselines')}`).bind(scope).all();
  assert.deepEqual(baselines.results,[{person_id:'person-a'}]);
  assert(baselines.meta.rows_read<25,`Pair lookup read ${baselines.meta.rows_read} rows`);
  const effects=await f.db.prepare(reconciliationEffectCountsSql).bind(JSON.stringify([event.commandId,event.commandId])).all();
  assert.deepEqual(effects.results,[{state:'pending',n:1}]);
});

// Contract tests cover unsafe or unsupported identity changes before any SQL runs.
test('admin contract rejects unsupported fields, invalid dates, forms, retired events and contradictory profile state',()=>{
  const valid=command();assert.deepEqual(parseAdminCommand(valid),valid);assert.equal(operationallyActive(profile()),true);
  const cases=[c=>{c.payload.profile.asYear='Unknown';},c=>{c.payload.profile.dateOfBirth='2001-02-29';},c=>{c.payload.profile.photoLink='javascript:alert(1)';},c=>{c.source.kind='form';},c=>{c.payload.flightId=null;},c=>{c.payload.untrusted=true;}];
  for(const change of cases){const bad=command();change(bad);assert.throws(()=>parseAdminCommand(bad),{code:'INVALID_COMMAND'});}
  const retired=command('event.upsert');retired.payload.eventType='third-hour';assert.throws(()=>parseAdminCommand(retired),{code:'INVALID_COMMAND'});
  const linked=command('leadership.upsert');linked.payload.personId='person-a';assert.throws(()=>parseAdminCommand(linked),{code:'INVALID_COMMAND'});
});

test('Directory creates one stable profile, membership history, audit, receipt and two bounded refresh intents',async t=>{
  const f=await fixture(t);const c=command();const first=await f.send(c);assert.equal(first.status,200,JSON.stringify(first.body));
  assert.deepEqual(first.body.result,{targetId:'person-a',version:1});
  for(const table of ['people','directory_profiles','memberships','directory_membership_history','admin_commands','admin_audit_events'])assert.equal(await f.count(table),1,table);
  assert.equal(await f.count('admin_effects'),2);assert.equal(await f.count('command_assertions'),0);
  assert.equal((await f.db.prepare("SELECT roster_version FROM organizational_units WHERE unit_id='alpha'").first()).roster_version,2);
  assert.deepEqual(await f.send(c),first);assert.equal(await f.count('admin_effects'),2);
  const conflict=structuredClone(c);conflict.payload.profile.firstName='Changed';assert.equal((await f.send(conflict)).status,409);
  const sourceReuse=structuredClone(c);sourceReuse.commandId='new-id';assert.equal((await f.send(sourceReuse)).status,409);
});

test('transfers require both Flight scopes and bump both roster versions; inactive cadets retain prior data',async t=>{
  const f=await fixture(t);const c=command();c.actor.principalId='flight-admin';assert.equal((await f.send(c)).status,200);
  const move=revised(c);move.payload.flightId='bravo';assert.equal((await f.send(move)).status,403);
  await f.db.prepare("INSERT INTO admin_grants VALUES('flight-admin','directory.manage','flight','bravo')").run();
  assert.equal((await f.send(move)).status,200);
  assert.deepEqual((await f.db.prepare('SELECT unit_id,active FROM memberships ORDER BY unit_id').all()).results,[{unit_id:'alpha',active:0},{unit_id:'bravo',active:1}]);
  const stale=revised(c,3);stale.payload.expectedVersion=1;assert.equal((await f.send(stale)).status,409);
  const inactive=revised(move,3);inactive.payload.profile.flightPathStatus='Commissioned';assert.equal((await f.send(inactive)).status,200);
  assert.equal(await f.count('people'),1);assert.equal((await f.db.prepare('SELECT SUM(active) AS active FROM memberships').first()).active,0);
  assert.equal(await f.count('directory_membership_history'),3);
});

test('replay and receipt retrieval honor grant, principal and source revocation',async t=>{
  const f=await fixture(t);const c=command();assert.equal((await f.send(c)).status,200);
  assert.equal((await f.send(null,'/v1/admin/commands/directory.upsert?principalId=admin','GET')).status,200);
  await f.db.prepare("DELETE FROM admin_grants WHERE capability='directory.manage'").run();
  assert.equal((await f.send(c)).status,403);assert.equal((await f.send(null,'/v1/admin/commands/directory.upsert?principalId=admin','GET')).status,404);
  await f.db.prepare("INSERT INTO admin_grants VALUES('admin','directory.manage','wing','*')").run();
  await f.db.prepare("UPDATE adapter_sources SET active=0").run();assert.equal((await f.send(c)).status,403);
  await f.db.prepare("UPDATE adapter_sources SET active=1").run();await f.db.prepare("UPDATE principals SET active=0 WHERE principal_id='admin'").run();assert.equal((await f.send(c)).status,403);
});

test('manual Leadership is preserved while Directory-linked contact identity and role follow the current profile',async t=>{
  const f=await fixture(t);const c=command();assert.equal((await f.send(c)).status,200);
  assert.equal((await f.send(command('leadership.upsert'))).status,200);
  const linked=command('leadership.upsert',{commandId:'link-contact',source:{kind:'test',resourceKey:'admin-console',submissionId:'link-contact',revision:1},payload:{contactId:'cadet-contact',expectedVersion:0,personId:'person-a',profile:null,reportsTo:'Blue Squadron Commander',officePhone:'',officeLocation:'',active:true}});
  assert.equal((await f.send(linked)).status,200);
  let view=(await f.send(read(),'/v1/admin/snapshot')).body;
  assert.equal(view.leadership.length,2);assert.equal(view.leadership.find(r=>r.personId==='person-a').role,'Alpha Flight Commander');
  const rename=revised(c);rename.payload.profile.firstName='New Name';assert.equal((await f.send(rename)).status,200);
  view=(await f.send(read(),'/v1/admin/snapshot')).body;assert.equal(view.leadership.find(r=>r.personId==='person-a').firstName,'New Name');
  assert.equal(view.leadership.find(r=>r.personId==='person-a').reportsTo,'Blue Squadron Commander');
  const remove=revised(c,3);remove.payload.profile.role='';assert.equal((await f.send(remove)).status,200);
  view=(await f.send(read(),'/v1/admin/snapshot')).body;assert.equal(view.leadership.length,1);assert.equal(view.leadership[0].contactId,'manual-cadre');
});

test('events preserve ID and term, update explicit Flight scope, cancel without deleting evidence, and reject stale edits',async t=>{
  const f=await fixture(t);const c=command('event.upsert');assert.equal((await f.send(c)).status,200);
  const edit=revised(c);edit.payload.flightIds=['bravo'];edit.payload.status='cancelled';assert.equal((await f.send(edit)).status,200);
  assert.equal(await f.count('events'),1);assert.equal((await f.db.prepare('SELECT active FROM events').first()).active,0);
  assert.equal(await f.count('event_units'),1);assert.equal(await f.count('admin_effects'),4);
  const moveTerm=revised(c,3);moveTerm.payload.termId='term-prior';assert.equal((await f.send(moveTerm)).status,409);
  const stale=revised(c,4);stale.payload.expectedVersion=1;assert.equal((await f.send(stale)).status,409);
  const wingOnly=revised(c,5);wingOnly.actor.principalId='flight-admin';assert.equal((await f.send(wingOnly)).status,403);
});

test('late grant revocation and audit write failure roll back the entire administrative batch',async t=>{
  const f=await fixture(t);let batches=0;
  const DB={prepare:sql=>f.db.prepare(sql),batch:async statements=>{
    batches++;if(batches===3)await f.db.prepare("DELETE FROM admin_grants WHERE capability='directory.manage'").run();
    return f.db.batch(statements);
  }};
  const raced=await worker.fetch(nativeRequest(command()),{...f.env,DB});assert.equal(raced.status,409);
  for(const table of ['people','directory_profiles','admin_commands','admin_audit_events','admin_effects'])assert.equal(await f.count(table),0,table);
  await f.db.prepare("INSERT INTO admin_grants VALUES('admin','directory.manage','wing','*')").run();
  await f.db.prepare("CREATE TRIGGER reject_audit BEFORE INSERT ON admin_audit_events BEGIN SELECT RAISE(ABORT,'fixture-audit-failure'); END").run();
  const failed=await f.send(command());assert.equal(failed.status,409);
  for(const table of ['people','directory_profiles','admin_commands','admin_audit_events','admin_effects'])assert.equal(await f.count(table),0,table);
});

test('snapshot is one coherent bounded read with causal fact order and remains readable while mutations are paused',async t=>{
  const f=await fixture(t);assert.equal((await f.send(command())).status,200);assert.equal((await f.send(command('event.upsert'))).status,200);
  await f.db.batch([f.db.prepare("INSERT INTO access_grants VALUES('admin','attendance.report','alpha','unit')"),f.db.prepare("INSERT INTO adapter_sources VALUES('test','attendance-console',1)")]);
  const attendance={commandId:'attendance-one',contractVersion:1,environment:'local',generation:1,actor:{principalId:'admin',evidence:'authenticated-confirmation'},source:{kind:'test',resourceKey:'attendance-console',submissionId:'attendance-one',revision:1},operation:'attendance.report',payload:{reportId:'report-one',eventId:'event-one',unitId:'alpha',rosterVersion:2,coveredPersonIds:['person-a'],presentPersonIds:['person-a'],completeness:'complete'}};
  assert.equal((await f.send(attendance,'/v1/commands')).status,200);
  await f.db.prepare('UPDATE system_control SET accepting_commands=0').run();
  const result=await f.send(read(),'/v1/admin/snapshot');assert.equal(result.status,200);assert.deepEqual(result.body.revision,{operations:1,administration:2});
  assert.equal(result.body.observations[0].order,1);assert.deepEqual(result.body.diagnostics,[]);
  assert.equal((await f.send(revised(command()))).status,403);
  assert.equal((await f.send(read({principalId:'outsider'}),'/v1/admin/snapshot')).status,403);
});

test('effects project fresh snapshots, serialize each kind, reject stolen or expired claims and remain pending until acknowledgement',async t=>{
  const f=await fixture(t);const c=command();c.commandId='x'.repeat(128);assert.equal((await f.send(c)).status,200);
  const claim=await f.send(effect({kind:'frontend.refresh'}),'/v1/admin/effects/claim');assert.equal(claim.status,200);assert.ok(claim.body.effect.effectId.length<=128);
  const key={effectId:claim.body.effect.effectId,claimToken:claim.body.effect.claimToken};
  const projected=await f.send(effect(key),'/v1/admin/effects/project');assert.equal(projected.status,200);assert.equal(projected.body.snapshot.people.length,1);
  assert.equal((await f.send(effect({...key,claimToken:'wrong'}),'/v1/admin/effects/ack')).status,409);
  assert.equal((await f.send(effect(key),'/v1/admin/effects/ack')).status,200);
  const second=(await f.send(effect({kind:'forms.refresh'}),'/v1/admin/effects/claim')).body.effect;
  await f.db.prepare("UPDATE admin_effects SET lease_expires_at='2000-01-01T00:00:00.000Z' WHERE state='leased'").run();
  assert.equal((await f.send(effect({effectId:second.effectId,claimToken:second.claimToken}),'/v1/admin/effects/ack')).status,409);
  assert.equal((await f.send(effect({kind:'frontend.refresh'}),'/v1/admin/effects/claim')).body.effect,null);
});

test('concurrent identical administrative deliveries commit once and return the same receipt',async t=>{
  const f=await fixture(t);const result=await Promise.all([f.send(command()),f.send(command())]);
  assert.deepEqual(result.map(r=>r.status),[200,200]);assert.deepEqual(result[0],result[1]);assert.equal(await f.count('admin_audit_events'),1);
});

test('command IDs cannot collide across the operational and administrative ledgers',async t=>{
  const f=await fixture(t);assert.equal((await f.send(command())).status,200);assert.equal((await f.send(command('event.upsert'))).status,200);
  await f.db.prepare("INSERT INTO access_grants VALUES('admin','attendance.report','alpha','unit')").run();
  const operational={commandId:'shared-id',contractVersion:1,environment:'local',generation:1,actor:{principalId:'admin',evidence:'authenticated-confirmation'},source:{kind:'test',resourceKey:'admin-console',submissionId:'presence-source',revision:1},operation:'attendance.report',payload:{reportId:'presence-report',eventId:'event-one',unitId:'alpha',rosterVersion:2,coveredPersonIds:['person-a'],presentPersonIds:['person-a'],completeness:'complete'}};
  assert.equal((await f.send(operational,'/v1/commands')).status,200);
  const admin=revised(command());admin.commandId='shared-id';assert.equal((await f.send(admin)).status,409);
  admin.commandId='administrative-id';assert.equal((await f.send(admin)).status,200);
  operational.commandId='administrative-id';operational.source.submissionId='another-presence-source';operational.payload.reportId='another-report';operational.payload.rosterVersion=3;
  assert.equal((await f.send(operational,'/v1/commands')).status,409);assert.equal(await f.count('attendance_reports'),1);
});

async function correctionFixture(t) {
  const f = await fixture(t);
  assert.equal((await f.send(command())).status, 200);
  const eventCommand = command('event.upsert');
  eventCommand.payload.eligiblePersonIds = ['person-a'];
  assert.equal((await f.send(eventCommand)).status, 200);
  await f.db.batch([
    f.db.prepare("INSERT INTO admin_grants VALUES('admin','attendance.correct','wing','*'),('flight-admin','attendance.correct','flight','alpha')"),
    f.db.prepare("INSERT INTO access_grants VALUES('admin','attendance.report','alpha','unit'),('admin','excusal.submit','alpha','unit'),('admin','excusal.decide','alpha','unit')"),
  ]);
  const base = {contractVersion:1,environment:'local',generation:1,actor:{principalId:'admin',evidence:'authenticated-confirmation'},source:{kind:'test',resourceKey:'admin-console',submissionId:'correction-one',revision:1}};
  const correction = { ...base, commandId:'correction-one',operation:'attendance.correct',payload:{personId:'person-a',eventId:'event-one',expectedBaseVersion:0,expectedEventVersion:1,code:'T',reason:'Fictional authorized correction.'}};
  const attendance = {...base,commandId:'presence-one',source:{...base.source,submissionId:'presence-one'},operation:'attendance.report',payload:{reportId:'report-one',eventId:'event-one',unitId:'alpha',rosterVersion:2,coveredPersonIds:['person-a'],presentPersonIds:['person-a'],completeness:'complete'}};
  return {...f,correction,attendance,eventCommand};
}

test('correction appends one causal audit and receipt; explicit clear retains original presence and can be replayed', async t => {
  const f = await correctionFixture(t);
  assert.equal((await f.send(f.attendance,'/v1/commands')).status,200);
  f.correction.payload.expectedBaseVersion=1;
  const result=await f.send(f.correction);
  assert.equal(result.status,200,JSON.stringify(result.body));
  assert.deepEqual(result.body.result,{personId:'person-a',eventId:'event-one',version:2,code:'T'});
  assert.equal(await f.count('attendance_corrections'),1);assert.equal(await f.count('attendance_observations'),1);
  assert.equal(await f.count('admin_commands'),2);assert.equal(await f.count('admin_audit_events'),2);
  assert.equal(await f.count('operation_commands'),2);assert.equal(await f.count('audit_events'),2);
  assert.deepEqual(await f.send(f.correction),result);
  assert.deepEqual(await f.send(null,'/v1/admin/commands/correction-one?principalId=admin','GET'),result);
  const clear=structuredClone(f.correction);clear.commandId='correction-clear';clear.source.submissionId='correction-clear';clear.payload.expectedBaseVersion=2;clear.payload.code=null;
  assert.equal((await f.send(clear)).status,200);
  const view=(await f.send(read(),'/v1/admin/snapshot')).body;
  assert.deepEqual(view.attendanceVersions,[{personId:'person-a',eventId:'event-one',version:3}]);
  assert.deepEqual(view.corrections.map(c=>[c.order,c.code]),[[2,'T'],[3,null]]);
  assert.equal(view.observations[0].code,'P');assert.equal(view.events[0].eligiblePersonIds[0],'person-a');
  assert.equal((await f.db.prepare('SELECT observed_code FROM attendance_current').first()).observed_code,'P');
});

test('reviewed baseline changes invalidate stale sheet and panel edits and combine with the original audit order', async t => {
  const f = await correctionFixture(t);
  const target = {personId:'person-a',eventId:'event-one'};
  async function seedBaseline(id, revision, code) {
    const manifest = revision === null ? {} : {kind:'reviewed-incremental-staging-refresh',administrationRevision:revision};
    const sha = createHash('sha256').update(id).digest('hex');
    await f.db.batch([
      f.db.prepare(`INSERT INTO legacy_import_runs VALUES(?,?,?,?,'fixture','staging',1,'complete',
        1,1,1,1,1,?,'2026-01-01','2026-01-01')`).bind(id,sha,sha,sha,JSON.stringify(manifest)),
      f.db.prepare("INSERT INTO legacy_source_occurrences VALUES(?,'row',?,'matrix','evidence-only','{}','[]',NULL,'[]')").bind(id,sha),
      f.db.prepare(`INSERT INTO legacy_attendance_baselines VALUES('baseline','person-a','event-one',?,?,'row',7)
        ON CONFLICT(person_id,event_id) DO UPDATE SET import_run_id=excluded.import_run_id,code=excluded.code`).bind(code,id),
    ]);
  }
  async function verifyReaders(expected) {
    const {body:snapshot,status} = await f.send(read(),'/v1/admin/snapshot');
    assert.equal(status,200);
    const versions = [{...target,version:expected}];
    assert.deepEqual(snapshot.attendanceVersions,versions);
    for (const path of ['/v1/admin/panel/page','/v1/admin/snapshot/page']) {
      const manifest = await f.send(read({section:'manifest',revision:null,offset:0,sections:['legacyBaselines','corrections']}),path);
      assert.equal(manifest.status,200,JSON.stringify(manifest.body));
      const facts = [];
      for (const section of ['legacyBaselines','corrections']) {
        const page = await f.send(read({section,revision:manifest.body.revision,offset:0}),path);
        assert.equal(page.status,200,JSON.stringify(page.body));
        facts.push(...page.body.rows);
      }
      assert.deepEqual(frontendAttendanceVersions(facts),versions);
    }
    const authorization = await f.send(read({operation:'attendance.correct',target}),'/v1/admin/panel/authorize');
    assert.equal(authorization.status,200,JSON.stringify(authorization.body));
    assert.equal(authorization.body.current.expectedBaseVersion,expected);
    return snapshot;
  }
  await seedBaseline('original',null,'A');
  await verifyReaders(0);
  await seedBaseline('changed',7,'N/A');
  const refreshed = await verifyReaders(8);
  assert.equal(refreshed.legacyBaselines[0].code,'N/A');
  assert.equal((await f.send(f.correction)).status,409);
  assert.equal(await f.count('attendance_corrections'),0);
  f.correction.payload.expectedBaseVersion = 8;
  f.correction.payload.code = null;
  const clear = await f.send(f.correction);
  assert.equal(clear.status,200,JSON.stringify(clear.body));
  assert.equal(clear.body.result.version,9);
  assert.equal((await verifyReaders(9)).corrections[0].order,1);
  await seedBaseline('later',9,null);
  assert.equal((await verifyReaders(11)).legacyBaselines[0].code,null);
  assert.deepEqual(await f.send(f.correction),clear);
  const stale = structuredClone(f.correction);
  stale.commandId = stale.source.submissionId = 'later-edit';
  stale.payload.expectedBaseVersion = 9;
  stale.payload.code = 'P';
  assert.equal((await f.send(stale)).status,409);
  assert.equal(await f.count('attendance_corrections'),1);
});

test('correction base versions change on requests and decisions and never erase a newer authoritative change', async t => {
  const f=await correctionFixture(t);
  async function currentCode() {
    const {body} = await f.send(read(), '/v1/admin/snapshot');
    const report = buildFrontendReporting(snapshotToFrontendReportingInput(body, '2026-01-02'));
    return report.matrices.find(matrix => matrix.termId === 'term-current').rows[0].cells[0].effectiveCode;
  }
  const submit={...f.attendance,commandId:'request-one',source:{...f.attendance.source,submissionId:'request-one'},operation:'excusal.submit',payload:{requestId:'request-one',eventId:'event-one',personId:'person-a',requestedOutcome:'E',reason:'Fictional reason.'}};
  const submitted = await f.send(submit,'/v1/commands');
  assert.equal(submitted.status,200);
  assert.equal(await currentCode(), 'R');
  assert.equal((await f.send(f.correction)).status,409);
  f.correction.payload.expectedBaseVersion=1;
  const decision={...f.attendance,commandId:'decision-one',source:{...f.attendance.source,submissionId:'decision-one'},operation:'excusal.decide',payload:{requestId:'request-one',expectedVersion:1,decision:'Approved',reason:'Fictional decision.'}};
  const approved = await f.send(decision,'/v1/commands');
  assert.equal(approved.status,200);
  assert.deepEqual(await f.send(submit,'/v1/commands'), submitted);
  assert.equal(await currentCode(), 'E');
  assert.equal((await f.send(f.correction)).status,409);
  f.correction.payload.expectedBaseVersion=2;
  f.correction.payload.code=null;
  assert.equal((await f.send(f.correction)).status,200);
  assert.deepEqual(await f.send(decision,'/v1/commands'), approved);
  assert.deepEqual(await f.send(submit,'/v1/commands'), submitted);
  assert.equal(await currentCode(), null);
  assert.equal(await f.count('audit_events'),3);
  assert.equal((await f.send(read(),'/v1/admin/snapshot')).body.attendanceVersions[0].version,3);
});

test('event roster history survives Directory transfer, event edits preserve captured profiles, and old event versions reject corrections', async t => {
  const f=await correctionFixture(t);
  const move=revised(command());move.payload.flightId='bravo';move.payload.profile.lastName='New Name';
  assert.equal((await f.send(move)).status,200);
  const edit=revised(f.eventCommand);edit.payload.notes='Fictional updated location notes.';
  assert.equal((await f.send(edit)).status,200);
  const captured=(await f.db.prepare('SELECT version,flight_id,last_name FROM event_roster_members ORDER BY version').all()).results;
  assert.deepEqual(captured,[{version:1,flight_id:'alpha',last_name:'Example'},{version:2,flight_id:'alpha',last_name:'Example'}]);
  assert.equal((await f.send(f.correction)).status,409);
  f.correction.payload.expectedEventVersion=2;f.correction.actor.principalId='flight-admin';
  assert.equal((await f.send(f.correction)).status,200);
  const snapshot=(await f.send(read(),'/v1/admin/snapshot')).body;
  assert.equal(snapshot.people[0].flightId,'bravo');assert.deepEqual(snapshot.events[0].eligiblePersonIds,['person-a']);
  assert.equal(snapshot.terms.find(t=>t.isCurrent).roster[0].lastName,'New Name');
});

test('a delayed Google response cannot replace a newer correction and an accepted response can still be retried', async t => {
  const f = await correctionFixture(t);
  await f.db.prepare("INSERT INTO adapter_sources VALUES('form','attendance-form',1)").run();
  const formId = 'form-fixture', resourceKey = 'attendance-form', editionId = 'form-edition';
  const references = {
    aaaaaaaaaaaa: {editionId, questionId:'event', kind:'event', eventId:'event-one', expectedEventVersion:1},
    bbbbbbbbbbbb: {editionId, questionId:'flight', kind:'scope', unitId:'alpha', rosterVersion:2, coveredPersonIds:['person-a']},
    cccccccccccc: {editionId, questionId:'present', kind:'person', personId:'person-a'},
  };
  function nativeCommand(responseId, lastSubmittedTime) {
    return commandsFromManagedForm({
      submission: {formId, responseId, lastSubmittedTime, verifiedResponder:true, respondentEmail:'fixture@example.invalid',
        answers:{event:'Event [sr:aaaaaaaaaaaa]', flight:'Flight [sr:bbbbbbbbbbbb]', present:['Cadet [sr:cccccccccccc]'], completeness:'complete'}},
      binding: {formId, resourceKey, kind:'attendance', events:['event'], scope:['flight'], present:['present'], completeness:'completeness'},
      editions: {[editionId]:{editionId, generation:1, formId, resourceKey, references}},
      config: {environment:'local', generation:1},
      principals: [{email:'fixture@example.invalid', principalId:'admin'}],
      signer: {sha256: text => createHash('sha256').update(text).digest('hex')},
    })[0];
  }
  f.correction.payload.code = 'N/A';
  assert.equal((await f.send(f.correction)).status, 200);
  const delayed = nativeCommand('arrived-late', new Date(Date.now()-30000).toISOString());
  const blocked = await f.send(delayed, '/v1/commands');
  assert.equal(blocked.body.error.code, 'PRECONDITION_CONFLICT');
  assert.equal(await f.count('attendance_observations'), 0);
  assert.equal(await f.count('audit_events'), 1);
  const {body} = await f.send(read(), '/v1/admin/snapshot');
  const current = buildFrontendReporting(snapshotToFrontendReportingInput(body,'2026-01-02')).matrices.find(m=>m.termId==='term-current');
  assert.equal(current.rows[0].cells[0].effectiveCode, 'N/A');
  const newer = nativeCommand('genuinely-later', new Date().toISOString());
  const accepted = await f.send(newer, '/v1/commands');
  assert.equal(accepted.status, 200);
  const clear = structuredClone(f.correction);
  clear.commandId = clear.source.submissionId = 'later-clear';
  clear.payload.expectedBaseVersion = 2;
  clear.payload.code = null;
  assert.equal((await f.send(clear)).status, 200);
  assert.deepEqual(await f.send(newer, '/v1/commands'), accepted);
  assert.equal(await f.count('attendance_observations'), 1);
  assert.equal(await f.count('audit_events'), 3);
});

test('event roster validation rejects unknown people and preserves an explicitly empty roster', async t => {
  const f=await fixture(t);const eventCommand=command('event.upsert');eventCommand.payload.eligiblePersonIds=['not-a-person'];
  assert.equal((await f.send(eventCommand)).status,409);assert.equal(await f.count('events'),0);
  eventCommand.payload.eligiblePersonIds=[];assert.equal((await f.send(eventCommand)).status,200);
  const snapshot=(await f.send(read(),'/v1/admin/snapshot')).body;assert.deepEqual(snapshot.events[0].eligiblePersonIds,[]);
});

test('correction authority revocation blocks replay and audit failure rolls back registry, receipt, evidence and effect', async t => {
  const f=await correctionFixture(t);
  await f.db.prepare("CREATE TRIGGER reject_correction_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'fixture-correction-audit'); END").run();
  assert.equal((await f.send(f.correction)).status,500);
  for(const table of ['attendance_corrections','operation_commands','audit_events'])assert.equal(await f.count(table),0);
  assert.equal(await f.count('command_registry'),2);
  await f.db.prepare('DROP TRIGGER reject_correction_audit').run();
  assert.equal((await f.send(f.correction)).status,200);
  await f.db.prepare("DELETE FROM admin_grants WHERE capability='attendance.correct'").run();
  assert.equal((await f.send(f.correction)).status,403);
  assert.equal((await f.send(null,'/v1/admin/commands/correction-one?principalId=admin','GET')).status,404);
});

test('a canceled event or queued roster rejects fresh edits and preserves earlier correction receipts', async t => {
  const f = await correctionFixture(t);
  const accepted = await f.send(f.correction);
  assert.equal(accepted.status, 200);
  const next = structuredClone(f.correction);
  next.commandId = next.source.submissionId = 'next-edit';
  next.payload.expectedBaseVersion = accepted.body.result.version;
  next.payload.code = null;
  await f.db.batch([
    f.db.prepare('INSERT INTO event_roster_policies VALUES(?,1,?,1,?,?,?,?,NULL)')
      .bind('event-one','current-active-flight-v1','["alpha"]','event.upsert','admin','2026-01-01T00:00:00.000Z'),
    f.db.prepare('INSERT INTO event_roster_refresh_work VALUES(?,?,?)')
      .bind('event-one','event.upsert','2026-01-01T00:00:00.000Z'),
  ]);
  assert.equal((await f.send(next)).body.error.code, 'CORRECTION_CONFLICT');
  assert.deepEqual(await f.send(f.correction), accepted);
  const cancel = revised(f.eventCommand);
  cancel.payload.status = 'cancelled';
  assert.equal((await f.send(cancel)).status, 200);
  assert.equal(await f.count('event_roster_refresh_work'), 0);
  next.payload.expectedEventVersion = 2;
  assert.equal((await f.send(next)).body.error.code, 'CORRECTION_CONFLICT');
  assert.deepEqual(await f.send(f.correction), accepted);
  assert.equal(await f.count('attendance_corrections'), 1);
  assert.equal(await f.count('audit_events'), 1);
  // A reviewed correction against the retained event is still possible after term rollover.
  await f.db.batch([
    f.db.prepare("UPDATE terms SET is_current=0 WHERE term_id='term-current'"),
    f.db.prepare("INSERT INTO terms VALUES('next','Following term',3,1)"),
  ]);
  assert.equal((await f.send(next)).status, 200);
  assert.equal((await f.db.prepare("SELECT active FROM events WHERE event_id='event-one'").first()).active, 0);
});

test('a failed bulk-fill cell keeps the original command retryable across quota and interrupted batch responses', async t => {
  const f = await correctionFixture(t);
  const next = structuredClone(f.correction);
  next.payload.code = 'N/A';
  let afterBatch = false, afterFailureReads = 0;
  const limitedDb = {
    prepare(sql) {
      if (afterBatch) afterFailureReads++;
      return f.db.prepare(sql);
    },
    async batch() {
      afterBatch = true;
      throw new Error("D1_ERROR: daily row write limit reached");
    },
  };
  const limited = await worker.fetch(nativeRequest(next), {...f.env, DB:limitedDb});
  assert.equal(limited.status, 503);
  assert.equal((await limited.json()).error.code, 'SERVICE_LIMIT_REACHED');
  assert.equal(afterFailureReads, 0);
  assert.equal(await f.count('attendance_corrections'), 0);

  const interrupted = {
    prepare: sql => f.db.prepare(sql),
    async batch(statements) {
      await f.db.batch(statements);
      throw new Error('Response lost after commit');
    },
  };
  const recovered = await worker.fetch(nativeRequest(next), {...f.env, DB:interrupted});
  assert.equal(recovered.status, 200);
  const receipt = await recovered.json();
  assert.deepEqual((await f.send(next)).body, receipt);
  assert.equal(receipt.result.code, 'N/A');
  assert.equal(await f.count('attendance_corrections'), 1);
  assert.equal(await f.count('audit_events'), 1);
});

test('correction concurrent delivery commits once and stored source identity prevents duplicate edits', async t => {
  const f=await correctionFixture(t);
  const results=await Promise.all([f.send(f.correction),f.send(f.correction)]);
  assert.deepEqual(results.map(r=>r.status),[200,200]);assert.deepEqual(results[0],results[1]);
  const other=structuredClone(f.correction);other.commandId='different-id';other.payload.expectedBaseVersion=1;
  assert.equal((await f.send(other)).status,409);
  assert.equal(await f.count('attendance_corrections'),1);assert.equal(await f.count('audit_events'),1);
});

test('late correction grant revocation and a racing request both reject the stale mutation atomically', async t => {
  const f = await correctionFixture(t);
  let calls = 0;
  const revoked = {
    prepare: sql => f.db.prepare(sql),
    batch: async statements => {
      if (calls++ === 0) await f.db.prepare("DELETE FROM admin_grants WHERE capability='attendance.correct'").run();
      return f.db.batch(statements);
    },
  };
  assert.equal((await worker.fetch(nativeRequest(f.correction), {...f.env, DB:revoked})).status,409);
  assert.equal(await f.count('attendance_corrections'),0);
  await f.db.prepare("INSERT INTO admin_grants VALUES('admin','attendance.correct','wing','*')").run();
  const request={...f.attendance,commandId:'racing-request',source:{...f.attendance.source,submissionId:'racing-request'},operation:'excusal.submit',payload:{requestId:'racing-request',eventId:'event-one',personId:'person-a',requestedOutcome:'E',reason:'Fictional concurrent request.'}};
  calls=0;
  const changed = {
    prepare: sql => f.db.prepare(sql),
    batch: async statements => {
      if (calls++ === 0) assert.equal((await f.send(request,'/v1/commands')).status,200);
      return f.db.batch(statements);
    },
  };
  assert.equal((await worker.fetch(nativeRequest(f.correction), {...f.env, DB:changed})).status,409);
  assert.equal(await f.count('attendance_corrections'),0);assert.equal(await f.count('excusal_records'),1);
  assert.equal(await f.count('command_registry'),3);
});

test('linked Leadership separates publication and command versions and hashes maximum-length person IDs', async t => {
  const f = await fixture(t);
  const c = command(); c.payload.personId='p'.repeat(128);
  assert.equal((await f.send(c)).status,200);
  let row=(await f.send(read(),'/v1/admin/snapshot')).body.leadership[0];
  const originalId=row.contactId;
  assert.match(originalId,/^cadet:[a-f0-9]{64}$/);
  assert.deepEqual([row.profileVersion,row.contactVersion,row.publicationVersion],[1,0,1]);
  const rename=revised(c);rename.payload.profile.firstName='Changed';assert.equal((await f.send(rename)).status,200);
  row=(await f.send(read(),'/v1/admin/snapshot')).body.leadership[0];
  assert.equal(row.contactId,originalId);assert.deepEqual([row.profileVersion,row.contactVersion,row.publicationVersion],[2,0,2]);
  const contact=command('leadership.upsert',{payload:{contactId:originalId,personId:c.payload.personId,profile:null,expectedVersion:0,reportsTo:'Wing Commander',officePhone:'',officeLocation:'',active:true}});
  assert.equal((await f.send(contact)).status,200);
  row=(await f.send(read(),'/v1/admin/snapshot')).body.leadership[0];
  assert.deepEqual([row.profileVersion,row.contactVersion,row.publicationVersion],[2,1,3]);
});

async function notificationFixture(t) {
  const f=await correctionFixture(t);
  await f.db.prepare("INSERT INTO admin_grants VALUES('admin','notifications.manage','wing','*')").run();
  const plan={...f.correction,commandId:'notice-plan-one',operation:'notifications.plan',source:{...f.correction.source,submissionId:'notice-plan-one'},payload:{kind:'scheduled',asOf:'2026-01-01T10:00:00.000Z',requestId:null}};
  return {...f,plan};
}
const noticePath='/v1/admin/notifications/plan';

test('notification HTTP planning persists terminal suppressed intents with trusted routing and deterministic keys',async t=>{
  const f=await notificationFixture(t);
  const first=await f.send(f.plan,noticePath);assert.equal(first.status,200,JSON.stringify(first.body));
  assert.deepEqual(first.body.result,{planned:2,created:2,suppressed:2,missingRouting:1});
  assert.equal(await f.count('notification_intents'),2);assert.equal(await f.count('notification_attempts'),0);
  const notices=(await f.db.prepare('SELECT state,to_json,cc_json FROM notification_intents ORDER BY scope_id').all()).results;
  assert.ok(notices.every(n=>n.state==='suppressed'));assert.deepEqual(JSON.parse(notices[0].to_json),['cadet@example.invalid']);
  assert.deepEqual(await f.send(f.plan,noticePath),first);
  const newRun=structuredClone(f.plan);newRun.commandId='notice-plan-two';newRun.source.submissionId='notice-plan-two';
  assert.equal((await f.send(newRun,noticePath)).body.result.created,0);assert.equal(await f.count('notification_intents'),2);
  const forged=structuredClone(newRun);forged.payload.mode='live';assert.equal((await f.send(forged,noticePath)).status,400);
  const injected=structuredClone(newRun);injected.payload.to=['attacker@example.invalid'];assert.equal((await f.send(injected,noticePath)).status,400);
  const status=await f.send(read(),'/v1/admin/notifications/status');assert.equal(status.status,200);assert.equal(status.body.deliveryEnabled,false);
  assert.deepEqual(status.body.states,[{state:'suppressed',count:2}]);assert.equal(JSON.stringify(status.body).includes('@'),false);
});

test('recent mail exposes bounded delivery metadata only to current Wing administrators', async t => {
  const f = await notificationFixture(t);
  const path = '/v1/admin/notifications/recent';
  assert.equal((await f.send(f.plan, noticePath)).status, 200);
  await f.db.prepare("UPDATE notification_intents SET state='sent',body='Private message text' WHERE recipient_count>0").run();
  const sent = await f.db.prepare("SELECT notice_id FROM notification_intents WHERE state='sent'").first();
  await f.db.prepare("UPDATE notification_intents SET generation=2 WHERE notice_id<>?").bind(sent.notice_id).run();

  const view = await f.send(read(), path);
  assert.equal(view.status, 200, JSON.stringify(view.body));
  assert.equal(view.body.messages.length, 1);
  assert.equal(view.body.messages[0].noticeId, sent.notice_id);
  assert.equal(view.body.messages[0].state, 'sent');
  assert.deepEqual(view.body.messages[0].to, ['cadet@example.invalid']);
  assert.equal(view.body.more, false);
  assert.doesNotMatch(JSON.stringify(view.body), /Private message text|payloadHash|replyTo/);

  assert.equal((await f.send(read({principalId:'flight-admin'}), path)).status, 403);
  await f.db.prepare("DELETE FROM admin_grants WHERE principal_id='admin' AND capability='attendance.correct'").run();
  assert.equal((await f.send(read(), path)).status, 403);
});

test('mail searches older recipients and subjects, combines filters, and pages through tied sort keys', async t => {
  const f = await notificationFixture(t);
  const path = '/v1/admin/notifications/recent';
  assert.equal((await f.send(f.plan, noticePath)).status, 200);
  await f.db.batch([
    f.db.prepare("UPDATE notification_intents SET generation=2"),
    f.db.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<63)
      INSERT INTO notification_intents (notice_id,notice_key,policy_version,kind,scope_id,local_date,environment,generation,mode,state,
        blocked_reason,to_json,cc_json,subject,body,payload_hash,recipe_json,recipient_count,origin_command_id,created_at,updated_at)
      SELECT 'fixture-'||i,'fixture-'||i,policy_version,
        CASE WHEN i=63 THEN 'excusal-decision' ELSE 'event-day' END,scope_id,local_date,environment,1,mode,
        CASE WHEN i=63 THEN 'sent' ELSE 'blocked' END,NULL,to_json,
        CASE WHEN i=63 THEN '["Find.Me@example.invalid"]' ELSE '[]' END,
        CASE WHEN i=63 THEN 'LLAB 100% approved' WHEN i%2=0 THEN 'ALPHA' ELSE 'alpha' END,
        body,payload_hash,recipe_json,recipient_count,origin_command_id,created_at,
        CASE WHEN i=63 THEN '2026-12-09T04:59:00.000Z' ELSE '2026-12-09T05:00:00.000Z' END
      FROM n CROSS JOIN (SELECT * FROM notification_intents LIMIT 1)`),
  ]);
  const filters = {text:'',state:'',kind:'',from:'',through:'',sort:'newest',cursor:null};
  const search = query => f.send(read({ query:{...filters,...query} }), path);
  const latest = await f.send(read(), path);
  assert.equal(latest.body.messages.length, 50);
  const initial = await search();
  assert.equal(initial.status, 200);
  assert.equal(initial.body.messages.length, 25);
  assert.ok(initial.body.messages.every(row => row.state === 'blocked'));

  for (const text of ['FIND.ME@EXAMPLE.INVALID', '100% APPROVED']) {
    const matched = await search({text,state:'sent',kind:'excusal-decision',from:'2026-12-08',through:'2026-12-08'});
    assert.deepEqual(matched.body.messages.map(row => row.noticeId), ['fixture-63']);
    assert.equal(matched.body.nextCursor, null);
  }
  assert.deepEqual((await search({state:'sent',from:'2026-12-09'})).body.messages, []);
  assert.deepEqual((await search({text:'_',state:'sent'})).body.messages, []);
  assert.equal((await search({from:'2026-02-30'})).status, 400);
  assert.equal((await search({sort:'subject; SELECT 1'})).status, 400);

  for (const sort of ['oldest', 'subject-asc', 'subject-desc']) {
    let cursor = null;
    const ids = [];
    do {
      const page = await search({ sort, cursor });
      assert.equal(page.status, 200);
      ids.push(...page.body.messages.map(row => row.noticeId));
      cursor = page.body.nextCursor;
      assert.ok(ids.length <= 63);
    } while (cursor);
    assert.equal(ids.length, 63);
    assert.equal(new Set(ids).size, 63);
    assert.equal(sort === 'subject-asc' ? ids.at(-1) : ids[0], 'fixture-63');
  }
});

test('notification plan is atomic under backlog limits and revocation and uses fewer than 50 prepared queries',async t=>{
  const f=await notificationFixture(t);let prepared=0;
  const DB={prepare(sql){prepared++;return f.db.prepare(sql);},batch:statements=>f.db.batch(statements)};
  const response=await worker.fetch(nativeRequest(f.plan,noticePath),{...f.env,DB});
  assert.equal(response.status,200);assert.ok(prepared<50,`prepared ${prepared} statements`);t.diagnostic(`Notification plan used ${prepared} prepared statements, including its coherent snapshot and atomic batch.`);
  await f.db.prepare("DELETE FROM admin_grants WHERE capability='notifications.manage'").run();
  assert.equal((await f.send(f.plan,noticePath)).status,403);
  await f.db.prepare("INSERT INTO admin_grants VALUES('admin','notifications.manage','wing','*')").run();
  await f.db.prepare('UPDATE notification_delivery_control SET max_ledger_entries=2').run();
  const another=structuredClone(f.plan);another.commandId='weekly-plan';another.source.submissionId='weekly-plan';another.payload.asOf='2026-01-04T22:00:00.000Z';
  assert.equal((await f.send(another,noticePath)).status,409);
  assert.equal(await f.count('notification_intents'),2);
  assert.equal((await f.db.prepare("SELECT COUNT(*) AS count FROM command_registry WHERE command_id='weekly-plan'").first()).count,0);
});

test('excusal notification planning uses recorded request and current Squadron routing, never caller email fields',async t=>{
  const f=await notificationFixture(t);
  const leader=command('leadership.upsert');leader.payload.profile.role='Blue Squadron Commander';assert.equal((await f.send(leader)).status,200);
  const request={...f.attendance,commandId:'notice-request',source:{...f.attendance.source,submissionId:'notice-request'},operation:'excusal.submit',payload:{requestId:'notice-request',eventId:'event-one',personId:'person-a',requestedOutcome:'E',reason:'Fictional recorded reason.'}};
  assert.equal((await f.send(request,'/v1/commands')).status,200);
  f.plan.payload={kind:'excusal',asOf:'2026-01-01T10:00:00.000Z',requestId:'notice-request'};
  assert.equal((await f.send(f.plan,noticePath)).status,200);
  const [confirmation, review] = (await f.db.prepare('SELECT state,to_json,cc_json,reply_to,body FROM notification_intents ORDER BY LENGTH(notice_key)').all()).results;
  assert.ok([confirmation, review].every(notice => notice.state === 'suppressed'));
  assert.deepEqual(JSON.parse(confirmation.to_json), ['cadet@example.invalid']);
  assert.deepEqual(JSON.parse(review.to_json), ['cadre@example.invalid']);
  assert.ok([confirmation, review].every(notice => notice.cc_json === '[]'));
  assert.equal(review.reply_to, 'cadet@example.invalid');
  assert.ok([confirmation, review].every(notice => !notice.body.includes('Fictional recorded reason')));
});

async function localDeliveryFixture(t,budget=10) {
  const f=await notificationFixture(t);assert.equal((await f.send(f.plan,noticePath)).status,200);
  // Explicit fixture-only activation; no API can change suppression or activate this mode.
  await f.db.batch([
    f.db.prepare("UPDATE notification_delivery_control SET mode='local-test',daily_recipient_budget=?").bind(budget),
    f.db.prepare("UPDATE notification_intents SET mode='local-test',state='queued' WHERE recipient_count>0"),
  ]);
  return f;
}

test('local injected transport sees a persisted attempt before delivery; confirmed and known-no-send outcomes are durable',async t=>{
  const {deliverLocalNotification}=await import('../../.build/v3/apps/worker/src/notifications.js');
  const f=await localDeliveryFixture(t);
  const input={principalId:'admin',workerId:'fake-mail',asOf:'2026-01-01T10:00:00.000Z'};
  let calls=0;
  const transport={send:async message=>{
    calls++;assert.deepEqual(message.to,['cadet@example.invalid']);
    assert.equal((await f.db.prepare("SELECT COUNT(*) AS count FROM notification_attempts WHERE state='sending'").first()).count,1);
    return calls===1?{outcome:'known-not-sent'}:{outcome:'confirmed',providerReference:'fictional-provider-result'};
  }};
  assert.equal((await deliverLocalNotification(f.env,input,transport)).state,'queued');
  assert.equal((await deliverLocalNotification(f.env,input,transport)).state,'sent');
  assert.equal(await f.count('notification_attempts'),2);assert.equal(calls,2);
  assert.equal((await deliverLocalNotification(f.env,input,transport)).attempted,false);
});

test('ambiguous local delivery is terminal uncertain and staging cannot invoke the injected transport',async t=>{
  const {deliverLocalNotification}=await import('../../.build/v3/apps/worker/src/notifications.js');
  const f=await localDeliveryFixture(t);let calls=0;
  const input={principalId:'admin',workerId:'fake-mail',asOf:'2026-01-01T10:00:00.000Z'};
  const transport={send:async()=>{calls++;throw Error('fictional lost result');}};
  assert.equal((await deliverLocalNotification(f.env,input,transport)).state,'uncertain');
  assert.equal((await deliverLocalNotification(f.env,input,transport)).attempted,false);assert.equal(calls,1);
  await assert.rejects(deliverLocalNotification({...f.env,ENVIRONMENT:'staging'},input,transport),{code:'DELIVERY_SUPPRESSED'});
  assert.equal(calls,1);
});

test('expired local attempts stay uncertain even if a late result claims success, and quota failures do not attempt delivery',async t=>{
  const {deliverLocalNotification,recoverLocalNotificationAttempts}=await import('../../.build/v3/apps/worker/src/notifications.js');
  const f=await localDeliveryFixture(t);
  const input={principalId:'admin',workerId:'fake-mail',asOf:'2026-01-01T10:00:00.000Z'};
  const late=await deliverLocalNotification(f.env,input,{send:async()=>{await recoverLocalNotificationAttempts(f.env,'2026-01-01T10:11:00.000Z');return {outcome:'confirmed'};}});
  assert.equal(late.state,'uncertain');assert.equal((await f.db.prepare('SELECT state FROM notification_attempts').first()).state,'uncertain');
  assert.equal((await f.db.prepare("SELECT COUNT(*) AS count FROM notification_delivery_events WHERE state='sent'").first()).count,0);
  const g=await localDeliveryFixture(t,0);let calls=0;
  const quota=await deliverLocalNotification(g.env,input,{send:async()=>{calls++;return {outcome:'confirmed'};}});
  assert.equal(quota.reason,'quota-exhausted');assert.equal(calls,0);assert.equal(await g.count('notification_attempts'),0);
  assert.equal((await g.db.prepare("SELECT state FROM notification_intents WHERE mode='local-test'").first()).state,'blocked');
});

test('frontend ACK coalesces both audit streams only through its immutable claim-time watermarks',async t=>{
  const f=await correctionFixture(t);
  assert.equal((await f.send(f.attendance,'/v1/commands')).status,200);
  const claim=(await f.send(effect({kind:'frontend.refresh'}),'/v1/admin/effects/claim')).body.effect;
  assert.deepEqual(Object.keys(claim).sort(),['claimToken','effectId','kind','leaseExpiresAt']);
  const identity=effect({effectId:claim.effectId,claimToken:claim.claimToken});
  const floor=await f.db.prepare('SELECT claim_operations_revision AS operations,claim_administration_revision AS administration FROM admin_effects WHERE effect_id=?').bind(claim.effectId).first();
  assert.deepEqual(floor,{operations:1,administration:2});
  // This is the exact snapshot a publisher could already have cached before later commands arrive.
  const earlier=await f.send(identity,'/v1/admin/effects/project');assert.equal(earlier.status,200);assert.deepEqual(earlier.body.snapshot.revision,floor);
  const later=command('directory.upsert',{commandId:'later-directory',source:{kind:'test',resourceKey:'admin-console',submissionId:'later-directory',revision:1}});
  later.payload.personId='person-b';later.payload.profile.email='second@example.invalid';assert.equal((await f.send(later)).status,200);
  f.correction.payload.expectedBaseVersion=1;assert.equal((await f.send(f.correction)).status,200);
  // Reprojection can be newer without advancing the persisted floor used for ACK.
  const newer=await f.send(identity,'/v1/admin/effects/project');assert.deepEqual(newer.body.snapshot.revision,{operations:2,administration:3});
  assert.deepEqual(await f.db.prepare('SELECT claim_operations_revision AS operations,claim_administration_revision AS administration FROM admin_effects WHERE effect_id=?').bind(claim.effectId).first(),floor);
  assert.equal((await f.send(identity,'/v1/admin/effects/ack')).status,200);
  const front=(await f.db.prepare("SELECT command_id,state,completed_by_effect_id FROM admin_effects WHERE kind='frontend.refresh' ORDER BY command_id").all()).results;
  for(const row of front) {
    const isLater=['later-directory','correction-one'].includes(row.command_id);
    assert.equal(row.state,isLater?'pending':'done',row.command_id);
    assert.equal(row.completed_by_effect_id,isLater?null:claim.effectId,row.command_id);
  }
  assert.equal((await f.db.prepare("SELECT COUNT(*) AS count FROM admin_effects WHERE kind='forms.refresh' AND state='pending'").first()).count,3);
  // Successful ACK is still not blindly replayable; ambiguous-result recovery semantics are unchanged.
  assert.equal((await f.send(identity,'/v1/admin/effects/ack')).status,409);
  assert.equal((await f.db.prepare("SELECT COUNT(*) AS count FROM admin_effects WHERE kind='frontend.refresh' AND state='pending'").first()).count,2);
  const next=(await f.send(effect({kind:'frontend.refresh'}),'/v1/admin/effects/claim')).body.effect;
  const nextIdentity=effect({effectId:next.effectId,claimToken:next.claimToken});
  assert.equal((await f.send(nextIdentity,'/v1/admin/effects/project')).status,200);
  assert.equal((await f.send(nextIdentity,'/v1/admin/effects/ack')).status,200);
  assert.equal((await f.db.prepare("SELECT COUNT(*) AS count FROM admin_effects WHERE kind='frontend.refresh' AND state='pending'").first()).count,0);
});

test('Forms ACK never coalesces another effect; wrong or fenced frontend claims cannot complete pending work',async t=>{
  const f=await correctionFixture(t);
  const form=(await f.send(effect({kind:'forms.refresh'}),'/v1/admin/effects/claim')).body.effect;
  const floor=await f.db.prepare('SELECT claim_operations_revision,claim_administration_revision FROM admin_effects WHERE effect_id=?').bind(form.effectId).first();
  assert.deepEqual(floor,{claim_operations_revision:null,claim_administration_revision:null});
  assert.equal((await f.send(effect({effectId:form.effectId,claimToken:form.claimToken}),'/v1/admin/effects/ack')).status,200);
  assert.equal((await f.db.prepare("SELECT COUNT(*) AS count FROM admin_effects WHERE kind='forms.refresh' AND state='pending'").first()).count,1);
  const front=(await f.send(effect({kind:'frontend.refresh'}),'/v1/admin/effects/claim')).body.effect;
  assert.equal((await f.send(effect({effectId:front.effectId,claimToken:'wrong-token'}),'/v1/admin/effects/ack')).status,409);
  await f.db.prepare('UPDATE system_control SET accepting_commands=0').run();
  assert.equal((await f.send(effect({effectId:front.effectId,claimToken:front.claimToken}),'/v1/admin/effects/ack')).status,409);
  assert.equal((await f.db.prepare("SELECT COUNT(*) AS count FROM admin_effects WHERE kind='frontend.refresh' AND state='done'").first()).count,0);
  assert.equal(await f.count('command_assertions'),0);
});

test('a snapshot behind the immutable claim watermark fails closed without completing effects',async t=>{
  const f=await correctionFixture(t);
  assert.equal((await f.send(f.attendance,'/v1/commands')).status,200);
  const claim=(await f.send(effect({kind:'frontend.refresh'}),'/v1/admin/effects/claim')).body.effect;
  const DB={prepare:sql=>f.db.prepare(sql),batch:async statements=>{
    const result=await f.db.batch(statements);
    // Simulate a replica/read regression at the snapshot boundary, not a normal D1 outcome.
    result[1].results[0].operations=0;
    return result;
  }};
  const input=effect({effectId:claim.effectId,claimToken:claim.claimToken});
  const response=await worker.fetch(nativeRequest(input,'/v1/admin/effects/project'),{...f.env,DB});
  assert.equal(response.status,409);assert.equal((await response.json()).error.code,'SNAPSHOT_BEHIND_CLAIM');
  assert.equal((await f.db.prepare("SELECT COUNT(*) AS count FROM admin_effects WHERE state='done'").first()).count,0);
});

test('coalesced completion rolls back if the claimed effect cannot be completed',async t=>{
  const f=await correctionFixture(t);
  const claim=(await f.send(effect({kind:'frontend.refresh'}),'/v1/admin/effects/claim')).body.effect;
  // Fail the final leased-row update after pending rows would have been coalesced.
  await f.db.prepare("CREATE TRIGGER reject_final_effect BEFORE UPDATE ON admin_effects WHEN OLD.state='leased' AND NEW.state='done' BEGIN SELECT RAISE(ABORT,'fictional-ack-failure'); END").run();
  assert.equal((await f.send(effect({effectId:claim.effectId,claimToken:claim.claimToken}),'/v1/admin/effects/ack')).status,409);
  assert.equal((await f.db.prepare("SELECT COUNT(*) AS count FROM admin_effects WHERE state='done'").first()).count,0);
  assert.equal((await f.db.prepare("SELECT COUNT(*) AS count FROM admin_effects WHERE state='leased'").first()).count,1);
  assert.equal(await f.count('command_assertions'),0);
});

test('accepted excusal versions enqueue one frozen task each; delayed task processing preserves submission and decision separately',async t=>{
  const f=await notificationFixture(t);
  const leader=command('leadership.upsert');leader.payload.profile.role='Blue Squadron Commander';assert.equal((await f.send(leader)).status,200);
  const submitted={...f.attendance,commandId:'frozen-notice-request',source:{...f.attendance.source,submissionId:'frozen-notice-request'},operation:'excusal.submit',payload:{requestId:'frozen-notice-request',eventId:'event-one',personId:'person-a',requestedOutcome:'E',reason:'Fictional original reason.'}};
  assert.equal((await f.send(submitted,'/v1/commands')).status,200);assert.equal((await f.send(submitted,'/v1/commands')).status,200);
  const decision={...submitted,commandId:'frozen-notice-decision',source:{...submitted.source,submissionId:'frozen-notice-decision'},operation:'excusal.decide',payload:{requestId:'frozen-notice-request',expectedVersion:1,decision:'Denied',reason:'Fictional decision reason.'}};
  assert.equal((await f.send(decision,'/v1/commands')).status,200);
  const tasks=(await f.db.prepare('SELECT task_id,request_version,request_json FROM excusal_notification_tasks ORDER BY request_version').all()).results;
  assert.equal(tasks.length,2);assert.equal(JSON.parse(tasks[0].request_json).status,'Submitted');assert.equal(JSON.parse(tasks[1].request_json).status,'Denied');
  for(const task of tasks){const input=read({sourceKind:'test',sourceResource:'admin-console',taskId:task.task_id});const result=await f.send(input,'/v1/admin/notifications/process');assert.equal(result.status,200,JSON.stringify(result.body));assert.deepEqual(await f.send(input,'/v1/admin/notifications/process'),result);}
  assert.equal(await f.count('notification_intents'),3);assert.equal(await f.count('notification_attempts'),0);
  const notices = (await f.db.prepare('SELECT * FROM notification_intents ORDER BY kind,LENGTH(notice_key)').all()).results;
  assert.deepEqual(notices.map(n => n.kind), ['excusal-decision', 'excusal-submitted', 'excusal-submitted']);
  assert.ok(notices.every(n => n.state === 'suppressed'));
  const [decisionNotice, confirmation, staleReview] = notices;
  assert.match(decisionNotice.subject, /Excusal Denied for/);
  assert.match(confirmation.body, /We received your excusal request/);
  const {claimLocalNotification, revalidateNotificationIntent, messageHash} = await import('../../.build/v3/apps/worker/src/notifications.js');
  const revalidate = notice => revalidateNotificationIntent(f.env, 'admin', JSON.parse(notice.recipe_json), notice.notice_key);
  assert.equal(await messageHash((await revalidate(confirmation)).intent), confirmation.payload_hash);
  assert.equal((await revalidate(staleReview)).intent, undefined);
  await f.db.prepare("UPDATE leadership_contacts SET active=0 WHERE role='Blue Squadron Commander'").run();
  assert.equal((await f.db.prepare("SELECT COUNT(*) AS count FROM leadership_contacts WHERE active=1 AND role='Blue Squadron Commander'").first()).count, 0);
  assert.equal(await messageHash((await revalidate(decisionNotice)).intent), decisionNotice.payload_hash);
  await f.db.batch([
    f.db.prepare("UPDATE notification_delivery_control SET mode='local-test',daily_recipient_budget=10"),
    f.db.prepare("UPDATE notification_intents SET mode='local-test',state='queued' WHERE notice_id=?").bind(decisionNotice.notice_id),
  ]);
  const claim = await claimLocalNotification(f.env, {
    principalId: 'admin', workerId: 'fictional-mail', asOf: f.plan.payload.asOf, claimId: 'cadet-decision-only',
  });
  assert.equal(claim.attempted, true);
  assert.deepEqual(claim.message.to, ['cadet@example.invalid']);
  assert.deepEqual(claim.message.cc, []);
});

test('delivery claim/result HTTP protocol retains ambiguous claims and idempotent results without exposing staging mail',async t=>{
  const f=await localDeliveryFixture(t);
  const claimInput=effect({claimId:'durable-mail-claim'});const path='/v1/admin/notifications/delivery/';
  const claim=await f.send(claimInput,path+'claim');assert.equal(claim.status,200,JSON.stringify(claim.body));assert.equal(claim.body.attempted,true);
  assert.deepEqual(await f.send(claimInput,path+'claim'),claim);assert.equal(await f.count('notification_attempts'),1);
  const complete=effect({attemptId:claim.body.attemptId,claimToken:claim.body.claimToken,outcome:'confirmed',providerReference:'fictional-result'});
  const result=await f.send(complete,path+'complete');assert.equal(result.status,200,JSON.stringify(result.body));assert.equal(result.body.state,'sent');assert.deepEqual(await f.send(complete,path+'complete'),result);
  assert.equal((await f.send({...complete,outcome:'lost-result'},path+'complete')).status,409);
  assert.equal((await f.send({...complete,workerId:'other-adapter'},path+'complete')).status,403);
  const stage={...claimInput,environment:'staging'};await f.db.prepare("UPDATE system_control SET environment='staging'").run();
  const response=await worker.fetch(nativeRequest(stage,path+'claim'),{...f.env,ENVIRONMENT:'staging'});assert.equal(response.status,200);assert.deepEqual(await response.json(),{attempted:false,deliveryEnabled:false,reason:'staging-suppressed'});assert.equal(await f.count('notification_attempts'),1);
});

test('concurrent notification results return one durable receipt and completion remains possible after a pause',async t=>{
 const f=await localDeliveryFixture(t);const path='/v1/admin/notifications/delivery/';const claim=(await f.send(effect({claimId:'concurrent-mail'}),path+'claim')).body;
 await f.db.prepare('UPDATE system_control SET accepting_commands=0').run();
 const input=effect({attemptId:claim.attemptId,claimToken:claim.claimToken,outcome:'confirmed',providerReference:null});
 const results=await Promise.all([f.send(input,path+'complete'),f.send(input,path+'complete')]);assert.equal(results[0].status,200,JSON.stringify(results));assert.deepEqual(results[0],results[1]);
 assert.equal((await f.db.prepare("SELECT COUNT(*) AS n FROM notification_delivery_events WHERE action='confirmed'").first()).n,1);
});

test('verified Directory self-service changes only the linked cadet profile and rechecks revocation',async t=>{
  const f=await fixture(t);assert.equal((await f.send(command())).status,200);
  await f.db.batch([f.db.prepare("INSERT INTO principals VALUES('cadet','person-a',1),('other-cadet',NULL,1)"),f.db.prepare("INSERT INTO adapter_sources VALUES('form','directory-form',1)")]);
  const c={commandId:'self-profile',contractVersion:1,environment:'local',generation:1,actor:{principalId:'cadet',evidence:'google-form'},source:{kind:'form',resourceKey:'directory-form',submissionId:'native-response',revision:1},operation:'directory.selfUpdate',payload:{personId:'person-a',expectedVersion:1,changes:{phone:'555-555-0100',photoLink:'https://drive.google.com/file/d/fictional-photo/view'}}};
  const accepted=await f.send(c);assert.equal(accepted.status,200,JSON.stringify(accepted.body));assert.equal(accepted.body.result.version,2);
  const p=await f.db.prepare("SELECT version,rank,role,flight_id,email,phone FROM directory_profiles WHERE person_id='person-a'").first();
  assert.deepEqual(p,{version:2,rank:'C/SSgt',role:'Flight Commander',flight_id:'alpha',email:'cadet@example.invalid',phone:'555-555-0100'});
  assert.deepEqual(await f.send(c),accepted);
  assert.equal((await f.send(null,'/v1/admin/commands/self-profile?principalId=cadet','GET')).status,200);
  const other=structuredClone(c);other.commandId='other-profile';other.actor.principalId='other-cadet';other.source.submissionId='other-response';other.payload.expectedVersion=2;assert.equal((await f.send(other)).status,403);
  for(const changes of [{rank:'C/Col'},{role:'Wing Commander'},{asYear:'AS400'},{flightId:'bravo'},{flightPathStatus:'Active 3/4'},{email:'other@example.invalid'}]){
    const bad=structuredClone(c);bad.payload.changes=changes;assert.throws(()=>parseAdminCommand(bad),{code:'INVALID_COMMAND'});
  }
  await f.db.prepare("UPDATE principals SET person_id=NULL WHERE principal_id='cadet'").run();assert.equal((await f.send(c)).status,403);
  assert.equal((await f.send(null,'/v1/admin/commands/self-profile?principalId=cadet','GET')).status,404);
});

test('Directory self-service freezes the submitted base version and rejects stale or typed identity evidence',async t=>{
  const f=await fixture(t);assert.equal((await f.send(command())).status,200);
  await f.db.batch([f.db.prepare("INSERT INTO principals VALUES('cadet','person-a',1)"),f.db.prepare("INSERT INTO adapter_sources VALUES('form','directory-form',1)")]);
  const base={commandId:'self-1',contractVersion:1,environment:'local',generation:1,actor:{principalId:'cadet',evidence:'google-form'},source:{kind:'form',resourceKey:'directory-form',submissionId:'native-1',revision:1},operation:'directory.selfUpdate',payload:{personId:'person-a',expectedVersion:1,changes:{dorm:'Reviewed Dorm'}}};
  assert.equal((await f.send(base)).status,200);
  const stale=structuredClone(base);stale.commandId='self-2';stale.source.submissionId='native-2';assert.equal((await f.send(stale)).status,409);
  const bad=structuredClone(base);bad.actor.evidence='google-edit';assert.throws(()=>parseAdminCommand(bad),{code:'INVALID_COMMAND'});
  await f.db.prepare("UPDATE adapter_sources SET active=0 WHERE resource_key='directory-form'").run();assert.equal((await f.send(base)).status,403);
});

test('managed Form event versions reject stale first acceptance while committed responses keep their receipt',async t=>{
 const f=await fixture(t);assert.equal((await f.send(command())).status,200);assert.equal((await f.send(command('event.upsert'))).status,200);
 await f.db.batch([f.db.prepare("INSERT INTO access_grants VALUES('admin','attendance.report','alpha','unit')"),f.db.prepare("INSERT INTO adapter_sources VALUES('form','managed-attendance',1)")]);
 const c={commandId:'bound-event',contractVersion:1,environment:'local',generation:1,actor:{principalId:'admin',evidence:'google-form'},source:{kind:'form',resourceKey:'managed-attendance',submissionId:'native-event',revision:1},operation:'attendance.report',payload:{reportId:'bound-report',eventId:'event-one',expectedEventVersion:2,unitId:'alpha',rosterVersion:2,coveredPersonIds:['person-a'],presentPersonIds:['person-a'],completeness:'complete'}};
 assert.equal((await f.send(c,'/v1/commands')).status,409);assert.equal(await f.count('attendance_reports'),0);
 c.payload.expectedEventVersion=1;const accepted=await f.send(c,'/v1/commands');assert.equal(accepted.status,200);
 const changed=revised(command('event.upsert'));changed.payload.label='Updated event';assert.equal((await f.send(changed)).status,200);
 assert.deepEqual(await f.send(c,'/v1/commands'),accepted);
 const newer=structuredClone(c);newer.commandId='new-native';newer.source.submissionId='new-native';newer.payload.reportId='new-report';assert.equal((await f.send(newer,'/v1/commands')).status,409);assert.equal(await f.count('attendance_reports'),1);
});

test('pending Directory review requires current Wing authority even when the private adapter knows the cadet',async t=>{
 const f=await fixture(t),path='/v1/admin/directory/review-authorize';
 assert.deepEqual(await f.send(read(),path),{status:200,body:{authorized:true}});
 assert.equal((await f.send(read({principalId:'flight-admin'}),path)).status,403);
 assert.equal((await f.send(read({principalId:'outsider'}),path)).status,403);
 await f.db.prepare("DELETE FROM admin_grants WHERE principal_id='admin' AND capability='directory.manage'").run();assert.equal((await f.send(read(),path)).status,403);
});

const enrollment=(email='new@example.invalid',revision=1)=>({commandId:`enroll-${revision}`,contractVersion:1,environment:'local',generation:1,actor:{principalId:`google.${createHash('sha256').update(email).digest('hex')}`,evidence:'google-form'},source:{kind:'form',resourceKey:'directory-form',submissionId:'native-new',revision},operation:'directory.enroll',payload:{verifiedEmail:email,flightId:'alpha',profile:{...profile(),email,rank:'C/AB',role:'',flightPathStatus:'Active 3/4'}}});
test('verified Directory enrollment activates once with only self excusal authority and immutable replay',async t=>{
 const f=await fixture(t);await f.db.prepare("INSERT INTO adapter_sources VALUES('form','directory-form',1)").run();const c=enrollment(),first=await f.send(c);assert.equal(first.status,200,JSON.stringify(first.body));const personId=first.body.result.targetId;
 assert.equal(await f.count('people'),1);assert.equal(await f.count('principals'),4);assert.equal(await f.count('directory_profiles'),1);assert.equal((await f.db.prepare('SELECT active FROM memberships WHERE person_id=?').bind(personId).first()).active,1);
 assert.deepEqual((await f.db.prepare('SELECT capability,unit_id,subject_scope FROM access_grants WHERE principal_id=?').bind(c.actor.principalId).all()).results,[{capability:'excusal.submit',unit_id:'alpha',subject_scope:'self'}]);assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM admin_grants WHERE principal_id=?').bind(c.actor.principalId).first()).n,0);
 assert.deepEqual(await f.send(c),first);assert.equal((await f.send(enrollment('new@example.invalid',2))).status,200);assert.equal(await f.count('people'),1);assert.equal(await f.count('directory_profiles'),1);
 await f.db.prepare('DELETE FROM access_grants WHERE principal_id=?').bind(c.actor.principalId).run();assert.equal((await f.send(enrollment('new@example.invalid',3))).status,200);assert.equal(await f.count('access_grants'),0,'repeat enrollment does not restore a revoked capability');
 await f.db.prepare('UPDATE principals SET active=0 WHERE principal_id=?').bind(c.actor.principalId).run();assert.equal((await f.send(c)).status,403);assert.equal((await f.send(enrollment('new@example.invalid',4))).status,409);
});
test('Directory enrollment links one existing verified email without overwriting its operational profile',async t=>{
 const f=await fixture(t);await f.db.prepare("INSERT INTO adapter_sources VALUES('form','directory-form',1)").run();assert.equal((await f.send(command())).status,200);const c=enrollment('cadet@example.invalid'),r=await f.send(c);assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.result.targetId,'person-a');assert.equal(await f.count('people'),1);assert.equal((await f.db.prepare("SELECT rank FROM directory_profiles WHERE person_id='person-a'").first()).rank,'C/SSgt');
 const forged=enrollment('other@example.invalid',2);forged.actor.principalId=c.actor.principalId;assert.equal((await f.send(forged)).status,400);
 const leader=enrollment('leader@example.invalid',3);leader.payload.profile.role='Wing Commander';assert.equal((await f.send(leader)).status,400);
 const unregistered=enrollment('unregistered@example.invalid',4);unregistered.source.resourceKey='other-form';assert.equal((await f.send(unregistered)).status,403);
});
test('enrollment is atomic under duplicate delivery and honors the mutation fence',async t=>{
 const f=await fixture(t);await f.db.prepare("INSERT INTO adapter_sources VALUES('form','directory-form',1)").run();const c=enrollment();const results=await Promise.all([f.send(c),f.send(c)]);assert(results.every(r=>r.status===200),JSON.stringify(results));assert.equal(await f.count('people'),1);assert.equal(await f.count('admin_commands'),1);
 await f.db.prepare('UPDATE system_control SET accepting_commands=0').run();assert.equal((await f.send(enrollment('second@example.invalid',2))).status,403);assert.equal(await f.count('people'),1);
});

const {assembleFrontendSnapshotPages}=await import('../../.build/v3/packages/domain/src/frontend-transport.js');
async function pagedSnapshot(f,extra={},path='/v1/admin/snapshot/page') {
  const base=read(extra),first=await f.send({...base,section:'manifest',offset:0,revision:null},path);assert.equal(first.status,200,JSON.stringify(first.body));const manifest=first.body,pages=[];
  for(const {section}of manifest.sections){let offset=0;do{const result=await f.send({...base,section,offset,revision:manifest.revision},path);assert.equal(result.status,200,JSON.stringify(result.body));assert.ok(Buffer.byteLength(JSON.stringify(result.body))<=128000);pages.push(result.body);offset=result.body.nextOffset;}while(offset!==null);}
  const final=await f.send({...base,section:'verify',offset:0,revision:manifest.revision},path);assert.equal(final.status,200);return {snapshot:assembleFrontendSnapshotPages(manifest,pages,final.body),manifest,pages,verify:final.body};
}
test('bounded frontend pages reconstruct every current-semester snapshot field and reject missing, duplicate or torn pages',async t=>{
  const f=await fixture(t);assert.equal((await f.send(command())).status,200);assert.equal((await f.send(command('leadership.upsert'))).status,200);const event=command('event.upsert');event.payload.eligiblePersonIds=['person-a'];assert.equal((await f.send(event)).status,200);
  await f.db.batch([f.db.prepare("INSERT INTO people SELECT 'person-'||printf('%03d',value),'Fictional Cadet' FROM json_each(?)").bind(JSON.stringify(Array.from({length:40},(_,i)=>i))),f.db.prepare(`INSERT INTO directory_profiles SELECT 'person-'||printf('%03d',j.value),d.version,d.flight_id,d.last_name,d.first_name,d.as_year,d.rank,d.role,d.university,'cadet-'||j.value||'@example.invalid',d.phone,d.dorm,d.cip_broad_area,d.cip_code,d.afsc,d.home_town,d.home_state,d.class_year,d.date_of_birth,d.flight_path_status,d.photo_link,d.updated_at FROM directory_profiles d,json_each(?) j WHERE d.person_id='person-a'`).bind(JSON.stringify(Array.from({length:40},(_,i)=>i)))]);
  const full=(await f.send(read(),'/v1/admin/snapshot')).body,paged=await pagedSnapshot(f);assert.deepEqual(paged.snapshot,{...full,terms:full.terms.filter(t=>t.isCurrent)});assert.equal(paged.pages.filter(p=>p.section==='people').length,2);assert.equal(paged.snapshot.leadership.length,42);
  assert.throws(()=>assembleFrontendSnapshotPages(paged.manifest,paged.pages.slice(1),paged.verify),/INVALID_FRONTEND_PAGE_SEQUENCE/);
  assert.throws(()=>assembleFrontendSnapshotPages(paged.manifest,[...paged.pages,paged.pages[0]],paged.verify),/INVALID_FRONTEND_PAGE_SEQUENCE/);
  const torn=structuredClone(paged.pages);torn[0].revision.operations++;assert.throws(()=>assembleFrontendSnapshotPages(paged.manifest,torn,paged.verify),/INVALID_FRONTEND_PAGE_SEQUENCE/);
});
test('each page and final verification recheck revision, authority, environment and strict request fields',async t=>{
  const f=await fixture(t);await f.send(command());const base=read(),manifest=(await f.send({...base,section:'manifest',offset:0,revision:null},'/v1/admin/snapshot/page')).body;
  const input={...base,section:'people',offset:0,revision:manifest.revision};assert.equal((await f.send({...input,extra:true},'/v1/admin/snapshot/page')).status,400);assert.equal((await f.send({...input,generation:2},'/v1/admin/snapshot/page')).status,409);
  await f.send(revised(command()));assert.equal((await f.send(input,'/v1/admin/snapshot/page')).body.error.code,'SNAPSHOT_CHANGED');assert.equal((await f.send({...input,section:'verify'},'/v1/admin/snapshot/page')).body.error.code,'SNAPSHOT_CHANGED');
  await f.db.prepare("DELETE FROM admin_grants WHERE capability='frontend.read'").run();assert.equal((await f.send({...base,section:'manifest',offset:0,revision:null},'/v1/admin/snapshot/page')).status,403);
});
test('selected frontend manifests skip unrelated scans without changing complete native publication',async t=>{
  const f=await fixture(t);await f.send(command());await f.send(command('event.upsert'));
  const input=read({section:'manifest',offset:0,revision:null}),full=await frontendSnapshotPage(f.env,input);
  let statements=0,queries=[];
  const DB={prepare:sql=>{queries.push(sql);return f.db.prepare(sql)},batch:async batch=>{statements+=batch.length;return f.db.batch(batch)}};
  const selected=await frontendSnapshotPage({...f.env,DB},{...input,sections:['events','terms']});
  assert.deepEqual(selected.sections,full.sections.filter(s=>['terms','events'].includes(s.section)));
  assert.equal(selected.partial,true);assert.deepEqual(selected.revision,full.revision);assert.deepEqual(selected.scope,full.scope);
  assert.deepEqual(selected.diagnostics,[]);assert.equal(selected.previousTerms,undefined);assert.equal(statements,4);
  const count=queries.find(q=>q.startsWith('WITH selected_term'));
  assert(count.endsWith('AS events'));assert(!count.includes('AS observations'));assert(!count.includes('AS eventRosters'));
  assert.deepEqual(await frontendSnapshotPage(f.env,{...input,sections:[...FRONTEND_SECTIONS].reverse()}),full);
  statements=0;const empty=await frontendSnapshotPage({...f.env,DB},{...input,sections:[]});
  assert.equal(statements,3);assert.deepEqual(empty.sections,[]);assert.equal(empty.partial,true);
  assert.throws(()=>assembleFrontendSnapshotPages(selected,[],{contractVersion:full.contractVersion,section:'verify',revision:full.revision,scope:full.scope,verified:true}),/INVALID_FRONTEND_PAGE_SEQUENCE/);
  for(const sections of [null,'events',['events','events'],['unknown'],['events',{}]])assert.equal((await f.send({...input,sections},'/v1/admin/snapshot/page')).status,400);
  for(const section of ['events','verify','directory-catalog'])assert.equal((await f.send({...input,section,revision:full.revision,sections:[]},'/v1/admin/snapshot/page')).status,400);
  assert.equal((await f.send({...input,sections:[],workerId:'adapter-one',effectId:'effect',claimToken:'claim'},'/v1/admin/effects/project/page')).status,400,'native effect projection cannot become partial');
  await f.db.prepare("DELETE FROM admin_grants WHERE capability='frontend.read'").run();
  assert.equal((await f.send({...input,sections:[]},'/v1/admin/snapshot/page')).status,403);
});
test('paged effect projection preserves claim floors and cannot verify after pause, lease expiry or stolen token',async t=>{
  const f=await fixture(t);await f.send(command());const claim=(await f.send(effect({kind:'frontend.refresh'}),'/v1/admin/effects/claim')).body.effect;
  const extra={workerId:'adapter-one',effectId:claim.effectId,claimToken:claim.claimToken},paged=await pagedSnapshot(f,extra,'/v1/admin/effects/project/page');assert.deepEqual(paged.manifest.effect,{effectId:claim.effectId,kind:'frontend.refresh'});
  const input=read({...extra,section:'verify',offset:0,revision:paged.manifest.revision});assert.equal((await f.send({...input,claimToken:'stolen'},'/v1/admin/effects/project/page')).status,409);
  await f.db.prepare('UPDATE system_control SET accepting_commands=0').run();assert.equal((await f.send(input,'/v1/admin/effects/project/page')).status,403);await f.db.prepare('UPDATE system_control SET accepting_commands=1').run();
  await f.db.prepare("UPDATE admin_effects SET lease_expires_at='2000-01-01T00:00:00.000Z' WHERE effect_id=?").bind(claim.effectId).run();assert.equal((await f.send(input,'/v1/admin/effects/project/page')).status,409);
});
test('paused page reads reject an unfinished import instead of mixing unaudited intermediate rows',async t=>{
 const f=await fixture(t);await f.db.prepare("INSERT INTO legacy_import_runs(import_run_id,snapshot_sha256,plan_sha256,reconciliation_sha256,review_reference,environment,generation,state,expected_occurrences,expected_profiles,expected_events,expected_baselines,expected_batches,manifest_json,started_at) VALUES('run','snapshot','plan','reconcile','fixture','staging',1,'loading',1,1,1,1,1,'{}','2026-01-01T00:00:00Z')").run();await f.db.prepare('UPDATE system_control SET accepting_commands=0').run();
 const response=await f.send(read({section:'manifest',offset:0,revision:null}),'/v1/admin/snapshot/page');assert.equal(response.status,409);assert.equal(response.body.error.code,'SNAPSHOT_IMPORT_ACTIVE');
});

const {readNotificationContext}=await import('../../.build/v3/apps/worker/src/reporting-context.js');
const {frontendSnapshot}=await import('../../.build/v3/apps/worker/src/admin.js');
const {planFromSnapshot}=await import('../../.build/v3/apps/worker/src/notifications.js');
test('notification contexts exclude unrelated historical facts while preserving exact due message routing and content',async t=>{
  const f=await notificationFixture(t);
  for(const [eventId,startAt]of [['old-event','2025-12-01T12:00:00.000Z'],['future-event','2026-06-01T12:00:00.000Z']]){
    const c=command('event.upsert');c.commandId=eventId;c.source.submissionId=eventId;c.payload={...c.payload,eventId,startAt,endAt:startAt,eligiblePersonIds:['person-a']};
    assert.equal((await f.send(c)).status,200);
    const correction=structuredClone(f.correction);correction.commandId='mark-'+eventId;correction.source.submissionId=correction.commandId;correction.payload.eventId=eventId;
    assert.equal((await f.send(correction)).status,200);
  }
  const currentCorrection=structuredClone(f.correction);currentCorrection.commandId='mark-current';currentCorrection.source.submissionId=currentCorrection.commandId;
  assert.equal((await f.send(currentCorrection)).status,200);
  const full=await frontendSnapshot(f.env,read()),scoped=await readNotificationContext(f.env,'admin',f.plan.payload);
  full.eventRosterFlights=(await f.db.prepare('SELECT m.event_id AS eventId,m.person_id AS personId,m.flight_id AS flightId FROM event_roster_members m JOIN event_details d ON d.event_id=m.event_id AND d.version=m.version ORDER BY m.event_id,m.person_id').all()).results;
  assert.equal(full.events.length,3);assert.equal(full.corrections.length,3);
  assert.deepEqual(scoped.events.map(e=>e.eventId),['event-one']);assert.deepEqual(scoped.corrections.map(e=>e.eventId),['event-one']);
  assert.deepEqual(scoped.eventRosterFlights,[{eventId:'event-one',personId:'person-a',flightId:'alpha'}]);
  assert.deepEqual(planFromSnapshot(scoped,f.plan.payload),planFromSnapshot(full,f.plan.payload));
  const weekly={...f.plan.payload,asOf:'2026-01-04T22:00:00.000Z'};
  assert.deepEqual(planFromSnapshot(await readNotificationContext(f.env,'admin',weekly),weekly),planFromSnapshot(full,weekly));
  const request={...f.attendance,commandId:'scope-request',source:{...f.attendance.source,submissionId:'scope-request'},operation:'excusal.submit',payload:{requestId:'scope-request',eventId:'event-one',personId:'person-a',requestedOutcome:'E',reason:'Fictional reason'}};
  assert.equal((await f.send(request,'/v1/commands')).status,200);
  const excusal={kind:'excusal',asOf:'2026-01-01T10:00:00.000Z',requestId:'scope-request'},one=await readNotificationContext(f.env,'admin',excusal);
  assert.equal(one.requests.length,1);assert.equal(one.corrections.length,0);assert.equal(one.observations.length,0);assert.equal(one.legacyBaselines.length,0);
  assert.deepEqual(planFromSnapshot(one,excusal),planFromSnapshot(await frontendSnapshot(f.env,read()),excusal));
});
test('daily and preliminary weekly notices retain captured Flight after a transfer and use its current commander',async t=>{
  const f=await notificationFixture(t);
  const event=revised(command('event.upsert'));event.payload.flightIds=['alpha'];event.payload.eligiblePersonIds=['person-a'];
  assert.equal((await f.send(event)).status,200);
  const correction=structuredClone(f.correction);correction.payload.code='E';correction.payload.expectedEventVersion=2;assert.equal((await f.send(correction)).status,200);
  const transfer=revised(command());transfer.payload.flightId='bravo';transfer.payload.profile.role='';assert.equal((await f.send(transfer)).status,200);
  const commander=command('leadership.upsert');commander.payload.profile.role='Alpha Flight Commander';commander.payload.profile.email='current-commander@example.invalid';assert.equal((await f.send(commander)).status,200);
  for(const asOf of ['2026-01-01T10:00:00.000Z','2026-01-01T20:00:00.000Z','2026-01-04T22:00:00.000Z']){
    const recipe={...f.plan.payload,asOf},context=await readNotificationContext(f.env,'admin',recipe);
    assert.equal(context.people[0].flightId,'bravo');assert.equal(context.eventRosterFlights[0].flightId,'alpha');
    const notices=planFromSnapshot(context,recipe);assert.equal(notices.length,1);assert.equal(notices[0].scopeId,'alpha');
    assert.deepEqual(notices[0].to,['current-commander@example.invalid']);assert.match(notices[0].body,/Approved excusals \(1\)\n  • Cadet Example/);
    assert.throws(()=>planFromSnapshot({...context,eventRosterFlights:[]},recipe),{code:'NOTIFICATION_ROSTER_INCOMPLETE'});
    assert.throws(()=>planFromSnapshot({...context,eventRosterFlights:undefined},recipe),{code:'NOTIFICATION_ROSTER_INCOMPLETE'});
  }
  const result=await f.send(f.plan,noticePath);assert.equal(result.status,200,JSON.stringify(result.body));
  const saved=await f.db.prepare('SELECT scope_id,state,body FROM notification_intents').first();assert.equal(saved.scope_id,'alpha');assert.equal(saved.state,'suppressed');assert.match(saved.body,/Approved excusals \(1\)\n  • Cadet Example/);
});
test('upcoming notification facts follow the refreshed event version without reading an older Flight capture',async t=>{
  const f=await notificationFixture(t),tomorrow=new Date(Date.now()+86400000).toISOString().slice(0,10);
  const event=command('event.upsert');event.commandId='future-notice';event.source.submissionId=event.commandId;
  Object.assign(event.payload,{eventId:'future-notice',startAt:tomorrow+'T12:00:00.000Z',endAt:tomorrow+'T13:00:00.000Z',eligiblePersonIds:['person-a']});
  assert.equal((await f.send(event)).status,200);
  const recipe={...f.plan.payload,asOf:tomorrow+'T10:00:00.000Z'};
  assert.deepEqual((await readNotificationContext(f.env,'admin',recipe)).eventRosterFlights,[{eventId:'future-notice',personId:'person-a',flightId:'alpha'}]);
  const transfer=revised(command());transfer.payload.flightId='bravo';transfer.payload.profile.role='';assert.equal((await f.send(transfer)).status,200);
  assert.equal((await f.send(revised(event))).status,200);
  assert.deepEqual((await f.db.prepare("SELECT version,flight_id FROM event_roster_members WHERE event_id='future-notice' ORDER BY version").all()).results,[{version:1,flight_id:'alpha'},{version:2,flight_id:'bravo'}]);
  const context=await readNotificationContext(f.env,'admin',recipe);assert.deepEqual(context.eventRosterFlights,[{eventId:'future-notice',personId:'person-a',flightId:'bravo'}]);
  const notices=planFromSnapshot(context,recipe);
  assert.match(notices.find(n=>n.scopeId==='alpha').body,/roster is empty/);
  assert.match(notices.find(n=>n.scopeId==='bravo').body,/1 cadet on the roster/);
  assert.doesNotMatch(notices.find(n=>n.scopeId==='bravo').body,/Cadet Example|submit|not yet marked/i);
});
test('scoped reads reject a changed audit revision or revoked reader between catalog selection and facts',async t=>{
  const f=await notificationFixture(t);let batches=0;
  const DB={prepare:sql=>f.db.prepare(sql),batch:async statements=>{const result=await f.db.batch(statements);if(++batches===1){const c=command('leadership.upsert');c.commandId='routing-race';c.source.submissionId=c.commandId;assert.equal((await f.send(c)).status,200);}return result;}};
  await assert.rejects(readNotificationContext({...f.env,DB},'admin',f.plan.payload),{code:'SNAPSHOT_CHANGED'});
  batches=0;const denied={prepare:sql=>f.db.prepare(sql),batch:async statements=>{const result=await f.db.batch(statements);if(++batches===1)await f.db.prepare("DELETE FROM admin_grants WHERE principal_id='admin' AND capability='frontend.read'").run();return result;}};
  await assert.rejects(readNotificationContext({...f.env,DB:denied},'admin',f.plan.payload),{code:'NOT_AUTHORIZED'});
});

test('current semester pages remain bounded after historical events and observations exceed the old global limits',async t=>{
 const f=await fixture(t);await f.send(command());const event=command('event.upsert');event.payload.eligiblePersonIds=['person-a'];assert.equal((await f.send(event)).status,200);
 const eventNumbers=JSON.stringify(Array.from({length:202},(_,i)=>i)),factNumbers=JSON.stringify(Array.from({length:12000},(_,i)=>i));
 await f.db.batch([
  f.db.prepare("INSERT INTO terms VALUES('term-older','Older Fictional',0,0)"),
  f.db.prepare("INSERT INTO events SELECT 'old-'||value,'Historical event',0 FROM json_each(?)").bind(eventNumbers),
  f.db.prepare("INSERT INTO event_details SELECT 'old-'||j.value,1,CASE WHEN j.value<101 THEN 'term-prior' ELSE 'term-older' END,d.event_type,d.training_week,j.value,'Historical LLAB',d.expected_group,'archived',d.start_at,d.end_at,'','',d.created_at,d.created_by,d.updated_at FROM event_details d,json_each(?) j WHERE d.event_id='event-one'").bind(eventNumbers),
  f.db.prepare("INSERT INTO operation_commands SELECT 'old-command-'||value,'hash','admin','attendance.submit','alpha','old-'||(value%202),'person-a','test','historical','old-command-'||value,1,'2025-01-01T00:00:00.000Z','{}' FROM json_each(?)").bind(factNumbers),
  f.db.prepare("INSERT INTO audit_events(command_id,actor_id,actor_evidence,operation,target_id,accepted_at,metadata_json) SELECT command_id,actor_id,'verified-form',operation,event_id,accepted_at,'{}' FROM operation_commands WHERE command_id LIKE 'old-command-%'"),
  f.db.prepare("INSERT INTO attendance_reports SELECT command_id,event_id,'alpha',1,'complete',accepted_at,'admin',command_id FROM operation_commands WHERE command_id LIKE 'old-command-%'"),
  f.db.prepare("INSERT INTO attendance_observations(report_id,event_id,person_id,code,accepted_at) SELECT report_id,event_id,'person-a','P',submitted_at FROM attendance_reports"),
  f.db.prepare("INSERT INTO term_roster_snapshots SELECT 'term-prior',person_id,last_name,first_name,'AS100',flight_id,flight_path_status,date_of_birth,'directory.upsert' FROM directory_profiles"),
 ]);
 const current=await pagedSnapshot(f);assert.deepEqual(current.manifest.scope,{termId:'term-current',currentTermId:'term-current'});assert.equal(current.snapshot.events.length,1);assert.equal(current.snapshot.observations.length,0);assert.equal(current.snapshot.terms.length,1);
 assert.deepEqual(current.manifest.previousTerms.map(t=>t.termId),['term-prior','term-older']);
 assert.equal((await f.send(read(),'/v1/admin/snapshot')).body.error.code,'SNAPSHOT_TOO_LARGE');
 const prior=await pagedSnapshot(f,{termId:'term-prior'});assert.equal(prior.snapshot.events.length,101);assert.equal(prior.snapshot.observations.length,6041);assert.equal(prior.snapshot.terms.find(t=>!t.isCurrent).roster[0].asYear,'AS100');
 assert(prior.snapshot.events.every(e=>e.termId==='term-prior'));assert.equal(await f.count('events'),203);assert.equal(await f.count('attendance_observations'),12000);
 const wrongScope=structuredClone(current.pages);wrongScope[0].scope.termId='term-prior';assert.throws(()=>assembleFrontendSnapshotPages(current.manifest,wrongScope,current.verify),/INVALID_FRONTEND_PAGE_SEQUENCE/);
 const unknown=await f.send(read({termId:'missing',section:'manifest',offset:0,revision:null}),'/v1/admin/snapshot/page');assert.equal(unknown.body.error.code,'TERM_SCOPE_UNAVAILABLE');
 const claim=(await f.send(effect({kind:'frontend.refresh'}),'/v1/admin/effects/claim')).body.effect;
 const denied=await f.send(effect({effectId:claim.effectId,claimToken:claim.claimToken,termId:'term-prior',section:'manifest',offset:0,revision:null}),'/v1/admin/effects/project/page');assert.equal(denied.body.error.code,'HISTORICAL_EFFECT_SCOPE_FORBIDDEN');
});
test('term catalog pages retain all semesters without adding them to the ordinary frontend and recheck revisions',async t=>{
 const f=await fixture(t);await f.db.prepare("INSERT INTO terms SELECT 'archived-'||value,'Archived '||value,value+10,0 FROM json_each(?)").bind(JSON.stringify(Array.from({length:40},(_,i)=>i))).run();
 const path='/v1/admin/snapshot/page',first=await f.send(read({section:'term-catalog',offset:0,revision:null}),path);assert.equal(first.status,200);assert.equal(first.body.rows.length,32);assert.equal(first.body.nextOffset,32);
 const second=await f.send(read({section:'term-catalog',offset:32,revision:first.body.revision}),path);assert.equal(second.status,200);assert.equal(second.body.rows.length,10);assert.equal(second.body.nextOffset,null);assert.equal(new Set([...first.body.rows,...second.body.rows].map(t=>t.termId)).size,42);
 assert.equal((await pagedSnapshot(f)).snapshot.terms.length,1);
 await f.send(command());assert.equal((await f.send(read({section:'term-catalog',offset:32,revision:first.body.revision}),path)).body.error.code,'SNAPSHOT_CHANGED');
 await f.db.prepare("DELETE FROM admin_grants WHERE capability='frontend.read'").run();assert.equal((await f.send(read({section:'term-catalog',offset:0,revision:null}),path)).status,403);
});
test('all live and historical page reads wait for pending future event roster refresh work',async t=>{
 const f=await fixture(t);await f.send(command('event.upsert'));await f.db.batch([
  f.db.prepare("INSERT INTO event_roster_policies(event_id,version,policy,enabled,selected_flight_ids_json,approved_command_id,approved_actor_id,approved_at,last_refreshed_at) VALUES('event-one',1,'current-active-flight-v1',1,'[\"alpha\"]','event.upsert','admin','2026-01-01T00:00:00Z',NULL)"),
  f.db.prepare("INSERT INTO event_roster_refresh_work VALUES('event-one','event.upsert','2026-01-01T00:00:00Z')")]);
 for(const extra of [{section:'manifest',offset:0,revision:null},{section:'manifest',offset:0,revision:null,termId:'term-prior'},{section:'term-catalog',offset:0,revision:null},{section:'directory-catalog',offset:0,revision:null},{section:'contacts-catalog',offset:0,revision:null}]){
  const r=await f.send(read(extra),'/v1/admin/snapshot/page');assert.equal(r.status,409);assert.equal(r.body.error.code,'EVENT_ROSTERS_PENDING');
 }
 await f.db.prepare('DELETE FROM event_roster_refresh_work').run();assert.equal((await pagedSnapshot(f)).snapshot.events.length,1);
});
test('Directory and contact catalogs export inactive unreferenced records beyond live limits without expanding ordinary pages',async t=>{
 const f=await fixture(t);await f.send(command());await f.send(command('leadership.upsert'));
 const records=JSON.stringify(Array.from({length:501},(_,i)=>i));
 await f.db.batch([
  f.db.prepare("INSERT INTO people SELECT 'alumnus-'||printf('%03d',value),'Fictional Alumnus' FROM json_each(?)").bind(records),
  f.db.prepare("INSERT INTO directory_profiles SELECT 'alumnus-'||printf('%03d',j.value),d.version,d.flight_id,d.last_name,d.first_name,d.as_year,d.rank,d.role,d.university,'alumnus-'||j.value||'@example.invalid',d.phone,d.dorm,d.cip_broad_area,d.cip_code,d.afsc,d.home_town,d.home_state,d.class_year,d.date_of_birth,'Commissioned',d.photo_link,d.updated_at FROM directory_profiles d,json_each(?) j WHERE d.person_id='person-a'").bind(records),
  f.db.prepare("INSERT INTO leadership_contacts SELECT 'old-contact-'||printf('%03d',j.value),c.version,NULL,c.last_name,c.first_name,c.rank,c.role,'contact-'||j.value||'@example.invalid',c.cell_phone,c.reports_to,c.office_phone,c.office_location,0,c.updated_at FROM leadership_contacts c,json_each(?) j WHERE c.contact_id='manual-cadre'").bind(JSON.stringify(Array.from({length:201},(_,i)=>i))),
 ]);
 const current=await pagedSnapshot(f);assert.equal(current.snapshot.people.length,1);assert.equal(current.snapshot.leadership.length,2);
 const capture=async section=>{const rows=[];let offset=0;do{const response=await f.send(read({section,offset,revision:current.manifest.revision}),'/v1/admin/snapshot/page');assert.equal(response.status,200,JSON.stringify(response.body));assert(response.body.rows.length<=32);assert(Buffer.byteLength(JSON.stringify(response.body))<=128000);rows.push(...response.body.rows);offset=response.body.nextOffset;}while(offset!==null);return rows;};
 const directory=await capture('directory-catalog'),contacts=await capture('contacts-catalog');assert.equal(directory.length,502);assert.equal(new Set(directory.map(p=>p.personId)).size,502);assert.equal(directory.filter(p=>!p.active).length,501);assert.equal(contacts.length,202);assert.equal(contacts.filter(c=>!c.active).length,201);assert.equal(directory[0].virtualContactId,undefined);assert.equal(contacts[0].version,1);
 assert.equal(await f.count('directory_profiles'),502);assert.equal(await f.count('leadership_contacts'),202);
 const path='/v1/admin/snapshot/page';assert.equal((await f.send(read({section:'directory-catalog',offset:32,revision:null}),path)).status,400);assert.equal((await f.send(read({section:'directory-catalog',termId:'term-prior',offset:0,revision:null}),path)).status,400);
 await f.send(revised(command()));for(const section of ['directory-catalog','contacts-catalog'])assert.equal((await f.send(read({section,offset:32,revision:current.manifest.revision}),path)).body.error.code,'SNAPSHOT_CHANGED');
 await f.db.prepare("DELETE FROM admin_grants WHERE capability='frontend.read'").run();for(const section of ['directory-catalog','contacts-catalog'])assert.equal((await f.send(read({section,offset:0,revision:null}),path)).status,403);
});
test('scheduled and excusal scoped notice revalidation inherits the pending event roster fence',async t=>{
 const f=await notificationFixture(t),request={...f.attendance,commandId:'pending-scope-request',source:{...f.attendance.source,submissionId:'pending-scope-request'},operation:'excusal.submit',payload:{requestId:'pending-scope-request',eventId:'event-one',personId:'person-a',requestedOutcome:'E',reason:'Fictional reason'}};assert.equal((await f.send(request,'/v1/commands')).status,200);
 await f.db.batch([f.db.prepare(`INSERT INTO event_roster_policies VALUES('event-one',1,'current-active-flight-v1',1,'["alpha"]','event.upsert','admin','2026-01-01T00:00:00.000Z',NULL)`),f.db.prepare("INSERT INTO event_roster_refresh_work VALUES('event-one','event.upsert','2026-01-01T00:00:00.000Z')")]);
 await assert.rejects(readNotificationContext(f.env,'admin',f.plan.payload),{code:'EVENT_ROSTERS_PENDING'});
 await assert.rejects(readNotificationContext(f.env,'admin',{kind:'excusal',asOf:f.plan.payload.asOf,requestId:'pending-scope-request'}),{code:'EVENT_ROSTERS_PENDING'});assert.equal(await f.count('notification_intents'),0);
});

test('a rejected full snapshot never schedules semester counts', async t => {
  const f=await fixture(t);
  const planned=[];
  const DB={prepare(sql){planned.push(sql);return f.db.prepare(sql);},batch:statements=>f.db.batch(statements)};
  await assert.rejects(frontendSnapshotPage({...f.env,DB},read({principalId:'outsider',section:'manifest',offset:0,revision:null})),{code:'NOT_AUTHORIZED'});
  assert(!planned.some(sql=>sql.includes('AS legacyBaselines')));
});

test('current baseline continuations preserve attendance order and bound late-page reads', async t => {
  const f = await fixture(t);
  assert.equal((await f.send(command('event.upsert'))).status, 200);
  const sha = createHash('sha256').update('example').digest('hex');
  await f.db.batch([
    f.db.prepare("INSERT INTO legacy_import_runs VALUES('run',?,?,?,'fixture','staging',1,'complete',1,1,1,1,1,'{}','2026-01-01','2026-01-01')").bind(sha, sha, sha),
    f.db.prepare("INSERT INTO legacy_source_occurrences VALUES('run','row',?,'matrix','evidence-only','{}','[]',NULL,'[]')").bind(sha),
    f.db.prepare("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<513) INSERT INTO people SELECT printf('example-%03d',i),'Example' FROM n"),
    f.db.prepare("INSERT INTO legacy_attendance_baselines SELECT person_id,person_id,'event-one',NULL,'run','row',7 FROM people"),
  ]);
  const path = '/v1/admin/snapshot/page';
  const manifest = await f.send(read({section:'manifest', sections:['legacyBaselines'], offset:0, revision:null}), path);
  assert.equal(manifest.status, 200);
  const request = read({section:'legacyBaselines', offset:0, revision:manifest.body.revision});
  const first = await f.send(request, path);
  assert.equal(first.body.rows.length, 256);
  assert.deepEqual(first.body.nextBaselineKey, {personId:'example-256', eventId:'event-one'});
  const secondRequest = {...request, offset:256, afterBaseline:first.body.nextBaselineKey};
  const second = await f.send(secondRequest, path);
  assert.deepEqual(second.body.rows, (await f.send({...request, offset:256}, path)).body.rows);
  let reads = 0;
  const DB = {prepare:sql=>f.db.prepare(sql), batch:async statements=>{
    const results = await f.db.batch(statements);
    reads = results.reduce((total,r)=>total+r.meta.rows_read,0);
    return results;
  }};
  const last = await frontendSnapshotPage({...f.env,DB}, {...request, offset:512, afterBaseline:second.body.nextBaselineKey});
  assert.deepEqual(last.rows.map(r=>[r.personId,r.code]), [['example-513',null]]);
  assert.equal(last.nextOffset, null);
  assert(reads<80, `Last single-record page read ${reads} rows`);
  const prior=await f.send({...secondRequest,termId:'term-prior'},path);
  assert.equal(prior.status,200);
  assert.deepEqual(prior.body.rows,[]);
  const explicit=await f.send({...secondRequest,termId:first.body.scope.currentTermId},path);
  assert.deepEqual(explicit.body.rows,second.body.rows);
  for (const [overrides,status] of [[{principalId:'outsider'},403],[{afterBaseline:{}},400],[{revision:{administration:999,operations:999}},409]]) {
    assert.equal((await f.send({...secondRequest,...overrides},path)).status,status);
  }
});


test('new-email onboarding refuses to duplicate an existing name and birth date',async t=>{
 const f=await fixture(t);await f.db.prepare("INSERT INTO adapter_sources VALUES('form','directory-form',1)").run();
 assert.equal((await f.send(command())).status,200);
 const before=await f.count('directory_profiles');
 const attempt=await f.send(enrollment('different-school@example.invalid'));
 assert.equal(attempt.status,409);assert.equal(attempt.body.error.code,'EXISTING_PROFILE');
 assert.equal(await f.count('directory_profiles'),before);
 assert.ok(!JSON.stringify(attempt.body).includes('cadet@example.invalid'));
});

test('production delivery releases only new eligible notices, respects pause and survives a repeated claim and acknowledgement',async t=>{
  const f=await fixture(t,true);
  const adapt=c=>({...c,environment:'production',generation:2,source:{...c.source,kind:'sheet'}});
  for(const c of [command(),command('event.upsert')])assert.equal((await f.send(adapt(c))).status,200);
  await f.db.prepare("INSERT INTO admin_grants VALUES('admin','notifications.manage','wing','*')").run();
  const base={environment:'production',generation:2,principalId:'admin',workerId:'sender'};
  const claim=()=>f.send({...base,claimId:'production-claim'},'/v1/admin/notifications/delivery/claim');
  const plan=adapt({...command(),commandId:'plan',operation:'notifications.plan',payload:{kind:'scheduled',asOf:'2026-01-01T10:00:00.000Z',requestId:null}});
  assert.equal((await claim()).body.attempted,false);
  await f.db.prepare("UPDATE notification_delivery_control SET mode='production',daily_recipient_budget=100").run();
  const before={...plan,commandId:'before',source:{...plan.source,submissionId:'before'},payload:{...plan.payload,asOf:'2025-12-31T10:00:00.000Z'}};
  assert.equal((await f.send(before,noticePath)).status,200);
  assert.equal((await claim()).body.attempted,false);
  assert.equal((await f.send(plan,noticePath)).status,200);
  const c=(await claim()).body;assert.equal(c.mode,'production');assert.equal(c.attempted,true);
  assert.deepEqual((await claim()).body,c);
  await f.db.prepare("UPDATE notification_delivery_control SET mode='suppressed',daily_recipient_budget=0").run();
  assert.equal((await claim()).body.attempted,false);
  const ack={...base,claimToken:c.claimToken,attemptId:c.attemptId,outcome:'confirmed',providerReference:null};
  for(let i=0;i<2;i++)assert.equal((await f.send(ack,'/v1/admin/notifications/delivery/complete')).body.state,'sent');
  assert.equal(await f.count('notification_attempts'),1);
});
