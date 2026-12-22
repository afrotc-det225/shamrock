import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Miniflare, Log, LogLevel } from 'miniflare';
import { initializeLocalDatabase } from '../../scripts/lib/v3-local-database.mjs';
import worker from '../../.build/v3/apps/worker/src/index.js';
import { acceptCatalogCommand, readOrganizationalCatalog } from '../../.build/v3/apps/worker/src/organizational-catalog.js';
import { parseCatalogCommand, prepareCatalogCommand } from '../../.build/v3/packages/domain/src/organizational-catalog.js';
import { frontendSnapshot } from '../../.build/v3/apps/worker/src/admin.js';
import { buildExcusalPublicationTables } from '../../.build/v3/apps/google-adapter/src/frontend-supplemental.js';
import {buildCoherentFrontendModel} from '../../.build/v3/apps/google-adapter/src/frontend-runtime.js';
import {planFrontendPublication,frontendLiteralCell} from '../../.build/v3/apps/google-adapter/src/frontend-publication.js';
import {effectivePermissionMembers} from '../../.build/v3/apps/worker/src/permission-grants.js';
const secret = 'fictional-catalog-test-secret-never-deploy', hash = v => createHash('sha256').update(JSON.stringify(v)).digest('hex'), read = { environment: 'local', generation: 1, principalId: 'manager' };
const envelope = (id, operation, payload, principalId = 'manager') => ({ contractVersion: 1, commandId: id, environment: 'local', generation: 1, actor: { principalId, evidence: 'authenticated-confirmation' }, source: { kind: 'test', resourceKey: 'console', submissionId: id, revision: 1 }, operation, payload });
const flight = (id = 'rename', payload = {}) => envelope(id, 'flight.upsert', { flightId: 'alpha', label: 'Alpha', squadronId: 'blue', active: true, expectedVersion: 1, reason: 'Reviewed catalog maintenance', ...payload });
const profile = { lastName: 'Example', firstName: 'Cadet', asYear: 'AS100', rank: 'C/AB', role: '', university: 'Notre Dame', email: 'cadet@example.invalid', phone: '', dorm: '', cipBroadArea: '', cipCode: '', afsc: '', homeTown: '', homeState: '', classYear: '2030', dateOfBirth: null, flightPathStatus: 'Active 3/4', photoLink: '' };
async function fixture(t) {
    const mf = new Miniflare({ modules: true, scriptPath: resolve('.build/v3-artifacts/worker.mjs'), compatibilityDate: '2026-07-01', d1Databases: { DB: 'catalog-test' }, log: new Log(LogLevel.NONE) });
    t.after(() => mf.dispose());
    const db = await mf.getD1Database('DB');
    await initializeLocalDatabase(db);
    await db.batch([db.prepare("INSERT INTO system_control VALUES(1,'local',1,1)"), db.prepare("INSERT INTO principals VALUES('manager',NULL,1),('publisher',NULL,1),('blue-leader',NULL,1),('gold-leader',NULL,1),('flight-manager',NULL,1)"), db.prepare("INSERT INTO permission_managers VALUES('manager',1)"), db.prepare("INSERT INTO permission_publishers VALUES('publisher',1)"), db.prepare("INSERT INTO organizational_units VALUES('alpha','Alpha',1),('bravo','Bravo',1)"), db.prepare("INSERT INTO squadrons VALUES('blue','Blue'),('gold','Gold')"), db.prepare("INSERT INTO flight_hierarchy VALUES('alpha','blue'),('bravo','gold')"), db.prepare("INSERT INTO terms VALUES('current','Current',1,1)"), db.prepare(`INSERT INTO admin_grants SELECT 'manager',value,'wing','*' FROM json_each('["directory.manage","events.manage","frontend.read","leadership.manage","notifications.manage"]')`), db.prepare("INSERT INTO admin_grants VALUES('flight-manager','directory.manage','flight','alpha')"), db.prepare("INSERT INTO adapter_sources VALUES('test','console',1)"), db.prepare("INSERT INTO access_grants VALUES('manager','excusal.submit','alpha','unit')")]);
    const env = { DB: db, ENVIRONMENT: 'local', GENERATION: '1', BRIDGE_KEY_ID: 'fixture', BRIDGE_SECRET: secret };
    async function send(c, path = '/v1/admin/commands') { const body = JSON.stringify(c), timestamp = String(Math.floor(Date.now() / 1000)), digest = createHash('sha256').update(body).digest('hex'), signature = createHmac('sha256', secret).update(`POST\n${path}\n${timestamp}\n${digest}`).digest('hex'); const r = await worker.fetch(new Request('https://fixture.invalid' + path, { method: 'POST', body, headers: { 'content-type': 'application/json', 'x-shamrock-key-id': 'fixture', 'x-shamrock-timestamp': timestamp, 'x-shamrock-signature': signature } }), env); return { status: r.status, body: await r.json() }; }
    async function ok(c, path) { const r = await send(c, path); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; }
    async function records() { await ok(envelope('cadet', 'directory.upsert', { personId: 'cadet', flightId: 'alpha', expectedVersion: 0, profile })); await ok(envelope('event', 'event.upsert', { eventId: 'event', expectedVersion: 0, termId: 'current', eventType: 'llab', trainingWeek: 1, displayOrder: 1, label: 'Current LLAB', columnLabel: 'LLAB', expectedGroup: 'All Cadets', flightIds: ['alpha'], eligiblePersonIds: ['cadet'], status: 'active', startAt: '2035-01-02T16:00:00.000Z', endAt: '2035-01-02T17:00:00.000Z', location: '', notes: '' })); }
    async function fence(c, version, raw = false) { await ok({ ...read, principalId: 'publisher', commandId: c.commandId, payloadSha256: hash(raw ? c : parseCatalogCommand(c)), expectedVersion: version, checkpointSha256: 'a'.repeat(64) }, '/v1/admin/permissions/fence'); }
    async function enable() { for (const squad of ['blue', 'gold'])
        await ok(envelope('contact-' + squad, 'leadership.upsert', { contactId: squad, expectedVersion: 0, personId: null, profile: { lastName: 'Example', firstName: squad, rank: 'C/Capt', role: squad[0].toUpperCase() + squad.slice(1) + ' Squadron Commander', email: squad + '@example.invalid', cellPhone: '' }, reportsTo: '', officePhone: '', officeLocation: '', active: true })); const c = { ...read, commandId: 'enable', expectedVersion: 0, accounts: ['blue', 'gold'].map(s => ({ principalId: s + '-leader', personId: null, email: s + '@example.invalid' })), revokePrincipalIds: [], operationalSquadronIds: ['blue', 'gold'] }; await fence(c, 0, true); await ok(c, '/v1/admin/permissions/commands'); }
    const submit = id => envelope('submit-' + id, 'excusal.submit', { requestId: id, personId: 'cadet', eventId: 'event', expectedEventVersion: 1, requestedOutcome: 'E', reason: 'Fictional request' });
    const decide = (id, principal) => envelope('decision-' + id + '-' + principal, 'excusal.decide', { requestId: id, expectedVersion: 1, decision: 'Denied', reason: 'Reviewed request' }, principal);
    return { db, env, send, ok, records, enable, fence, submit, decide };
}
test('catalog helper derives stable version and rejects unsupported fields or production identity', async (t) => { const f = await fixture(t), catalog = await readOrganizationalCatalog(f.env, read), c = flight(); const { operation, payload, ...identity } = c; assert.equal(prepareCatalogCommand(catalog, identity, { kind: 'flight', value: { flightId: 'alpha', label: 'Falcon', squadronId: 'gold', active: true }, reason: 'Reviewed move' }).payload.expectedVersion, 1); assert.throws(() => parseCatalogCommand({ ...c, environment: 'production' })); assert.throws(() => parseCatalogCommand({ ...c, payload: { ...payload, dropHistory: true } })); assert.throws(() => prepareCatalogCommand(catalog, identity, { kind: 'flight', value: { flightId: 'alpha', label: 'Falcon', squadronId: 'missing', active: true }, reason: 'Reviewed move' })); });
test('Flight and Squadron create, rename, reparent and unreferenced retirement are audited, versioned and replay-safe', async (t) => { const f = await fixture(t); const squad = envelope('new-squad', 'squadron.upsert', { squadronId: 'support', label: 'Support', expectedVersion: 0, reason: 'Reviewed support catalog' }); await f.ok(squad); await f.ok({ ...squad, commandId: 'rename-squad', source: { ...squad.source, submissionId: 'rename-squad' }, payload: { ...squad.payload, label: 'Mission Support', expectedVersion: 1 } }); const c = flight('new-flight', { flightId: 'echo', label: 'Echo', squadronId: 'support', expectedVersion: 0 }); await f.ok(c); const renamed = flight('rename-flight', { flightId: 'echo', label: 'Eagle', squadronId: 'gold' }); const first = await f.ok(renamed); assert.deepEqual(await f.ok(renamed), first); assert.equal((await f.send(flight('stale', { flightId: 'echo' }))).status, 409); await f.ok(flight('retire', { flightId: 'echo', label: 'Eagle', squadronId: 'gold', active: false, expectedVersion: 2 })); const view = await readOrganizationalCatalog(f.env, read); assert.deepEqual(view.flights.find(r => r.flightId === 'echo'), { flightId: 'echo', label: 'Eagle', squadronId: 'gold', active: false, version: 3, rosterVersion: null }); assert.equal((await f.db.prepare("SELECT COUNT(*) AS n FROM admin_audit_events WHERE target_id='echo'").first()).n, 3); assert.equal((await f.db.prepare("SELECT COUNT(*) AS n FROM organizational_units WHERE unit_id='echo'").first()).n, 0); await f.ok(flight('reactivate', { flightId: 'echo', label: 'Eagle', squadronId: 'gold', expectedVersion: 3 })); assert.equal((await f.send(flight('duplicate-label', { label: 'Eagle' }))).status, 409); assert.equal((await f.send(envelope('rename-blue', 'squadron.upsert', { squadronId: 'blue', label: 'Other', expectedVersion: 1, reason: 'Test' }))).body.error.code, 'OPERATIONAL_SQUADRON_POLICY'); });
test('used Flight retirement, revoked authority, missing source and failed audit leave all catalog state unchanged', async (t) => { const f = await fixture(t); await f.records(); assert.equal((await f.send(flight('retire-used', { active: false }))).status, 409); const outsider = flight(); outsider.actor.principalId = 'flight-manager'; assert.equal((await f.send(outsider)).status, 403); await f.db.prepare("UPDATE adapter_sources SET active=0").run(); assert.equal((await f.send(flight())).status, 403); await f.db.prepare("UPDATE adapter_sources SET active=1").run(); await f.db.prepare("CREATE TRIGGER catalog_audit_failure BEFORE INSERT ON admin_audit_events BEGIN SELECT RAISE(ABORT,'fictional'); END").run(); assert.equal((await f.send(flight('failed', { label: 'Falcon' }))).status, 409); assert.equal((await f.db.prepare("SELECT label FROM organizational_units WHERE unit_id='alpha'").first()).label, 'Alpha'); assert.equal((await f.db.prepare("SELECT COUNT(*) AS n FROM command_registry WHERE command_id='failed'").first()).n, 0); });
test('reparent preserves captured Excusal queue, decision authority and new submission scope behind a native permission fence', async (t) => {
    const f = await fixture(t);
    await f.records();
    await f.ok(f.submit('before'), '/v1/commands');
    await f.enable();
    const move = flight('move', { label: 'Falcon', squadronId: 'gold' });
    assert.equal((await f.send(move)).body.error.code, 'PERMISSION_FENCE_REQUIRED');
    await f.fence(move, 1);
    await f.ok(move);
    assert.equal((await f.db.prepare("SELECT squadron_id FROM excusal_request_scopes WHERE request_id='before'").first()).squadron_id, 'blue');
    await f.ok(f.submit('after'), '/v1/commands');
    assert.equal((await f.db.prepare("SELECT squadron_id FROM excusal_request_scopes WHERE request_id='after'").first()).squadron_id, 'gold');
    const snapshot = await frontendSnapshot(f.env, read), tables = buildExcusalPublicationTables({ snapshot, blueSquadronId: 'blue', goldSquadronId: 'gold', timeZone: 'UTC' });
    assert.deepEqual(tables.map(t => t.rows.map(r => [r.key, r.values.flight])), [[['before', 'Alpha']], [['after', 'Falcon']]]);
    assert.equal((await f.send(f.decide('before', 'gold-leader'), '/v1/commands')).status, 403);
    await f.ok(f.decide('before', 'blue-leader'), '/v1/commands');
    assert.equal((await f.send(f.decide('after', 'blue-leader'), '/v1/commands')).status, 403);
    await f.ok(f.decide('after', 'gold-leader'), '/v1/commands');
    const task = (await f.db.prepare("SELECT request_json FROM excusal_notification_tasks WHERE request_id='before' ORDER BY request_version DESC LIMIT 1").first()).request_json;
    assert.equal(JSON.parse(task).capturedSquadronId, 'blue');
    const delayed = await f.db.prepare("SELECT task_id,request_json FROM excusal_notification_tasks WHERE request_id='before' AND request_version=1").first();
    const oldTask = JSON.parse(delayed.request_json);
    for (const key of ['capturedSquadronId', 'capturedSquadronLabel', 'capturedFlightLabel', 'scopeEvidence'])
        delete oldTask[key];
    await f.db.prepare('UPDATE excusal_notification_tasks SET request_json=? WHERE task_id=?').bind(JSON.stringify(oldTask), delayed.task_id).run();
    await f.ok({ ...read, sourceKind: 'test', sourceResource: 'console', taskId: delayed.task_id }, '/v1/admin/notifications/process');
    const intent = await f.db.prepare("SELECT scope_id,to_json,kind FROM notification_intents WHERE kind='excusal-submitted' AND reply_to IS NOT NULL").first();
    assert.equal(intent.scope_id, 'blue');
    assert.ok(JSON.parse(intent.to_json).includes('blue@example.invalid'));
    await f.db.prepare("UPDATE leadership_contacts SET active=0 WHERE contact_id='blue'").run();
    assert.equal((await f.send(f.decide('before', 'blue-leader'), '/v1/commands')).status, 403);
});
test('migration freezes unambiguous retained legacy Squadron labels and explicitly labels observed fallback', async () => { const db = new DatabaseSync(':memory:'); try {
    db.exec(`CREATE TABLE organizational_units(unit_id TEXT PRIMARY KEY,label TEXT,roster_version INTEGER);CREATE TABLE squadrons(squadron_id TEXT PRIMARY KEY,label TEXT);CREATE TABLE flight_hierarchy(unit_id TEXT,squadron_id TEXT);CREATE TABLE admin_commands(command_id TEXT PRIMARY KEY);CREATE TABLE excusal_records(request_id TEXT PRIMARY KEY,unit_id TEXT,legacy_adoption_id TEXT,legacy_occurrence_id TEXT);CREATE TABLE legacy_operational_adoption_rows(adoption_id TEXT,source_occurrence_id TEXT,kind TEXT,disposition TEXT,evidence_json TEXT);INSERT INTO organizational_units VALUES('a','Renamed',2);INSERT INTO squadrons VALUES('blue','Blue'),('gold','Gold');INSERT INTO flight_hierarchy VALUES('a','gold');INSERT INTO excusal_records VALUES('legacy','a','adopt','source'),('unknown','a',NULL,NULL);`);
    const evidence = JSON.stringify({ record: { flight: 'Alpha', squadron: 'Blue' } });
    db.prepare("INSERT INTO legacy_operational_adoption_rows VALUES('adopt','source','excusal','adopted',?)").run(evidence);
    db.exec(await readFile(new URL('../../database/migrations/0015_organizational_catalog.sql', import.meta.url), 'utf8'));
    assert.deepEqual(db.prepare('SELECT request_id,squadron_id,flight_label,evidence FROM excusal_request_scopes ORDER BY request_id').all().map(r => ({ ...r })), [{ request_id: 'legacy', squadron_id: 'blue', flight_label: 'Alpha', evidence: 'legacy-source' }, { request_id: 'unknown', squadron_id: 'gold', flight_label: 'Renamed', evidence: 'observed-migration' }]);
    assert.equal(db.prepare('SELECT evidence_json FROM legacy_operational_adoption_rows').get().evidence_json, evidence);
}
finally {
    db.close();
} });
test('canonical Flight role labels follow a rename, future managed rosters refresh, and previous captures stay untouched', async (t) => { const f = await fixture(t); await f.records(); await f.db.prepare("UPDATE directory_profiles SET role='Alpha Flight Commander' WHERE person_id='cadet'").run(); await f.db.prepare("INSERT INTO event_units VALUES('event','bravo')").run(); const preview = await f.ok({ ...read, eventId: 'event', mode: 'enable' }, '/v1/admin/event-rosters/preview'); await f.ok(envelope('manage-roster', 'event.roster.apply', { eventId: preview.eventId, mode: preview.mode, basisAt: preview.basisAt, previewHash: preview.previewHash })); const version = (await f.db.prepare("SELECT version FROM event_details WHERE event_id='event'").first()).version; await f.ok(flight('abroad-policy', { label: 'Abroad' })); assert.deepEqual(await f.db.prepare("SELECT role,version FROM directory_profiles WHERE person_id='cadet'").first(), { role: 'Abroad Flight Commander', version: 2 }); assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM event_roster_refresh_work').first()).n, 1); await f.db.prepare("INSERT INTO adapter_sources VALUES('sheet','console',1)").run(); await f.ok({ ...read, sourceResource: 'console' }, '/v1/admin/event-rosters/refresh'); assert.equal((await f.db.prepare("SELECT COUNT(*) AS n FROM event_roster_members WHERE event_id='event' AND version=?").bind(version).first()).n, 1); const fresh = (await f.db.prepare("SELECT version FROM event_details WHERE event_id='event'").first()).version; assert.equal((await f.db.prepare("SELECT COUNT(*) AS n FROM event_roster_members WHERE event_id='event' AND version=?").bind(fresh).first()).n, 0); const audit = JSON.parse((await f.db.prepare("SELECT after_json FROM admin_audit_events WHERE command_id='abroad-policy'").first()).after_json); assert.equal(audit.roleLabels[0].before, 'Alpha Flight Commander'); assert.equal(audit.roleLabels[0].after, 'Abroad Flight Commander'); });
test('enabled catalog mutation stays below the Free statement bound, and late revocation rolls back exact scope and audit', async (t) => { const f = await fixture(t); await f.records(); await f.enable(); const c = flight('bounded-move', { squadronId: 'gold' }); await f.fence(c, 1); let statements = 0; const DB = { prepare: sql => { statements++; return f.db.prepare(sql); }, batch: items => f.db.batch(items) }; await acceptCatalogCommand({ ...f.env, DB }, c); assert.ok(statements < 50, `catalog prepared ${statements} statements`); t.diagnostic(`Fenced catalog mutation prepared ${statements} D1 statements.`); const next = flight('revoked-move', { expectedVersion: 2 }); await f.fence(next, 2); let batches = 0; const raced = { prepare: sql => f.db.prepare(sql), batch: async (items) => { if (++batches === 3)
        await f.db.prepare("DELETE FROM admin_grants WHERE principal_id='manager' AND capability='directory.manage'").run(); return f.db.batch(items); } }; await assert.rejects(acceptCatalogCommand({ ...f.env, DB: raced }, next), e => e.code === 'CATALOG_CONFLICT'); assert.equal((await f.db.prepare("SELECT squadron_id FROM flight_hierarchy WHERE unit_id='alpha'").first()).squadron_id, 'gold'); assert.equal((await f.db.prepare("SELECT COUNT(*) AS n FROM admin_audit_events WHERE command_id='revoked-move'").first()).n, 0); assert.equal((await f.send(c)).status, 403); });
test('missing live capture fails closed for publication and delayed notifications after a later hierarchy change', async (t) => { const f = await fixture(t); await f.records(); await f.ok(f.submit('uncaptured'), '/v1/commands'); await f.db.prepare("DELETE FROM excusal_request_scopes WHERE request_id='uncaptured'").run(); const snapshot = await frontendSnapshot(f.env, read); assert.throws(() => buildExcusalPublicationTables({ snapshot, blueSquadronId: 'blue', goldSquadronId: 'gold', timeZone: 'UTC' })); const task = (await f.db.prepare('SELECT task_id FROM excusal_notification_tasks').first()).task_id; const r = await f.send({ ...read, sourceKind: 'test', sourceResource: 'console', taskId: task }, '/v1/admin/notifications/process'); assert.equal(r.status, 409); assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM notification_intents').first()).n, 0); assert.equal((await f.send(flight('blocked-move', { squadronId: 'gold' }))).status, 409); });
test('catalog display changes advance every affected profile once and publish over sorted rows without accepting stale inputs',async t=>{
 const f=await fixture(t);await f.records();
 for(const [personId,flightId,role,status] of [['leader','alpha','Alpha Flight Commander','Active 3/4'],['retained','alpha','','Inactive'],['unrelated','bravo','','Active 3/4']])await f.ok(envelope(`create-${personId}`,'directory.upsert',{personId,flightId,expectedVersion:0,profile:{...profile,firstName:personId,email:`${personId}@example.invalid`,role,flightPathStatus:status}}));
 const before=await frontendSnapshot(f.env,read),base=buildCoherentFrontendModel(before,'2026-11-16').tables.find(t=>t.kind==='directory');
 const current={sheetId:100,tableId:'directory',gridRowCount:20,gridColumnCount:base.columns.length,headers:base.columns.map(c=>c.header),labels:base.columns.map(c=>c.label),rows:[...base.rows].reverse().map(r=>base.columns.map(c=>frontendLiteralCell(r.values[c.header]??null))),range:{sheetId:100,startRowIndex:1,endRowIndex:base.rows.length+2,startColumnIndex:0,endColumnIndex:base.columns.length},hiddenColumns:[base.columns.findIndex(c=>c.header==='person_id')],machineRowHidden:true};
 const key=current.headers.indexOf('person_id'),flightColumn=current.headers.indexOf('flight'),cadet=current.rows.find(r=>r[key].userEnteredValue.stringValue==='cadet');cadet[flightColumn]=frontendLiteralCell('Bravo');
 const rename=flight('rename-all',{label:'Falcon'});await f.ok(rename);const first=await f.db.prepare('SELECT person_id,version,role FROM directory_profiles ORDER BY person_id').all();assert.deepEqual(first.results.map(r=>[r.person_id,r.version]),[['cadet',2],['leader',2],['retained',2],['unrelated',1]]);assert.equal(first.results.find(r=>r.person_id==='leader').role,'Falcon Flight Commander');await f.ok(rename);assert.deepEqual((await f.db.prepare('SELECT person_id,version,role FROM directory_profiles ORDER BY person_id').all()).results,first.results);
 const after=await frontendSnapshot(f.env,read),table=buildCoherentFrontendModel(after,'2026-11-16').tables.find(t=>t.kind==='directory'),seeds=table.columns.filter(c=>c.seedKey).map((c,i)=>({key:c.seedKey,sheetId:700,rowIndex:2,columnIndex:i,protected:true,hidden:true,nativeStyleVersion:'reviewed',expectedRule:{strict:true,condition:{type:'ONE_OF_RANGE',values:[{userEnteredValue:"='Data Legend'!$A$3:$A"}]}},observedRule:{strict:true,condition:{type:'ONE_OF_RANGE',values:[{userEnteredValue:"='Data Legend'!$A$3:$A"}]}}}));
 const publication=planFrontendPublication({generation:1,revision:after.revision,table,current,baseline:{generation:1,revision:before.revision,rows:base.rows},drafts:[],seeds,editFenceVerified:true});assert.equal(publication.retainedDrafts.find(d=>d.key==='cadet').baseVersion,1);assert.equal(publication.retainedDrafts.find(d=>d.key==='cadet').value,'Bravo');assert.ok(publication.diagnostics.some(d=>d.key==='cadet'&&d.code==='version-conflict'));assert.deepEqual(publication.expectedAfter.rows.map(r=>r[key]),current.rows.map(r=>r[key]));
 assert.equal((await f.send(envelope('stale-profile','directory.upsert',{personId:'cadet',flightId:'bravo',expectedVersion:1,profile}))).status,409);
 await f.ok(flight('move-all',{label:'Falcon',squadronId:'gold',expectedVersion:2}));assert.deepEqual((await f.db.prepare('SELECT person_id,version FROM directory_profiles ORDER BY person_id').all()).results.map(r=>[r.person_id,r.version]),[['cadet',3],['leader',3],['retained',3],['unrelated',1]]);
 const audit=JSON.parse((await f.db.prepare("SELECT after_json FROM admin_audit_events WHERE command_id='rename-all'").first()).after_json);assert.equal(audit.profileVersions.length,3);assert.ok(audit.profileVersions.every(p=>p.before===1&&p.after===2));
});
test('Squadron label changes update its profiles, while no-op catalog updates and failed audits cannot advance versions',async t=>{
 const f=await fixture(t);await f.records();await f.ok(envelope('create-support','squadron.upsert',{squadronId:'support',label:'Support',expectedVersion:0,reason:'Reviewed catalog'}));await f.ok(flight('move-support',{squadronId:'support'}));
 assert.equal((await f.db.prepare("SELECT version FROM directory_profiles WHERE person_id='cadet'").first()).version,2);
 await f.ok(envelope('rename-support','squadron.upsert',{squadronId:'support',label:'Mission Support',expectedVersion:1,reason:'Reviewed catalog'}));assert.equal((await f.db.prepare("SELECT version FROM directory_profiles WHERE person_id='cadet'").first()).version,3);
 await f.ok(flight('same-flight',{squadronId:'support',expectedVersion:2}));assert.equal((await f.db.prepare("SELECT version FROM directory_profiles WHERE person_id='cadet'").first()).version,3);
 await f.db.prepare("CREATE TRIGGER fail_catalog_audit BEFORE INSERT ON admin_audit_events BEGIN SELECT RAISE(ABORT,'fictional failure'); END").run();assert.equal((await f.send(flight('failed-version',{label:'Falcon',squadronId:'support',expectedVersion:3}))).status,409);assert.equal((await f.db.prepare("SELECT version FROM directory_profiles WHERE person_id='cadet'").first()).version,3);assert.equal((await f.db.prepare("SELECT label FROM organizational_units WHERE unit_id='alpha'").first()).label,'Alpha');
});
test('catalog changes rebuild derived role members against the same advanced profile version under the native fence',async t=>{
 const f=await fixture(t);await f.records();await f.ok(envelope('cadet-role','directory.upsert',{personId:'cadet',flightId:'alpha',expectedVersion:1,profile:{...profile,role:'Alpha Flight Commander'}}));await f.db.prepare("INSERT INTO principals VALUES('cadet-leader','cadet',1)").run();await f.enable();
 const enroll={...read,commandId:'enroll-cadet-leader',expectedVersion:1,accounts:[{principalId:'cadet-leader',personId:'cadet',email:profile.email}],revokePrincipalIds:[],operationalSquadronIds:['blue','gold']};await f.fence(enroll,1,true);await f.ok(enroll,'/v1/admin/permissions/commands');
 const rename=flight('role-version',{label:'Falcon'});await f.fence(rename,2);await f.ok(rename);
 const member=await f.db.prepare(`SELECT source_version,source_role,source_flight_id FROM ${effectivePermissionMembers} WHERE principal_id='cadet-leader'`).first();assert.deepEqual(member,{source_version:3,source_role:'Falcon Flight Commander',source_flight_id:'alpha'});assert.equal((await f.db.prepare("SELECT version FROM directory_profiles WHERE person_id='cadet'").first()).version,3);
 const move=flight('role-reparent',{label:'Falcon',squadronId:'gold',expectedVersion:2});await f.fence(move,3);await f.ok(move);assert.equal((await f.db.prepare(`SELECT source_version FROM ${effectivePermissionMembers} WHERE principal_id='cadet-leader'`).first()).source_version,4);
});

test('Wing organization revisions require current access, retain audit history and reject stale saves', async t => {
    const f = await fixture(t);
    const path = '/v1/admin/wing-organization', savePath = path + '/save';
    const initial = await f.ok(read, path);
    assert.deepEqual(initial, { termId:'current', canEdit:true, version:0, positions:[] });
    assert.equal((await f.send({...read, principalId:'flight-manager'},path)).status,403);
    const position = {id:'job:sample',title:'Training Liaison',code:'225 CW/XX',parentId:'wing'};
    const save = {...read, termId:'current', expectedVersion:0, requestId:'sample-save', positions:[position]};
    const updated = await f.ok(save,savePath);
    assert.equal(updated.version,1);
    assert.deepEqual(updated.positions,[position]);
    assert.deepEqual(await f.ok(save,savePath),updated);
    assert.equal((await f.send({...save, requestId:'stale-save'},savePath)).status,409);
    assert.equal((await f.send({...save, requestId:'cycle', expectedVersion:1, positions:[{...position,parentId:position.id}]},savePath)).status,400);
    await f.db.prepare("DELETE FROM admin_grants WHERE principal_id='manager' AND capability='directory.manage'").run();
    assert.equal((await f.send({...save, requestId:'revoked', expectedVersion:1},savePath)).status,403);
    const readOnly=await f.ok(read,path);
    assert.equal(readOnly.canEdit,false);
    assert.equal(readOnly.version,1);
    assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM wing_organization_revisions').first()).n,1);
});

test('chart assignments replace both holders atomically and retain every other Directory field',async t=>{
    const f=await fixture(t);
    await f.records();
    await f.ok(envelope('second','directory.upsert',{personId:'second',flightId:'bravo',expectedVersion:0,
        profile:{...profile,email:'second-'+profile.email,role:'Training Liaison; Fitness Operations'}}));
    const payload={termId:'current',expectedVersion:0,positions:[{id:'job:liaison',parentId:'wing',title:'Training Liaison',code:''}],
        versions:[['second',1],['cadet',1]],assignments:[{personId:'second',version:1,role:'Fitness Operations'},{personId:'cadet',version:1,role:'Training Liaison'}]};
    const cmd=envelope('save-roles','wing.assignments',payload);
    assert.equal((await f.send(envelope('forbidden','wing.assignments',payload,'flight-manager'))).status,403);
    assert.equal((await f.send(envelope('bad','wing.assignments',{...payload,versions:[['cadet',1]]}))).status,409);
    assert.equal((await f.send(envelope('inject','wing.assignments',{...payload,assignments:[{...payload.assignments[0],rank:'C/Col'}]}))).status,400);
    await f.db.prepare("CREATE TRIGGER fail_save BEFORE INSERT ON admin_audit_events BEGIN SELECT RAISE(ABORT,'test'); END").run();
    assert.equal((await f.send(cmd)).status,409);
    assert.equal((await f.db.prepare("SELECT count(*) n FROM directory_profiles WHERE version=1").first()).n,2);
    assert.equal((await f.db.prepare("SELECT count(*) n FROM wing_organization_revisions").first()).n,0);
    await f.db.prepare("DROP TRIGGER fail_save").run();
    const receipt=await f.ok(cmd);
    assert.equal(receipt.version,1);
    assert.deepEqual(await f.ok(cmd),receipt);
    assert.equal((await f.send({...cmd,payload:{...payload,positions:[]}})).status,409);
    assert.deepEqual((await f.db.prepare("SELECT role,version,flight_id,rank FROM directory_profiles ORDER BY person_id").all()).results,
        [{role:'Training Liaison',version:2,flight_id:'alpha',rank:profile.rank},{role:'Fitness Operations',version:2,flight_id:'bravo',rank:profile.rank}]);
    assert.equal((await f.db.prepare("SELECT count(*) n FROM admin_audit_events WHERE operation='wing.assignments'").first()).n,1);
});

test('ordinary assignments preserve policy and access-bearing titles require native verification',async t=>{
    const f=await fixture(t);await f.records();await f.enable();
    const command=(id,role,version)=>envelope(id,'wing.assignments',{termId:'current',expectedVersion:version-1,
        positions:[],versions:[['cadet',version]],assignments:[{personId:'cadet',version,role}]});
    const neutral=command('ordinary','Fitness Operations',1);
    assert.equal((await f.send(neutral)).status,409);
    await f.db.prepare("UPDATE permission_refresh_jobs SET state='done'").run();
    await f.db.prepare("INSERT INTO admin_grants VALUES('manager','attendance.correct','wing','*')").run();
    await f.ok(neutral);
    const protectedRole=command('command-role','Alpha Flight Commander',2);
    const result=await f.send(protectedRole);
    assert.equal(result.body.error.code,'PERMISSION_FENCE_REQUIRED');
    await f.fence(protectedRole,2,true);
    assert.equal((await f.ok(protectedRole)).version,2);
    assert.equal((await f.db.prepare('SELECT version FROM permission_policy_control').first()).version,3);
});
