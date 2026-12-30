import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,createHmac} from 'node:crypto';
import {resolve, join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync} from 'node:fs';
import {productionBootstrap} from '../../scripts/lib/production-schema.mjs';
import {prepare} from '../../scripts/prepare-history-files.mjs';
import {Miniflare,Log,LogLevel} from 'miniflare';
import {initializeLocalDatabase} from '../../scripts/lib/v3-local-database.mjs';
import {buildLegacyHistoryReport,calculateLegacySavedCredit,legacyHistoryTable} from '../../.build/v3/packages/domain/src/legacy-history.js';
import {listLegacyHistory,readLegacyHistory} from '../../.build/v3/apps/worker/src/legacy-history.js';
const at='2026-11-06T12:00:00.000Z',currentCredit=['P','T','E','ES','MED'],currentTotal=['P','T','A','U','E','ES','MED'];
function formula(credit=currentCredit,total=currentTotal,{end='J',llab=false}={}){const summary=llab?'G':'F';return `=ARRAYFORMULA(IF(ROW(${summary}$3:${summary})<3,"",BYROW($H$3:$${end},LAMBDA(r,LET(`+(llab?`h,$H$1:$${end}$1,mask,BYCOL(h,LAMBDA(hd,IF(REGEXMATCH(hd,"(?i)llab"),1,0))),`:'')+`cred,BYCOL(r,LAMBDA(c,IF(SUM(COUNTIF(c,{"${credit.join('","')}"}))>0,1,0))),tot,BYCOL(r,LAMBDA(c,IF(SUM(COUNTIF(c,{"${total.join('","')}"}))>0,1,0))),num,SUM(${llab?'mask*':''}cred),den,SUM(${llab?'mask*':''}tot),IF(den=0,1,num/den))))))`;}
function fixture(){const columns=['TW-01 LLAB','TW-01 Mando','TW-02 LLAB'].map((header,i)=>({columnIndex:7+i,header,snapshotEventId:`snapshot-event-${i}`,eventId:null}));const row={occurrenceId:'row-one',personId:null,identityLabels:['example','one','as100','alpha','blue'],events:columns.map((c,i)=>({...c,code:i===0?'P':i===1?'A':'U'})),overall:.5,llab:1,creditFormulaEvidence:{overall:formula(currentCredit,currentTotal,{end:'I'}),llab:formula(currentCredit,currentTotal,{end:'I',llab:true}),arrayAnchorRowIndex:2},personEvidence:null};return {snapshotId:'archive-one',sourceSnapshotSha256:'a'.repeat(64),importedAt:at,metadata:{sourceTitle:'Fictional archive Attendance',periodLabel:'Fictional term',isCurrent:false,authority:'retained-source-copy',companionDirectoryFound:true,columns},sourceRoster:[{personId:null,directoryOccurrenceId:'directory-one',profile:{last_name:'Example',first_name:'One',as_year:'AS100',flight:'Alpha',squadron:'Blue',flight_path_status:'Commissioned'},identityEvidence:'retained-companion-directory-email',eventEligibility:'not-reconstructable-from-term-roster'}],rows:[{row,sourceLabels:['Example','One','AS100','Alpha','Blue']}]};}
test('source row keys preserve unresolved alumni, exact excluded columns, saved values and original labels',()=>{
 const report=buildLegacyHistoryReport(fixture());assert.equal(report.rows[0].identityStatus,'unresolved');assert.equal(report.rows[0].personId,null);assert.equal(report.rows[0].lastName,'Example');assert.equal(report.rows[0].overall.calculated,.5);assert.equal(report.rows[0].llab.calculated,1);assert.deepEqual(report.rows[0].overall.excludedEventIds,['snapshot-event-2']);assert.equal(report.rows[0].cells[2].code,'U');assert.equal(report.summary.formulaMatches,2);assert.equal(report.eventEligibility,'not-reconstructed');
 const table=legacyHistoryTable(report);assert.equal(table.readOnly,true);assert.deepEqual(table.headers.slice(0,7),['last_name','first_name','as_year','flight','squadron','overall_attendance_pct','llab_attendance_pct']);assert.equal(table.rows[0][9],'U');assert.equal(table.rows[0].at(-3),'row-one');
});
test('old prefix credit and both UR denominator policies remain distinct without rewriting codes',()=>{
 const columns=fixture().metadata.columns,credit=['P*','E','ES*','MU*','MRS*'],total=['P*','E','ES*','T*','U','UR','MU*','MRS*'];
 const counted=calculateLegacySavedCredit(columns,['MUR','UR','MRS'],formula(credit,total),2/3,'overall');assert.equal(counted.policyVersion,'legacy-pre-v2-ur-counted');assert.equal(counted.matches,true);
 const neutral=calculateLegacySavedCredit(columns,['MUR','UR','MRS'],formula(credit,total.filter(c=>c!=='UR')),1,'overall');assert.equal(neutral.policyVersion,'legacy-pre-v2-ur-neutral');assert.equal(neutral.matches,true);
 assert.equal(calculateLegacySavedCredit(columns,['R','D','N/A'],formula(),1,'overall').noCountedAttendance,true);
});
test('shared formula preparation preserves mixed policies, case-insensitive prefixes and independent result evidence',()=>{
 const input=fixture(),credit=['P*','E','ES*','MU*','MRS*'],total=['P*','E','ES*','T*','U','UR','MU*','MRS*'];
 const cases=[
  {codes:['P','A','U'],credit:currentCredit,total:currentTotal,overall:1/3,llab:1/2},
  {codes:['mur','ur','mrs'],credit,total,overall:2/3,llab:1},
  {codes:['mur','ur','mrs'],credit,total:total.filter(c=>c!=='UR'),overall:1,llab:1},
  {codes:['p','t','a'],credit:currentCredit,total:currentTotal,overall:2/3,llab:1/2},
 ];
 input.rows=cases.map((value,index)=>{const entry=structuredClone(input.rows[0]);entry.row.occurrenceId=`mixed-policy-${index}`;entry.row.events.forEach((event,i)=>event.code=value.codes[i]);entry.row.overall=value.overall;entry.row.llab=value.llab;entry.row.creditFormulaEvidence={overall:formula(value.credit,value.total),llab:formula(value.credit,value.total,{llab:true}),arrayAnchorRowIndex:2};return entry;});
 const report=buildLegacyHistoryReport(input);assert.equal(report.summary.formulaMatches,8);
 assert.deepEqual(report.rows.map(r=>r.overall.policyVersion),['legacy-shamrock-credit-v1','legacy-pre-v2-ur-counted','legacy-pre-v2-ur-neutral','legacy-shamrock-credit-v1']);
 assert.deepEqual(report.rows.map(r=>r.cells.map(c=>c.code)),cases.map(c=>c.codes),'saved case and literal codes stay unchanged');
 report.rows[0].overall.coveredEventIds.pop();report.rows[0].overall.sourceRange.endColumnIndex=8;
 assert.equal(report.rows[3].overall.coveredEventIds.length,3);assert.equal(report.rows[3].overall.sourceRange.endColumnIndex,10);
 assert.equal(buildLegacyHistoryReport(input).rows[0].overall.coveredEventIds.length,3);
 input.metadata.columns[0].header='Other';input.rows.forEach(entry=>entry.row.events[0].header='Other');
 const changed=buildLegacyHistoryReport(input);assert.equal(changed.rows[0].llab.calculated,0);assert.equal(changed.rows[3].llab.calculated,0,'another report cannot reuse an earlier LLAB mask');
 input.rows[0].row.creditFormulaEvidence.overall+=' ';input.rows[0].row.creditFormulaEvidence.llab=null;
 const unavailable=buildLegacyHistoryReport(input);assert.equal(unavailable.rows[0].overall.calculated,null);assert.equal(unavailable.rows[0].llab.sourceFormula,null);assert.equal(unavailable.rows[3].overall.matches,true);
});
test('only exact reviewed formula templates recalculate; altered formulas and manual percentages remain explicit',()=>{
 const input=fixture();input.rows[0].row.creditFormulaEvidence.overall+=' + 1';input.rows[0].row.creditFormulaEvidence.llab=null;
 const report=buildLegacyHistoryReport(input);assert.equal(report.summary.formulaUnavailable,2);assert.equal(report.rows[0].overall.stored,.5);assert.equal(report.rows[0].overall.calculated,null);
 const mismatch=fixture();mismatch.rows[0].row.overall=.75;assert.equal(buildLegacyHistoryReport(mismatch).summary.formulaMismatches,1);
});
test('unknown historical cell content is retained and flagged; duplicate source keys and oversized reports fail',()=>{
 const input=fixture();input.rows[0].row.events[0].code='UNRECOGNIZED';const report=buildLegacyHistoryReport(input);assert.equal(report.rows[0].cells[0].code,'UNRECOGNIZED');assert.ok(report.diagnostics.some(d=>d.code==='unknown-code'));
 input.rows.push(structuredClone(input.rows[0]));assert.throws(()=>buildLegacyHistoryReport(input),/INVALID_LEGACY_HISTORY/);
 const large=fixture();large.rows=Array.from({length:501},()=>large.rows[0]);assert.throws(()=>buildLegacyHistoryReport(large),/LEGACY_HISTORY_CAPACITY/);
});
async function database(t){const secret='fictional-history-test-secret-never-deploy',key='fixture-key';const mf=new Miniflare({modules:true,scriptPath:resolve('.build/v3-artifacts/worker.mjs'),compatibilityDate:'2026-07-01',d1Databases:{DB:'history-fixture'},bindings:{ENVIRONMENT:'staging',GENERATION:'1',BRIDGE_KEY_ID:key,BRIDGE_SECRET:secret},log:new Log(LogLevel.NONE)});t.after(()=>mf.dispose());const db=await mf.getD1Database('DB');await initializeLocalDatabase(db);const f=fixture(),row=f.rows[0];
 const insert=(table,record)=>db.prepare(`INSERT INTO ${table}(${Object.keys(record).join(',')}) VALUES(${Object.keys(record).map(()=>'?').join(',')})`).bind(...Object.values(record));
 await db.batch([db.prepare("INSERT INTO system_control VALUES(1,'staging',1,0)"),db.prepare("INSERT INTO principals VALUES('reader',NULL,1),('outsider',NULL,1)"),db.prepare("INSERT INTO admin_grants VALUES('reader','frontend.read','wing','*'),('outsider','frontend.read','flight','alpha')"),insert('legacy_import_runs',{import_run_id:'run-one',snapshot_sha256:f.sourceSnapshotSha256,plan_sha256:'b'.repeat(64),reconciliation_sha256:'c'.repeat(64),review_reference:'fictional-review',environment:'staging',generation:1,state:'complete',expected_occurrences:1,expected_profiles:1,expected_events:1,expected_baselines:1,expected_batches:1,manifest_json:'{}',started_at:at,completed_at:at}),insert('legacy_source_occurrences',{import_run_id:'run-one',occurrence_id:row.row.occurrenceId,fingerprint:'d'.repeat(64),source_kind:'matrix',disposition:'evidence-only',locator_json:'{"rowIndex":2}',raw_json:JSON.stringify(row.sourceLabels.map(v=>({effectiveValue:{stringValue:v}}))),normalized_json:null,diagnostics_json:'{}'}),insert('legacy_matrix_snapshots',{matrix_snapshot_id:f.snapshotId,import_run_id:'run-one',source_resource_key:'fictional-archive',source_sheet_id:1,metadata_json:JSON.stringify(f.metadata),roster_json:JSON.stringify(f.sourceRoster)}),insert('legacy_matrix_snapshot_rows',{matrix_snapshot_id:f.snapshotId,source_occurrence_id:row.row.occurrenceId,person_id:null,payload_json:JSON.stringify(row.row)})]);
 const env={DB:db,ENVIRONMENT:'staging',GENERATION:'1'},request={environment:'staging',generation:1,principalId:'reader'};
 const send=async(path,input,authenticated=true)=>{const body=JSON.stringify(input),timestamp=String(Math.floor(Date.now()/1000));const signature=createHmac('sha256',secret).update(`POST\n${path}\n${timestamp}\n${createHash('sha256').update(body).digest('hex')}`).digest('hex');return mf.dispatchFetch(`https://fixture.invalid${path}`,{method:'POST',body,headers:{'content-type':'application/json','x-shamrock-key-id':key,'x-shamrock-timestamp':timestamp,'x-shamrock-signature':authenticated?signature:'0'.repeat(64)}});};return {db,env,request,send};}
test('offline production history needs an explicit environment, private destination and authorized reader', async t => {
  const dir = mkdtempSync(resolve('.build/history-test-'));
  t.after(() => rmSync(dir, {recursive:true}));
  const source = join(dir, 'fixture.sqlite'), out = join(dir, 'reports');
  const db = new DatabaseSync(source);
  try {
    db.exec((await productionBootstrap(2, 'a'.repeat(40))).sql);
    db.exec(`INSERT INTO principals VALUES('reader',NULL,1);
      INSERT INTO admin_grants VALUES('reader','frontend.read','flight','alpha');`);
    await assert.rejects(prepare(source, out, 'production'), /No authorized Wing reader/);
    db.exec("INSERT INTO admin_grants VALUES('reader','frontend.read','wing','*')");
    const f = fixture(), {row, sourceLabels} = f.rows[0];
    db.prepare(`INSERT INTO legacy_import_runs VALUES
      ('run',?,?,?,'fixture','production',2,'complete',1,1,1,1,1,'{}',?,?)`)
      .run(f.sourceSnapshotSha256, 'b'.repeat(64), 'c'.repeat(64), at, at);
    db.prepare(`INSERT INTO legacy_source_occurrences
      (import_run_id,occurrence_id,fingerprint,source_kind,disposition,locator_json,raw_json,diagnostics_json)
      VALUES ('run',?,?,'matrix','evidence-only','{"rowIndex":2}',?,'{}')`)
      .run(row.occurrenceId, 'd'.repeat(64), JSON.stringify(sourceLabels.map(stringValue => ({effectiveValue:{stringValue}}))));
    db.prepare("INSERT INTO legacy_matrix_snapshots VALUES (?,'run','main',1,?,'[]')")
      .run(f.snapshotId, JSON.stringify({...f.metadata, periodLabel:'Fall 2026', companionDirectoryFound:false}));
    db.prepare('INSERT INTO legacy_matrix_snapshot_rows VALUES (?,?,NULL,?)')
      .run(f.snapshotId, row.occurrenceId, JSON.stringify(row));
  } finally { db.close(); }
  const before = readFileSync(source);
  await assert.rejects(prepare(source, out), /environment does not match/);
  await assert.rejects(prepare(source, out, 'prod'), /Expected staging or production/);
  symlinkSync(dir, join(dir, 'link'), 'dir');
  await assert.rejects(prepare(source, join(dir,'link','reports'), 'production'), /symlinks/);
  assert.equal(existsSync(out), false);
  await prepare(source, out, 'production');
  const [file] = JSON.parse(readFileSync(join(out, 'files.private.json')));
  const report = JSON.parse(file.value);
  assert.equal(report.semester, '2026 Fall');
  assert.equal(report.rows.length, 1);
  assert.equal(report.rows[0].overall, 0.5);
  assert.doesNotMatch(file.value, /creditFormulaEvidence|sourceRoster|sourceLabels/);
  const [catalog] = JSON.parse(readFileSync(join(out, 'catalog.private.json')));
  assert.equal(file.key, 'history/v1/files/' + JSON.parse(catalog.value).semesters[0].version);
  await assert.rejects(prepare(source, out, 'production'), {code:'EEXIST'});
  assert.deepEqual(readFileSync(source), before);
});

test('authorized D1 snapshot and signed endpoint project retained reports without exposing raw source records',async t=>{
 const {env,request,send}=await database(t),list=await listLegacyHistory(env,request);assert.equal(list.snapshots.length,1);
 const report=await readLegacyHistory(env,{...request,snapshotId:'archive-one'});assert.equal(report.summary.formulaMatches,2);assert.equal(report.rows[0].lastName,'Example');assert.equal(report.rows[0].personId,null);assert.equal(report.sourceRoster[0].flightPathStatus,'Commissioned');assert.equal(report.raw_json,undefined);
 assert.equal((await send('/v1/admin/history/list',request,false)).status,401);const response=await send('/v1/admin/history/read',{...request,snapshotId:'archive-one'});assert.equal(response.status,200);assert.equal((await response.json()).rows.length,1);
});
test('archived data requires current wing permission and matching generation; loading imports stay hidden',async t=>{
 const {db,env,request}=await database(t);await assert.rejects(listLegacyHistory(env,{...request,principalId:'outsider'}),e=>e.code==='NOT_AUTHORIZED');await assert.rejects(readLegacyHistory(env,{...request,generation:2,snapshotId:'archive-one'}),e=>e.code==='WRONG_GENERATION');
 await db.prepare("UPDATE legacy_import_runs SET state='loading'").run();assert.equal((await listLegacyHistory(env,request)).snapshots.length,0);await assert.rejects(readLegacyHistory(env,{...request,snapshotId:'archive-one'}),e=>e.code==='NOT_FOUND');
 await db.prepare("UPDATE legacy_import_runs SET state='complete'").run();await db.prepare("UPDATE principals SET active=0 WHERE principal_id='reader'").run();await assert.rejects(readLegacyHistory(env,{...request,snapshotId:'archive-one'}),e=>e.code==='NOT_AUTHORIZED');
});
test('D1 reader refuses mismatched stored identity and bounded overlarge evidence rather than returning partial rows',async t=>{
 const {db,env,request}=await database(t);await db.prepare("UPDATE legacy_matrix_snapshot_rows SET person_id='tampered'").run();await assert.rejects(readLegacyHistory(env,{...request,snapshotId:'archive-one'}),e=>e.code==='INVALID_LEGACY_HISTORY');
 await db.prepare("UPDATE legacy_matrix_snapshot_rows SET person_id=NULL").run();await db.prepare('UPDATE legacy_matrix_snapshots SET roster_json=?').bind(JSON.stringify(['x'.repeat(1000000)])).run();await assert.rejects(readLegacyHistory(env,{...request,snapshotId:'archive-one'}),e=>e.code==='LEGACY_HISTORY_CAPACITY');
});

const {legacyHistoryPage}=await import('../../.build/v3/apps/worker/src/legacy-history-transport.js');
const {assembleLegacyHistoryPages}=await import('../../.build/v3/packages/domain/src/legacy-history-transport.js');
async function pagedHistory(env,request){const base={...request,snapshotId:'archive-one'},manifest=await legacyHistoryPage(env,{...base,section:'manifest',offset:0,sourceSnapshotSha256:null}),pages=[];for(const section of ['roster','rows']){let offset=0;do{const page=await legacyHistoryPage(env,{...base,section,offset,sourceSnapshotSha256:manifest.sourceSnapshotSha256});assert.ok(Buffer.byteLength(JSON.stringify(page))<=128000);pages.push(page);offset=page.nextOffset;}while(offset!==null);}const verify=await legacyHistoryPage(env,{...base,section:'verify',offset:0,sourceSnapshotSha256:manifest.sourceSnapshotSha256});return {manifest,pages,verify,report:assembleLegacyHistoryPages(manifest,pages,verify)};}
test('history pages calculate bounded rows and reconstruct identical report, formulas, source order and diagnostics',async t=>{
 const {db,env,request,send}=await database(t),f=fixture();const writes=[];for(let i=0;i<17;i++){const row=structuredClone(f.rows[0]);row.row.occurrenceId=`row-${String(20-i).padStart(3,'0')}`;writes.push(db.prepare(`INSERT INTO legacy_source_occurrences VALUES('run-one',?,'fingerprint','matrix','evidence-only',?,?,NULL,'{}')`).bind(row.row.occurrenceId,JSON.stringify({rowIndex:i+3}),JSON.stringify(row.sourceLabels.map(v=>({effectiveValue:{stringValue:v}})))));writes.push(db.prepare("INSERT INTO legacy_matrix_snapshot_rows VALUES('archive-one',?,NULL,?)").bind(row.row.occurrenceId,JSON.stringify(row.row)));}await db.batch(writes);
 const full=await readLegacyHistory(env,{...request,snapshotId:'archive-one'}),paged=await pagedHistory(env,request);assert.deepEqual(paged.report,full);assert.equal(paged.pages.filter(p=>p.section==='rows').length,5);assert.equal(paged.report.summary.formulaMatches,36);assert.throws(()=>assembleLegacyHistoryPages(paged.manifest,paged.pages.slice(1),paged.verify),/INVALID_HISTORY_PAGE_SEQUENCE/);
 const res=await send('/v1/admin/history/page',{...request,snapshotId:'archive-one',section:'manifest',offset:0,sourceSnapshotSha256:null});assert.equal(res.status,200);
});
test('history page binding, authorization and source consistency fail closed before complete assembly',async t=>{
 const {db,env,request}=await database(t),base={...request,snapshotId:'archive-one',section:'rows',offset:0,sourceSnapshotSha256:'b'.repeat(64)};await assert.rejects(legacyHistoryPage(env,base),e=>e.code==='SNAPSHOT_CHANGED');base.sourceSnapshotSha256='a'.repeat(64);
 await db.prepare("UPDATE legacy_matrix_snapshot_rows SET person_id='tampered'").run();await assert.rejects(legacyHistoryPage(env,base),e=>e.code==='INVALID_LEGACY_HISTORY');await db.prepare("UPDATE principals SET active=0 WHERE principal_id='reader'").run();await assert.rejects(legacyHistoryPage(env,{...base,section:'verify'}),e=>e.code==='NOT_AUTHORIZED');
});
test('one page retains separate row diagnostics, complex formula evidence and source indexes; empty pages remain exact',async t=>{
 const {db,env,request}=await database(t),f=fixture(),writes=[];
 for(let i=0;i<4;i++){
  const value=structuredClone(f.rows[0]);value.row.occurrenceId=`mixed-${i}`;
  if(i===0)value.row.events[0].code='RETAINED-UNKNOWN';
  if(i===1)value.row.overall=.123;
  if(i===2){value.row.creditFormulaEvidence.overall=formula(['P*','E','ES*','MU*','MRS*'],['P*','E','ES*','T*','U','UR','MU*','MRS*']);value.row.events[1].code='UR';}
  if(i===3){value.row.creditFormulaEvidence.overall='=LET(saved,"'+ 'x'.repeat(8500)+'",saved)';value.row.creditFormulaEvidence.llab=null;}
  writes.push(db.prepare("INSERT INTO legacy_source_occurrences VALUES('run-one',?,'fingerprint','matrix','evidence-only',?,?,NULL,'{}')").bind(value.row.occurrenceId,JSON.stringify({rowIndex:6-i}),JSON.stringify(value.sourceLabels.map(v=>({effectiveValue:{stringValue:v}})))));
  writes.push(db.prepare("INSERT INTO legacy_matrix_snapshot_rows VALUES('archive-one',?,NULL,?)").bind(value.row.occurrenceId,JSON.stringify(value.row)));
 }
 await db.batch(writes);
 const base={...request,snapshotId:'archive-one',section:'rows',offset:0,sourceSnapshotSha256:'a'.repeat(64)},page=await legacyHistoryPage(env,base);
 const full=await readLegacyHistory(env,{...request,snapshotId:'archive-one'});
 assert.equal(page.rows.length,4);assert.deepEqual(page.rows.map(r=>r.sourceRowIndex),[6,5,4,3]);assert.equal(page.nextOffset,4);
 for(const entry of page.rows){assert.deepEqual(entry.row,full.rows.find(row=>row.rowId===entry.row.rowId));assert.deepEqual(entry.diagnostics,full.diagnostics.filter(d=>d.rowId===entry.row.rowId));assert.ok(entry.diagnostics.every(d=>d.rowId===entry.row.rowId));}
 assert.ok(page.rows[0].diagnostics.some(d=>d.code==='unknown-code'));assert.ok(page.rows[1].diagnostics.some(d=>d.code==='saved-percentage-mismatch'));assert.equal(page.rows[2].row.overall.policyVersion,'legacy-pre-v2-ur-counted');assert.equal(page.rows[3].row.overall.sourceFormula,'=LET(saved,"'+'x'.repeat(8500)+'",saved)');assert.equal(page.rows[3].row.llab.sourceFormula,null);
 assert.deepEqual((await pagedHistory(env,request)).report,full);
 await db.prepare("DELETE FROM legacy_matrix_snapshot_rows WHERE matrix_snapshot_id='archive-one'").run();
 const empty=await legacyHistoryPage(env,base);assert.deepEqual(empty.rows,[]);assert.equal(empty.nextOffset,null);
 const allEmpty=await pagedHistory(env,request);assert.equal(allEmpty.report.rows.length,0);assert.deepEqual(allEmpty.report,await readLegacyHistory(env,{...request,snapshotId:'archive-one'}));
});
test('wide archives use two-row pages at the database boundary and resume existing offsets without losing evidence',async t=>{
 const {db,env,request}=await database(t),f=fixture(),base={...request,snapshotId:'archive-one',section:'rows',offset:0,sourceSnapshotSha256:'a'.repeat(64)};
 for(let i=0;i<5;i++){
  const value=structuredClone(f.rows[0]);value.row.occurrenceId=`wide-${i}`;
  await db.batch([db.prepare("INSERT INTO legacy_source_occurrences VALUES('run-one',?,'fingerprint','matrix','evidence-only',?,?,NULL,'{}')").bind(value.row.occurrenceId,JSON.stringify({rowIndex:7-i}),JSON.stringify(value.sourceLabels.map(v=>({effectiveValue:{stringValue:v}})))),db.prepare("INSERT INTO legacy_matrix_snapshot_rows VALUES('archive-one',?,NULL,?)").bind(value.row.occurrenceId,JSON.stringify(value.row))]);
 }
 const original=(await db.prepare('SELECT source_occurrence_id,payload_json FROM legacy_matrix_snapshot_rows ORDER BY source_occurrence_id').all()).results;
 for(const count of [32,33,47,64,65]){
  const columns=Array.from({length:count},(_,i)=>f.metadata.columns[i]??{columnIndex:i+7,header:`Retained event ${i}`,snapshotEventId:`snapshot-event-${i}`,eventId:null});
  await db.batch([db.prepare('UPDATE legacy_matrix_snapshots SET metadata_json=?').bind(JSON.stringify({...f.metadata,columns})),...original.map(v=>{const row=JSON.parse(v.payload_json);row.events=columns.map((c,i)=>({...c,code:row.events[i]?.code??'P'}));return db.prepare('UPDATE legacy_matrix_snapshot_rows SET payload_json=? WHERE source_occurrence_id=?').bind(JSON.stringify(row),v.source_occurrence_id);})]);
  let fetchedRows=0;const tracked={prepare:sql=>db.prepare(sql),async batch(statements){const results=await db.batch(statements);fetchedRows=results[2]?.results.length??0;return results;}};
  const page=await legacyHistoryPage({...env,DB:tracked},base),limit=count>32?2:4;
  assert.equal(page.rows.length,limit);assert.equal(fetchedRows,limit,'D1 must not return discarded wide payloads');assert.equal(page.nextOffset,limit);
  const resumed=await legacyHistoryPage(env,{...base,offset:4});assert.equal(resumed.rows.length,2);assert.equal(resumed.nextOffset,null);
  const full=await readLegacyHistory(env,{...request,snapshotId:'archive-one'}),paged=await pagedHistory(env,request);assert.deepEqual(paged.report,full);assert.equal(paged.pages.filter(p=>p.section==='rows').length,count>32?3:2);
 }
});
