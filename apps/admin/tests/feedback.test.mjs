import {privateDrive} from "./ogv-drive-fixture.mjs";
import {test} from "node:test";
import assert from "node:assert/strict";
import {feedback,scanDemo} from "../hosted/feedback.mjs";
import {fixture,assignment,row,opportunity,seedOgvSwitch} from "./feedback-fixture.mjs";
import {runFolderJob,withFolderLock} from "../hosted/ogv-folder.mjs";
import {semesterWork} from "../hosted/semester-work.mjs";
import {matchCadet,rosterCandidates} from "../src/feedback-photo.js";
import {suggestedPlan} from "../training-objectives.mjs";

const photo=Buffer.from("ffd8ffe000104a46494600010100000100010000ffd9","hex");
const publish=rows=>({kind:"publish",id:crypto.randomUUID(),reviewed:true,...assignment,rows});
test("reviewed OGV officers can open records and sheets before Flight placement. LLAB Operations has only matrix access",async t=>{
  const {env,execute,call,users,dispose}=await fixture();t.after(dispose);
  await execute("INSERT INTO admin_commands VALUES('binding','fixture','ogv','transition.accept','spring','test','[]','test','fixture','binding',1,'now','{}')");
  await execute(`INSERT INTO term_transitions(transition_id,source_term_id,target_term_id,kind,version,state,plan_json,
    plan_hash,snapshot_json,snapshot_hash,base_operations_revision,base_administration_revision,prepared_command_id,created_at,updated_at)
    VALUES('review','fall','spring','semester',1,'complete','{}','plan','{}','snapshot',1,1,'binding','now','now')`);
  for(const id of ["ogv","planner","cadet"]){
    await execute("DELETE FROM memberships WHERE person_id='"+id+"'");
    await execute("UPDATE directory_profiles SET flight_id=NULL WHERE person_id='"+id+"'");
    users[id].profile.flightId=null;
    users[id].awaitingFlight=true;
    await assert.rejects(call(id),{status:403});
    await execute("INSERT INTO term_roster_snapshots SELECT 'spring',person_id,last_name,first_name,as_year,NULL,flight_path_status,NULL,'binding' FROM directory_profiles WHERE person_id='"+id+"'");
    const board=await call(id);
    assert.equal(board.lead,id==="ogv");
    assert.equal(board.canDemo,id==="ogv");
    assert.equal(board.demoScan,id==="ogv");
    if (id==="ogv") {
      const result=await scanDemo(env,id,users[id],{kind:"demo-scan",termId:"spring",personIdForSession:id,codes:["3.5"]},photo,
        async()=>Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",text:'{"rows":[]}'}]}]}));
      assert.deepEqual(result.rows,[]);
    }
    assert.equal(board.planner,id==="planner");
    assert.equal(board.writable,false);
    assert.equal(!!board.destination,id==="ogv");
    assert.equal(board.labs.length,id==="cadet"?0:1);
    assert(!board.labs.some(l=>l.canSubmit || l.draft));
    assert.equal(board.flight,null);
    assert.equal(board.matrixWritable,id!=="cadet");
    await assert.rejects(call(id,{kind:"publish"}),{status:409});
  }
  env.OGV_TERM_ID="fall";
  await execute("UPDATE directory_profiles SET role='Deputy of Operations Group Evaluations' WHERE person_id='ogv'");
  await execute("UPDATE directory_profiles SET role='LLAB Operations Advising Team' WHERE person_id='planner'");
  assert.equal((await call("ogv")).evaluations,false);
  assert.equal((await call("ogv")).canDemo,false);
  await execute("INSERT INTO transition_people_history SELECT 'review',person_id,0,1,'{}',json_object('role',role) FROM directory_profiles");
  const ogv=await call("ogv");
  assert.equal(ogv.lead,true);
  assert.equal(ogv.canDemo,true);
  assert.ok(ogv.matrixWritable && ogv.evaluations && !ogv.planner);
  assert.ok(ogv.people.some(p=>p.personId==="planner" && !p.flight && p.eligible));
  assert.equal(ogv.destination.folder,"fictional-folder");
  const planner=await call("planner");
  assert.equal(planner.lead,false);
  assert.equal(planner.destination,undefined);
  assert.ok(planner.matrixWritable && planner.planner && !planner.evaluations);
  assert.deepEqual(planner.labs[0].opportunities,ogv.labs[0].opportunities);
  assert.equal(planner.labs[0].groups,undefined);
  const staff={...assignment,kind:"staffing",version:0};
  await assert.rejects(call("ogv",{...staff,roles:{planner:"Assistant"}}),{status:403});
  await assert.rejects(call("planner",{...staff,evaluators:["ogv"]}),{status:403});
  await assert.rejects(call("planner",{...staff,kind:"plan",opportunities:opportunity}),{status:403});
  await call("ogv",{...staff,evaluators:["ogv"]});
  await call("planner",{...staff,version:1,roles:{planner:"POCIC"}});
  await call("ogv",{...staff,version:2,kind:"plan",opportunities:opportunity});
  assert.equal((await call("planner")).labs[0].roles.planner,"POCIC");
  assert.equal((await call("ogv")).labs[0].canSubmit,false);
  await assert.rejects(call("ogv",{kind:"correct"}),{status:409});
  await execute("UPDATE system_control SET accepting_commands=0");
  assert.equal((await call("ogv")).matrixWritable,false);
  await assert.rejects(call("ogv",{...staff,version:3,evaluators:[]}),{status:409});
  await execute("UPDATE system_control SET accepting_commands=1");
  await execute("UPDATE directory_profiles SET role='Other' WHERE person_id='ogv'");
  assert.equal((await call("ogv")).labs.length,0);
  await execute(`UPDATE term_transitions SET plan_json='{"excludedPersonIds":["planner"]}'`);
  await assert.rejects(call("planner"),{status:403});
});
test("mixed Flight sheets produce scoped feedback. OGV corrections, withdrawals, revocation and rollover are immediate",async t=>{
  const {assign,call,execute,env,users,dispose}=await fixture();t.after(dispose);
  const [lab]=(await call("ogv")).labs;
  assert.equal(lab.opportunities["3.5"].BC,"planned");
  assert.equal((await call("eval")).labs.length,0);
  await assert.rejects(call("eval",publish([row])),{status:403});
  await assert.rejects(assign(["cadet"]),{status:409});
  await assign();
  await assert.rejects(assign(),{status:409});
  for (const comment of ["eval'd Example","Not present","[illegible]","review [?]"])
    await assert.rejects(call("eval",publish([{...row,comment}])),{status:400});
  const submission=publish([row,{...row,personId:"other",comment:"Private observation."}]);
  await assert.rejects(call("eval",{...submission,reviewed:false}),{status:400});
  await assert.rejects(call("eval",publish([{...row,objectives:["8.1"]}])),{status:400});
  await assert.rejects(call("eval",publish([row,{...row,personId:"unknown"}])),{status:409});
  assert.equal((await call("cadet")).entries.length,0);
  for(let i=0;i<2;i++)assert.deepEqual(await call("eval",submission),{published:2});
  const mine=await call("cadet"),flight=await call("commander");
  assert.equal(mine.entries.length,1);
  assert.equal(flight.entries.length,1);
  assert.equal(flight.entries[0].comment,row.comment);
  for (const view of [mine,flight]) {
    assert.equal(view.entries[0].evaluator,"Sam Sample");
    assert.doesNotMatch(JSON.stringify(view),/Private observation|driveId|actorId|evaluators|@/);
    assert.ok(!view.people.some(p=>p.personId==="eval"));
  }
  assert.equal((await call("deputy")).entries.length,0);
  assert.equal((await call("eval")).entries.length,0);
  const ogv=await call("ogv");
  assert.equal(ogv.entries.length,2);
  assert.equal(ogv.labs[0].opportunities["3.5"].ICL,"planned");
  const edit={kind:"correct",...ogv.entries.find(e=>e.personId==="cadet"),comment:"Updated.",personId:"other"};
  await assert.rejects(call("commander",edit),{status:403});
  await call("ogv",edit);
  await assert.rejects(call("ogv",edit),{status:409});
  assert.equal((await call("cadet")).entries.length,0);
  assert.equal((await call("commander")).entries.length,0);
  assert.equal((await call("other")).entries.length,2);
  assert.equal((await call("other")).entries.find(e=>e.comment==="Updated.").evaluator,"Sam Sample");
  await call("ogv",{...edit,kind:"withdraw",version:2});
  assert.equal((await call("other")).entries.length,1);
  assert.equal((await env.DB.prepare("SELECT count(*) AS n FROM feedback_corrections").first()).n,2);
  // Historical entries follow the cadet to the current Flight, even when
  // the membership and the directory are updated in separate steps.
  await execute("UPDATE memberships SET unit_id='alpha' WHERE person_id='other'");
  assert.equal((await call("commander")).entries.length,0);
  await execute("UPDATE directory_profiles SET flight_id='alpha',version=2 WHERE person_id='other'");
  assert.equal((await call("commander")).entries.length,1);
  await assert.rejects(call("other"),{status:403});
  await execute("UPDATE memberships SET active=0 WHERE person_id='other'");
  assert.equal((await call("commander")).entries.length,0);
  await assign([],1);
  await assert.rejects(call("eval",publish([row])),{status:403});
  users.other.linked=false;
  await assert.rejects(call("other"),{status:403});
  await execute("UPDATE terms SET is_current=0");
  await execute("UPDATE terms SET is_current=1 WHERE term_id='fall'");
  assert.equal((await call("ogv")).lead,false);
  assert.equal((await call("ogv")).entries.length,0);
});
test("comments from the same LLAB retain each submitter's name after staffing changes",async t=>{
  const {assign,call,dispose}=await fixture();t.after(dispose);
  await assign(["eval","commander"]);
  await call("eval",publish([{...row,evaluator:"Wrong name"}]));
  await call("commander",publish([{...row,comment:"You gave a clear handoff."}]));
  await assign([],1);
  for (const viewer of ["cadet","commander","ogv"]) {
    const {entries}=await call(viewer);
    assert.deepEqual(Object.fromEntries(entries.map(e=>[e.comment,e.evaluator])),{
      [row.comment]:"Sam Sample","You gave a clear handoff.":"Taylor Morgan",
    });
  }
});
test("OGV demo scans use the production parser and budget without a live plan, Drive or feedback writes",async t=>{
  const {env,call,users,send,provider,dispose}=await fixture();t.after(dispose);
  const demo={kind:"demo-scan",termId:"spring",personIdForSession:"ogv",codes:["3.1","3.5"]};
  const scan=(id,fields={},image=photo)=>scanDemo(env,id,users[id],{...demo,personIdForSession:id,...fields},image,async(url,opts)=>{
    assert.equal(url,"https://api.openai.com/v1/responses");
    return send(url,opts);
  });
  const counts=async()=>Promise.all(["feedback_photos","feedback_entries","feedback_submissions","feedback_plans"]
    .map(table=>env.DB.prepare("SELECT COUNT(*) AS n FROM "+table).first("n")));
  const before=await counts();
  for (const id of ["planner","eval","cadet","commander"]) await assert.rejects(scan(id),{status:403});
  await assert.rejects(scanDemo(env,"ogv",{administrator:true},demo,photo,send),{status:403});
  for (const kind of ["scan","publish","archive","withdraw","folder","plan"]) await assert.rejects(scan("ogv",{kind}),{status:403});
  for (const fields of [{codes:[]},{codes:["3.1","3.1"]},{codes:["custom prompt"]},{rows:[row]},{eventId:"llab"}])
    await assert.rejects(scan("ogv",fields),{status:400});
  await assert.rejects(scan("ogv",{personIdForSession:"other"}),{status:409});
  await assert.rejects(scan("ogv",{termId:"fall"}),{status:409});
  await assert.rejects(scan("ogv",{},Buffer.from("bad")),{status:400});
  await assert.rejects(scan("ogv",{},Buffer.concat([photo,Buffer.alloc(3000000)])),{status:400});
  assert.equal(provider.scans,0);
  const reserved=[];
  env.PANEL_DB.reserveAssistant=async kind=>{reserved.push(kind);return {at:1,prior:0};};
  const {rows}=await scan("ogv");
  assert.deepEqual(reserved,["demo"]);
  assert.equal(rows[0].comment,"Clear brief");
  env.PANEL_DB.reserveAssistant=async()=>({reason:"monthly",retryAt:Date.UTC(2027,1,8,14,18,45)});
  await assert.rejects(scan("ogv"),/32-day AI budget.*Feb 8.*9:19/);
  assert.deepEqual(rows[0].objectives,["3.5"]);
  assert.equal(rows[1].uncertain,true);
  env.PANEL_DB.reserveAssistant=async()=>false;
  await assert.rejects(scan("ogv"),{status:429});
  env.FEEDBACK_AI="0";
  assert.equal((await call("ogv")).demoScan,false);
  await assert.rejects(scan("ogv"),{status:400});
  env.OGV_PERSON_IDS="";
  await assert.rejects(scan("ogv"),{status:403});
  assert.equal(provider.scans,1);
  assert.equal(provider.uploads,0);
  assert.deepEqual(await counts(),before);
});

test("transcription is a draft only. Restricted Drive archive precedes a reviewed submission and retries deduplicate",async t=>{
  const {assign,call,execute,env,provider,dispose}=await fixture();t.after(dispose);
  await assign(["eval","commander"]);
  const scan={kind:"scan",...assignment},archive={...scan,kind:"archive"};
  await assert.rejects(call("cadet",scan,photo),{status:403});
  await assert.rejects(call("eval",scan,Buffer.from("bad")),{status:400});
  const {rows}=await call("eval",scan,photo);
  assert.equal(rows[0].flight,"Alpha");
  assert.deepEqual(rows[0].objectives,["3.5"]);
  const {people}=await call("eval");
  assert.equal(matchCadet(people,"Lake"),"");
  assert.equal(matchCadet(people,"Reed"),"cadet");
  assert.equal(provider.scans,1);
  assert.equal((await call("ogv")).entries.length,0);
  env.PANEL_DB.reserveAssistant=async()=>false;
  await assert.rejects(call("eval",scan,photo),{status:429});
  provider.restricted=false;
  await assert.rejects(call("eval",archive,photo),{status:503});
  assert.equal(provider.uploads,0);
  provider.restricted=true;provider.public=true;
  await assert.rejects(call("eval",archive,photo),{status:503});
  provider.public=false;
  const {photoId}=await call("eval",archive,photo);
  assert.deepEqual(await call("eval",archive,photo),{photoId});
  assert.equal(provider.uploads,1);
  const submission=publish([{...row,photoId}]);
  await assert.rejects(call("commander",submission),{status:409});
  await call("eval",submission);
  await assert.rejects(call("eval",publish([{...row,photoId}])),{status:409});
  assert.ok((await call("ogv")).entries[0].driveId);
  for (const viewer of ["cadet","commander"]) {
    const [entry]=(await call(viewer)).entries;
    assert.equal(entry.evaluator,"Sam Sample");
    assert.equal(entry.driveId,undefined);
    assert.equal(entry.version,undefined);
  }
  await execute("UPDATE system_control SET accepting_commands=0");
  await assert.rejects(call("eval",publish([row])),{status:409});
  await execute("UPDATE principals SET active=0 WHERE principal_id='commander'");
  await assert.rejects(call("commander"),{status:403});
});
test("incomplete weeks and other semesters have no invented objectives",()=>{
  assert.deepEqual(suggestedPlan({label:"Spring 2027"},{week:31}),{});
  assert.deepEqual(suggestedPlan({label:"Fall 2027"},{week:22}),{});
});

test("LLAB planners and OGV deconflict POC against the same revision without sharing feedback permissions",async t=>{
  const {assign,call,dispose,env}=await fixture();t.after(dispose);
  const staff={...assignment,kind:"staffing",version:0};
  const roster={...staff,roles:{commander:"POCIC",deputy:"Walkthrough"}};
  const grant={...staff,evaluators:["eval"]};
  await assert.rejects(call("ogv",roster),{status:403});
  await assert.rejects(call("planner",grant),{status:403});
  await assert.rejects(call("planner",{...staff,kind:"plan",opportunities:opportunity}),{status:403});
  for (const roles of [{eval:"POCIC",ogv:"POCIC"},{eval:"evaluator"},{eval:" "},{eval:"x".repeat(49)}])
    await assert.rejects(call("planner",{...staff,roles}),{status:400});
  await assert.rejects(call("planner",{...staff,roles:{cadet:"Assistant"}}),{status:409});
  await call("planner",roster);
  await assert.rejects(call("ogv",grant),{status:409});
  await assert.rejects(assign(["commander"],1),{status:400});
  await assign(["eval"],1);
  await assert.rejects(call("planner",{...staff,version:2,roles:{eval:"Assistant"}}),{status:400});
  assert.equal((await call("ogv")).labs[0].confirmed,0);
  const plan={...assignment,kind:"plan",version:2,opportunities:opportunity};
  await call("ogv",plan);
  const latest=(await call("ogv")).labs[0];
  assert.equal(latest.confirmed,1);
  assert.deepEqual(latest.roles,roster.roles);
  assert.deepEqual(latest.evaluators,grant.evaluators);
  assert.deepEqual(latest.opportunities,opportunity);
  const draft={...publish([row]),version:3};
  await assert.rejects(call("planner",draft),{status:403});
  await call("eval",draft);
  const planner=await call("planner");
  assert.equal(planner.entries.length,0);
  assert.ok(planner.people.every(p=>p.eligible));
  assert.ok(planner.labs[0].opportunities);
  assert.equal(planner.labs[0].groups,undefined);
  assert.equal(planner.scan,false);
  assert.equal((await call("eval")).labs[0].roles,undefined);
  await call("planner",{...roster,version:3,roles:{planner:"POCIC",deputy:"Station lead"}});
  assert.deepEqual((await call("ogv")).labs[0].opportunities,opportunity);
  await call("eval",{...publish([row]),version:2});
  await assert.rejects(call("eval",{...publish([{...row,objectives:["4.4"]}]),version:2}),{status:400});
  env.OGV_TERM_ID="fall";
  assert.equal((await call("planner")).labs.length,0);
  assert.equal((await call("ogv")).lead,false);
});

test("local roster lookup accepts written initials but leaves ambiguous or conflicting rows for review",()=>{
  const a={personId:"a",firstName:"Jamie",lastName:"Reed",flight:"Alpha"};
  const b={personId:"b",firstName:"Riley",lastName:"Reed",flight:"Bravo"};
  const c={personId:"c",firstName:"Jordan",lastName:"Reed",flight:"Bravo"};
  for (const name of ["C/ J. Reed","reed, J.","(J) Reed","Reed, Jamie","Jamie Reed"])
    assert.equal(matchCadet([a,b],name,"Alpha Flight"),"a");
  assert.equal(matchCadet([a,b],"Reed","Alpha"),"");
  assert.equal(matchCadet([a,c],"J. Reed","Alpha"),"");
  assert.equal(matchCadet([a],"Reed","Bravo"),"");
  assert.equal(matchCadet([a],"Reed","[?]"),"");
  assert.equal(matchCadet([a],"Reed [?]"),"");
  assert.equal(matchCadet([a],"Reedley"),"");
  assert.equal(matchCadet([a],"Reed","Flight Alpha"),"a");
  assert.equal(matchCadet([a],"R. Reed"),"");
  assert.deepEqual(rosterCandidates([a,b,c],"Reed, J."),[a,c]);
  assert.equal(matchCadet([{...a,lastName:"O'Neil"}],"J O’Neil"),"a");
});

test("only OGV sees the full group plan and grants evaluators. Plan updates preserve groups and Staffing can revoke a grant",async t=>{
  const {assign,call,env,dispose}=await fixture();t.after(dispose);
  const current=async()=>(await call("ogv")).labs[0];
  const group={label:"Station one",evaluators:["eval","deputy"],cadets:["cadet","other"]};
  const draft={label:"Station two",evaluators:[],cadets:[]};
  const groups=[group,draft];
  const save={...assignment,kind:"groups",groups};
  assert.deepEqual((await current()).groups,[]);
  await assign(["commander"]);
  await assert.rejects(call("planner",save),{status:403});
  await call("ogv",save);
  const granted=await current();
  assert.equal(granted.version,2);
  assert.equal(granted.confirmed,0);
  assert.deepEqual(granted.evaluators,["commander","eval","deputy"]);
  assert.deepEqual(granted.groups,groups);
  assert.equal((await call("eval")).labs[0].canSubmit,true);
  for (const actor of ["planner","eval","cadet","commander"]) {
    const view=await call(actor);
    assert.doesNotMatch(JSON.stringify(view),/Station two|"groups"/);
    if (actor==="eval") {
      assert.deepEqual(view.labs[0].myGroup,{label:group.label,cadets:group.cadets});
      assert.equal(view.labs[0].evaluators,undefined);
    } else assert.doesNotMatch(JSON.stringify(view),/Station one|myGroup/);
    await assert.rejects(call(actor,{...save,version:2}),{status:403});
  }
  await assert.rejects(call("ogv",save),{status:409});
  const roles={planner:"POCIC"};
  await call("planner",{...assignment,kind:"staffing",version:2,roles});
  await call("ogv",{...assignment,kind:"plan",opportunities:opportunity,version:3});
  assert.deepEqual((await current()).groups,groups);
  await assign(["commander","deputy"],4);
  assert.deepEqual((await current()).groups,[{...group,evaluators:["deputy"]},draft]);
  assert.equal((await call("eval")).labs.length,0);
  await call("ogv",{...save,version:5,groups:[]});
  const cleared=await current();
  assert.deepEqual(cleared.groups,[]);
  assert.deepEqual(cleared.evaluators,["commander","deputy"]);
  assert.deepEqual(cleared.roles,roles);
  assert.deepEqual(cleared.opportunities,opportunity);
  assert.equal(cleared.confirmed,1);
  const history=await env.DB.prepare("SELECT evaluation_groups FROM feedback_plans WHERE version=2").first();
  assert.deepEqual(JSON.parse(history.evaluation_groups),groups);
});

test("group edits reject duplicate assignments, cross-office conflicts and malformed or stale members",async t=>{
  const {assign,call,dispose}=await fixture();t.after(dispose);
  const group={label:"One",evaluators:["eval"],cadets:["cadet"]};
  const other={label:"Two",evaluators:[],cadets:[]};
  const save={...assignment,kind:"groups",groups:[group]};
  await call("planner",{...assignment,kind:"staffing",version:0,roles:{deputy:"Walkthrough"}});
  for (const extra of [{roles:{}},{evaluators:[]},{opportunities:{}},{confirmed:1}])
    await assert.rejects(call("ogv",{...save,...extra}),{status:403});
  await assert.rejects(call("ogv",{...save,kind:"staffing",evaluators:[]}),{status:403});
  await assert.rejects(call("ogv",{...save,kind:"plan",opportunities:opportunity}),{status:403});
  for (const groups of [
    null,{},[null],[{...group,extra:true}],[{...group,cadets:"cadet"}],[{...group,evaluators:[null]}],
    ...[""," One","x".repeat(49),"A\nB"].map(label=>[{...group,label}]),
    [group,{...other,label:"oNe"}],[group,{...other,cadets:["cadet"]}],[group,{...other,evaluators:["eval"]}],
    [group,{...other,cadets:["eval"]}],[{...group,cadets:["cadet","cadet"]}],[{...group,evaluators:["deputy"]}],
  ]) await assert.rejects(call("ogv",{...save,groups}),{status:400});
  for (const bad of [{cadets:["unknown"]},{evaluators:["other"]}])
    await assert.rejects(call("ogv",{...save,groups:[{...group,...bad}]}),{status:409});
  await assign(["commander"],1);
  await assert.rejects(call("ogv",{...save,version:2,groups:[{...group,cadets:["commander"]}]}),{status:400});
  await call("ogv",{...save,version:2,groups:[{...group,cadets:["ogv"]}]});
  await assert.rejects(assign(["commander","eval","ogv"],3),{status:400});
  await assert.rejects(call("planner",{...assignment,kind:"staffing",version:3,roles:{eval:"POCIC"}}),{status:400});
});

test("group grants recheck active cadets and POC eligibility in the committing batch",async t=>{
  const {env,execute,call,dispose}=await fixture();t.after(dispose);
  const save={...assignment,kind:"groups",version:0,groups:[{label:"One",evaluators:["eval"],cadets:["cadet"]}]};
  const db=env.DB;
  // Simulate a Directory change after the LLAB read and before the write.
  for (const sql of [
    "UPDATE memberships SET active=0 WHERE person_id='cadet'",
    "UPDATE directory_profiles SET as_year='AS200' WHERE person_id='eval'",
  ]) {
    env.DB={prepare:q=>db.prepare(q),batch:async statements=>{
      await execute(sql);
      return db.batch(statements);
    }};
    await assert.rejects(call("ogv",save),{status:409});
    env.DB=db;
    assert.equal((await call("ogv")).labs[0].version,0);
    assert.equal((await call("eval")).labs.length,0);
    await execute("UPDATE memberships SET active=1 WHERE person_id='cadet'");
  }
});

test("paperless feedback is scoped to the signed-in evaluator's current group and active cadets",async t=>{
  const {call,execute,assign,dispose}=await fixture();t.after(dispose);
  await assign();
  const group={label:"Falcon",evaluators:["eval","ogv"],cadets:["cadet","deputy"]};
  const other={label:"Eagle",evaluators:["commander"],cadets:["other"]};
  const save={...assignment,kind:"groups",groups:[group,other]};
  await call("ogv",save);
  for (const id of ["ogv","eval"]) assert.deepEqual((await call(id)).labs[0].myGroup,{label:"Falcon",cadets:group.cadets});
  const {labs:[lab]}=await call("commander");
  assert.deepEqual(lab.myGroup,{label:"Eagle",cadets:["other"]});
  assert.doesNotMatch(JSON.stringify(lab),/Falcon|deputy|evaluator/);
  const direct={...row,fromGroup:true};
  const post=rows=>({...publish(rows),version:2});
  await assert.rejects(call("commander",post([direct])),{status:409});
  await assert.rejects(call("eval",post([direct,{...direct,personId:"other"}])),{status:409});
  await assert.rejects(call("eval",post([{...direct,photoId:crypto.randomUUID()}])),{status:400});
  await execute("UPDATE memberships SET active=0 WHERE person_id='deputy'");
  assert.deepEqual((await call("eval")).labs[0].myGroup.cadets,["cadet"]);
  await assert.rejects(call("eval",post([{...direct,personId:"deputy"}])),{status:409});
  assert.equal((await call("cadet")).entries.length,0);
  const submission=post([direct]);
  await call("ogv",{...assignment,kind:"plan",opportunities:opportunity,version:2});
  assert.deepEqual(await call("eval",submission),{published:1});
  await call("ogv",{...save,version:3,groups:[{...group,cadets:["other"]},{...other,cadets:["cadet"]}]});
  await assert.rejects(call("eval",post([direct])),{status:409});
  assert.deepEqual(await call("eval",submission),{published:1});
  assert.equal((await call("cadet")).entries.length,1);
  assert.equal((await call("cadet")).entries[0].evaluator,"Sam Sample");
  assert.equal((await call("other")).entries.length,0);
});

test("only current submitters receive their own LLAB draft keys",async t=>{
  const {call,assign,env,dispose}=await fixture();t.after(dispose);
  await assign(["eval","deputy"]);
  const key=async actor=>(await call(actor)).labs[0]?.draft;
  const draft=await key("eval");
  assert.ok(draft?.key && draft?.scope);
  assert.deepEqual(await key("eval"),draft);
  for (const actor of ["ogv","deputy"]) assert.notEqual((await key(actor)).key,draft.key);
  for (const actor of ["commander","cadet","planner"]) assert.equal(await key(actor),undefined);
  await assign(["deputy"],1);
  assert.equal(await key("eval"),undefined);
  env.PANEL_DB.feedbackDraftKeys=async()=>{throw Error("Unavailable");};
  assert.equal(await key("deputy"),undefined);
});

test("semester Drive settings restrict readers, reject stale edits and allow transcription before connection",async t=>{
  const {assign,call,env,provider,dispose,execute}=await fixture();t.after(dispose);
  await assign();
  await execute("DELETE FROM feedback_archive_settings");
  const refresh=env.OGV_DRIVE_REFRESH_TOKEN;
  delete env.OGV_DRIVE_REFRESH_TOKEN;
  const folder={kind:"folder",version:0,link:"https://drive.google.com/drive/u/1/folders/fictional-folder?usp=sharing"};
  for (const user of ["cadet","commander","eval","planner"]) {
    assert.equal((await call(user)).destination,undefined);
    await assert.rejects(call(user,folder),{status:403});
  }
  await assert.rejects(call("ogv",{...folder,link:"https://example.invalid/drive/folders/fictional-folder"}),{status:400});
  assert.deepEqual(await call("ogv",folder),{verified:false});
  assert.equal((await call("ogv")).destination.folder,"fictional-folder");
  const board=await call("eval");
  assert.equal(board.scan,true);
  assert.equal(board.archive,false);
  assert.equal((await call("eval",{kind:"scan",...assignment},photo)).rows.length,2);
  const textOnly=()=>({...publish([row]),transcribedOnly:true});
  assert.deepEqual(await call("eval",textOnly()),{published:1});
  assert.equal(provider.uploads,0);
  assert.equal((await call("ogv")).entries[0].driveId,null);
  env.OGV_DRIVE_REFRESH_TOKEN=refresh;
  await assert.rejects(call("ogv",folder),{status:409});
  folder.version=1;
  for (const key of ["account","drive","reader","role","inherited","foreign"]) {
    provider[key]="unapproved";
    await assert.rejects(call("ogv",folder),{status:400});
    delete provider[key];
  }
  assert.deepEqual(await call("ogv",folder),{verified:true});
  assert.equal((await call("eval")).archive,true);
  await assert.rejects(call("eval",textOnly()),{status:409});
  delete env.OGV_DRIVE_REFRESH_TOKEN;
  await assert.rejects(call("ogv",{...folder,version:2}),{status:400});
  await assert.rejects(call("eval",{kind:"archive",...assignment},photo),{status:503});
});

test("Wing administrators manage current feedback without gaining photo links or signing as an unlinked user",async t=>{
  const {env,call,execute,assign,dispose}=await fixture();t.after(dispose);
  const admin=body=>feedback(env,"other",{administrator:true},body);
  await assign();
  const {photoId}=await call("eval",{...assignment,kind:"archive"},photo);
  await call("eval",publish([{...row,photoId}]));
  await assert.rejects(admin(),{status:403});
  for (const grant of ["frontend.read","directory.manage","leadership.manage","events.manage","attendance.correct"])
    await execute("INSERT INTO admin_grants VALUES('other','"+grant+"','wing','*')");
  const view=await admin();
  assert.ok(view.lead && view.planner && view.administrator && view.labs[0].canSubmit);
  assert.equal(view.entries[0].comment,row.comment);
  assert.equal(view.entries[0].driveId,undefined);
  assert.equal(view.canDemo,false);
  assert.equal((await call("other")).lead,false);
  await execute("UPDATE principals SET person_id=NULL WHERE principal_id='other'");
  const unlinked=await admin();
  assert.equal(unlinked.labs[0].canSubmit,false);
  const session={termId:"spring",personIdForSession:unlinked.me};
  await assert.rejects(admin({...session,...publish([row])}),{status:403});
  const plan={...session,...assignment,kind:"plan",opportunities:opportunity};
  await admin(plan);
  await admin({...session,...assignment,kind:"staffing",roles:{planner:"POCIC"},evaluators:["eval"],version:2});
  assert.equal((await admin()).labs[0].roles.planner,"POCIC");
  env.OGV_TERM_ID="fall";
  await execute("DELETE FROM feedback_archive_settings");
  const folder={...session,kind:"folder",version:0,link:"https://drive.google.com/drive/folders/fictional-spring"};
  assert.equal((await admin()).destination.connected,false);
  assert.deepEqual(await admin(folder),{verified:false});
  assert.equal((await admin()).destination.folder,"fictional-spring");
  await assert.rejects(call("ogv",{...folder,personIdForSession:"ogv"}),{status:403});
  await execute("DELETE FROM admin_grants WHERE principal_id='other' AND capability='events.manage'");
  await assert.rejects(admin({...plan,version:3}),{status:403});
  await assert.rejects(admin(),{status:403});
});

test("scan metering counts even incomplete, priced provider usage and preserves results on store failure", async()=>{
  const {transcribe}=await import("../hosted/feedback-photos.mjs");
  const calls=[];
  let id;
  const env={ASSISTANT_KEY:"fixture",PANEL_DB:{
    reserveAssistant:async(kind,receipt)=>{
      assert.equal(kind,"feedback");
      id=receipt.id;
      return {at:1,prior:0};
    },
    settleAssistant:async(...args)=>{calls.push(args);throw Error("store offline");},
  }};
  const run=fields=>transcribe(env,photo,["3.1"],async(_,options)=>{
    const {model,service_tier}=JSON.parse(options.body);
    assert.equal(service_tier,"default");
    return Response.json({status:"completed",model,service_tier,usage:{input_tokens:1800,output_tokens:120,total_tokens:1920},
      output:[{type:"message",content:[{type:"output_text",text:'{"rows":[]}'}]}],...fields});
  });
  for (const fields of [{usage:null},{model:"other"},{service_tier:"priority"},{usage:{input_tokens:0,output_tokens:8}}])
    assert.deepEqual(await run(fields),{rows:[]});
  assert.equal(calls.length,0);
  await assert.rejects(run({status:"incomplete"}),{code:"SCAN_INCOMPLETE"});
  assert.deepEqual(calls.shift(),[id,1,6_300_000]);
  assert.deepEqual(await run({}),{rows:[]});
  assert.deepEqual(calls,[[id,1,6_300_000]]);
});

test("scanner separates AI quota, access and photo errors without returning provider text",async()=>{
  const {transcribe}=await import("../hosted/feedback-photos.mjs");
  const env={ASSISTANT_KEY:"fixture",PANEL_DB:{reserveAssistant:async()=>({at:1,prior:0})}};
  for (const [status,code,expected] of [
    [401,"invalid_api_key","SCAN_AUTH"],[403,"blocked","SCAN_ACCESS"],[404,"model_not_found","SCAN_MODEL"],
    [429,"insufficient_quota","SCAN_QUOTA"],[429,"rate_limit_exceeded","SCAN_RATE"],
    [400,"invalid_image","SCAN_IMAGE"],[400,"other","SCAN_SETTINGS"],[503,"other","SCAN_PROVIDER"],
  ]) {
    const send=async()=>Response.json({error:{code,message:"private provider response"}},{status});
    await assert.rejects(transcribe(env,photo,["3.1"],send),error=>error.code===expected && !error.message.includes("private"));
  }
});
test("Worker accepts photo request options and neither provider follows redirects",async t=>{
  const {build}=await import("esbuild");
  const {Miniflare}=await import("miniflare");
  const bundle=await build({stdin:{resolveDir:import.meta.dirname,contents:`
    import {openArchive,transcribe} from "../hosted/feedback-photos.mjs";
    export default {async fetch(){
      const seen=[];
      async function redirect(url,options) {
        const request=new Request(url,options);
        seen.push([request.method,request.redirect]);
        return Response.redirect("https://example.invalid/");
      }
      const env={OGV_DRIVE_ACCOUNT:"owner@example.invalid",OGV_PERSON_IDS:"ogv",OGV_DRIVE_CLIENT_ID:"fixture",
        OGV_DRIVE_CLIENT_SECRET:"fixture",OGV_DRIVE_REFRESH_TOKEN:"fixture",ASSISTANT_KEY:"fixture",
        PANEL_DB:{reserveAssistant:async()=>({at:1,prior:0})}};
      const jpeg=new Uint8Array(20);
      jpeg.set([255,216,255]);
      const errors=await Promise.all([openArchive(env,"folder",redirect),transcribe(env,jpeg,["3.5"],redirect)]
        .map(p=>p.catch(e=>e.code)));
      return Response.json({seen,errors});
    }}`},write:false,bundle:true,platform:"node",format:"esm",external:["node:*"]});
  const worker=new Miniflare({modules:true,script:bundle.outputFiles[0].text,
    compatibilityDate:"2026-07-01",compatibilityFlags:["nodejs_compat"]});
  t.after(()=>worker.dispose());
  const response=await worker.dispatchFetch("http://localhost/");
  assert.deepEqual(await response.json(),{seen:[["POST","manual"],["POST","manual"]],errors:["ARCHIVE_FAILED","SCAN_FAILED"]});
});

test("automatic folder setup requires both reviewed offices and stops on drift or a manual destination",async t=>{
  const {env,execute,call,dispose}=await fixture("production");t.after(dispose);
  const command=await seedOgvSwitch(env.DB,execute);
  env.FEEDBACK_ENABLED="1";
  const kv=new Map();kv.put=kv.set;
  const store=env.PANEL_DB.semesterWork=input=>semesterWork(kv,input);
  env.OGV_TERM_ID="fall";
  env.OGV_PERSON_IDS="eval,cadet";
  const drive=privateDrive(env);
  store({op:"queue",termId:"fall",revision:null,command});
  store({op:"advance",id:command.commandId,from:"backup",state:"publishing"});
  await execute("DELETE FROM feedback_archive_settings");
  assert.equal((await call("ogv")).destination.setup,"pending");
  const run=async(send=drive.send)=>runFolderJob(env,store,send);
  await withFolderLock(store,()=>run());
  assert.equal((await call("ogv")).destination.setup,"retrying");
  for(const [change,restore] of [
    ["UPDATE system_control SET accepting_commands=0","UPDATE system_control SET accepting_commands=1"],
    ["UPDATE directory_profiles SET role='Cadet' WHERE person_id='deputy'",
     "UPDATE directory_profiles SET role='Deputy of Operations Group Evaluations' WHERE person_id='deputy'"],
    ["UPDATE directory_profiles SET flight_path_status='Inactive' WHERE person_id='ogv'",
     "UPDATE directory_profiles SET flight_path_status='Active 3/4' WHERE person_id='ogv'"],
    ["UPDATE term_transitions SET plan_json=json_object('excludedPersonIds',json_array('ogv'))",
     "UPDATE term_transitions SET plan_json='{}'"],
    ["UPDATE transition_people_history SET after_json=json_object('role','Chief of Operations Group Evaluations') WHERE person_id='eval'",
     "UPDATE transition_people_history SET after_json=json_object('role','Cadet') WHERE person_id='eval'"],
  ]) {
    await execute(change);
    await run();
    assert.ok(store({op:"folderJob"}));
    assert.equal(drive.folders.length,0);
    await execute(restore);
  }
  await run(async(url,options)=>{
    const response=await drive.send(url,options);
    if(url.includes("pageSize=1&")) await execute("UPDATE directory_profiles SET role='Cadet' WHERE person_id='ogv'");
    return response;
  });
  assert.equal(drive.folders.length,2);
  assert.equal(drive.readers.length,0);
  assert.ok(store({op:"folderJob"}));
  await execute("INSERT INTO feedback_archive_settings VALUES('spring',1,'ogv','now','manually-chosen',0)");
  await run();
  assert.equal(store({op:"folderJob"}),undefined);
  assert.equal(drive.readers.length,0);
  assert.equal((await env.DB.prepare("SELECT folder_id FROM feedback_archive_settings").first()).folder_id,"manually-chosen");
});

test("private setup resumes a partial share, rejects public access and verifies the exact readers",async t=>{
  const {env,users,execute,call,dispose}=await fixture();t.after(dispose);
  await execute("DELETE FROM feedback_archive_settings");
  env.OGV_PERSON_IDS="ogv,deputy";
  const drive=privateDrive(env), {folders,readers,send}=drive;
  drive.fail=true;
  const setup=()=>feedback(env,"ogv",users.ogv,{termId:"spring",personIdForSession:"ogv",kind:"folder",create:true,version:0},null,send);
  await assert.rejects(call("planner",{kind:"folder",create:true,version:0}),{status:403});
  await assert.rejects(setup(),{status:400});
  assert.equal(readers.length,1);
  assert.equal((await call("ogv")).destination.version,0);
  drive.fail=false;drive.exposed=true;
  await assert.rejects(setup(),{status:400});
  drive.exposed=false;
  assert.deepEqual(await setup(),{verified:true});
  assert.equal(folders.length,2);
  assert.deepEqual(readers.map(p=>p.emailAddress).sort(),[users.deputy.profile.email,users.ogv.profile.email].sort());
  assert.equal((await call("deputy")).destination.folder,"folder-1");
  assert.equal((await call("deputy")).canDemo,true);
  assert.equal((await call("ogv")).canDemo,true);
  await assert.rejects(setup(),{status:409});
});

test("View as follows the selected officer's feedback permissions and audits the operator",async t=>{
  const {env,users,execute,dispose}=await fixture();t.after(dispose);
  const {authorizePanelViewAs,workspaceViewIdentity}=await import("../../../.build/v3/apps/worker/src/panel-view-as.js");
  for(const grant of ["frontend.read","directory.manage","leadership.manage","events.manage","attendance.correct"])
    await execute("INSERT INTO admin_grants VALUES('other','"+grant+"','wing','*')");
  const actor={environment:env.ENVIRONMENT,generation:1,principalId:"other"};
  const view=async id=>{
    const email="fixture-"+id+"@"+"nd.edu";
    users[id].profile.email=email;
    for(const table of ["principal_accounts","directory_profiles"])
      await env.DB.prepare("UPDATE "+table+" SET email=? WHERE "+(table==="principal_accounts"?"principal_id":"person_id")+"=?").bind(email,id).run();
    const entry="visit-"+id;
    await authorizePanelViewAs(env,{...actor,action:"enter",auditId:entry,targetPersonId:id});
    const binding=await workspaceViewIdentity(env,"other",id,entry);
    return body=>feedback(env,id,users[id],body && {...body,termId:"spring",personIdForSession:id},null,undefined,binding);
  };
  const ogv=await view("ogv"),cadet=await view("cadet");
  assert.equal((await ogv()).lead,true);
  assert.equal((await ogv()).canDemo,false);
  assert.equal((await cadet()).lead,false);
  const plan={kind:"plan",...assignment,version:0,opportunities:opportunity};
  await assert.rejects(cadet(plan),{status:403});
  await ogv(plan);
  const event=await env.DB.prepare("SELECT actor_id,after_json FROM admin_audit_events WHERE operation='feedback.plan'").first();
  assert.equal(event.actor_id,"other");
  assert.equal(JSON.parse(event.after_json).entryAuditId,"visit-ogv");
  await authorizePanelViewAs(env,{...actor,action:"exit",entryAuditId:"visit-ogv",auditId:"end-visit"});
  await assert.rejects(ogv(),{status:409});
  await assert.rejects(ogv({...plan,version:1}),{status:409});
  assert.equal((await env.DB.prepare("SELECT MAX(version) AS v FROM feedback_plans").first()).v,1);
});
