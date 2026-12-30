import test from "node:test";
import assert from "node:assert/strict";
import {answer} from "../hosted/openai-assistant.mjs";
import {applyEdits,areaFor,reviewedPath} from "../hosted/maintenance.mjs";
import {repositoryJob} from "../hosted/repository-jobs.mjs";
import {changeStatus,publisherRequest,isMaintainer} from "../hosted/website-changes.mjs";

const page="apps/admin/src/OverviewInsights.jsx",css="apps/admin/src/style.css";
const component="apps/admin/src/Filter.jsx",regression="apps/admin/tests/filter.test.mjs";
const files={"Wing overview":"import React from 'react'\nexport function Overview(){return <h1>Wing</h1>}",[css]:".title { color: red; }"};
const commit="a".repeat(40);
const action=(path,before,after)=>({path,before,after});
const edits=[action(page,"import React","import Filter from './Filter'\nimport React"),
  action(page,"<h1>Wing</h1>","<Filter/>"),action(css,"red","green"),
  action(component,"","export default function Filter(){return <h1 className='title'>Wing</h1>}"),
  action(regression,"","import test from 'node:test'\ntest('fixture',()=>{})")];
const normalized=items=>items.map(e=>({...e,area:areaFor(e.path)}));
const patch={edits:normalized(edits),commit};
const messages=[{role:"user",content:"Implement a Wing filter."}];
function provider(steps){
  return async (url,options)=>{
    const req=JSON.parse(options.body);
    if(req.questions)return Response.json({answers:[{type:"choice",name:"route",choice:"patch"},{type:"choice",name:"source",choice:"none"}]});
    assert.equal(req.store,false);
    assert.ok(Buffer.byteLength(options.body)<=48000);
    assert.ok(req.text.format.strict);
    const result=steps.shift()(JSON.parse(req.input));
    return Response.json({output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({
      summary:"A filter will appear.",args:[],expected:"",search:[],read:[],edits:[],...result})}]}]});
  };
}
test("agent locates code without an initial area, reads, repairs and builds a four-file change",async()=>{
  const kinds=[];
  const env={maintenanceSource:{files,commit},PANEL_DB:{reserveAssistant:async kind=>{kinds.push(kind);return {at:1,prior:0};}}};
  const result=await answer(env,{messages,tools:["shell"],previous:{secret:"not included"}},"guide",provider([
    input=>{assert.ok(input.editable.includes(page));assert.equal(input.previous,undefined);return {search:["<h1>Wing"]};},
    input=>{assert.equal(input.excerpts[0].matches[0].path,page);return {read:[{path:page,line:2},{path:css,line:1}]};},
    input=>{assert.equal(input.excerpts[0].source,files["Wing overview"]);return {edits:[action(css,"purple","green")]};},
    input=>{assert.match(input.correction.reason,/exactly one/);return {edits};},
  ]));
  assert.deepEqual(kinds,["decisions","coding","coding","coding","coding"]);
  assert.deepEqual(result.proposal.edits,patch.edits);
  assert.deepEqual(result.proposal.inspected,[page,css]);
  const outputs=applyEdits(result.proposal.edits,files);
  assert.match(outputs.get(page),/import Filter.*\n.*\n.*<Filter\/>/);
  assert.equal(outputs.get(component),edits[3].after);
});
test("a denied reservation halts the next inspection and previous changes are loaded by the server",async()=>{
  let calls=0;
  const env={maintenanceSource:{files,commit},PANEL_DB:{reserveAssistant:async()=>++calls<3 && {at:1,prior:0}}};
  await assert.rejects(answer(env,{messages},"guide",provider([
    input=>{assert.equal(input.previous.status,"failed");assert.deepEqual(input.previous.edits,patch.edits);return {search:["Wing"]};},
  ]),async()=>({state:"failed",patch})),{code:"ASSISTANT_LIMIT"});
  assert.equal(calls,3);
});
test("reject traversal, infrastructure, existing tests, duplicate creates, overlaps and ambiguous matches",()=>{
  for(const path of ["apps/admin/src/../auth.mjs","apps/admin/src/.env","apps/admin/hosted/auth.mjs",
    "apps/admin/src/a.js\n","package.json","scripts/test-codex-job.mjs",".github/workflows/code.yml"]){
    assert.equal(reviewedPath(path),false);
    assert.throws(()=>applyEdits(normalized([action(path,"","text")]),files));
  }
  for(const group of [[edits[3],edits[3]],[edits[1],action(page,"Wing","Other")],
    [action(page,"e","_")],[action(page,"","untrusted")],[action(regression,"test","other")],
    [action(css,"red","green"),action(component,"","")]]){
    assert.throws(()=>applyEdits(normalized(group),{...files,[regression]:"test"}));
  }
  const changes=normalized([action(css,"red","color"),action(css,"color","$&")]);
  assert.equal(applyEdits(changes,files).get(css),".title { $&: color; }");
});

const origin="https://shamrock.det225.workers.dev";
const owner={google_sub:"owner"},id=crypto.randomUUID(),chat=crypto.randomUUID();
function setup(){
  const storage=new Map();
  const send=input=>repositoryJob({transaction:f=>f({get:k=>structuredClone(storage.get(k)),list:()=>structuredClone(storage),
    put:(k,v)=>storage.set(k,structuredClone(v)),delete:k=>storage.delete(k)})},input,100);
  return {APP_ORIGIN:origin,BACKEND_ORIGIN:origin,BACKEND_SERVICE_NAME:"shamrock",ENVIRONMENT:"production",GENERATION:"2",
    ASSISTANT_OWNER_SUB:owner.google_sub,maintenanceSource:{commit},PANEL_DB:{repositoryJob:send}};
}
test("only the pinned verified school account with current Wing access may act as production owner",()=>{
  const env=setup(),suffix="a".repeat(64),principal="school."+suffix;
  env.ASSISTANT_OWNER_PRINCIPAL=principal;
  const user={...owner,schoolEmail:"verified",wingAccess:true,principal_id:principal,bindingPrincipal:"google."+suffix};
  assert.equal(isMaintainer(env,user),false);
  delete env.ASSISTANT_OWNER_SUB;
  assert.ok(isMaintainer(env,user));
  assert.ok(isMaintainer(env,{...user,bindingPrincipal:principal}));
  for(const bad of [{principal_id:"other"},{bindingPrincipal:"other"},{schoolEmail:null},{wingAccess:false},{google_sub:null}]){
    assert.equal(isMaintainer(env,{...user,...bad}),false);
  }
  assert.equal(isMaintainer({...env,ENVIRONMENT:"staging",STAGING_DATASET:"real"},user),false);
});
test("production approval, branch and independent publisher are gated and bound to one release",async()=>{
  const env=setup(),send=env.PANEL_DB.repositoryJob;
  const job=(operation,extra={})=>send({operation,id,owner:"hash",chat,production:true,currentCommit:commit,...extra});
  const status=body=>changeStatus(env,owner,id,body,"hash");
  assert.ok(isMaintainer(env,owner));
  await assert.rejects(changeStatus(env,{google_sub:"admin"},id,{},"hash"),{status:403});
  await job("create",{patch});
  assert.equal((await status({publishBranch:true})).state,"queued");
  assert.equal((await job("claim",{run:"1/1"})).operation,"test");
  await job("finish",{run:"1/1",passed:true});
  await assert.rejects(status({publishWebsite:true}));
  assert.equal(await job("previous",{chat:"other"}),null);
  assert.equal(await job("previous",{owner:"other"}),null);
  assert.deepEqual((await job("previous")).patch,patch);
  assert.equal((await job("approve",{currentCommit:"next"})).state,"outdated");
  assert.equal((await status({publishBranch:true})).state,"approved");
  assert.equal((await job("claim",{run:"2/1"})).operation,"publish");
  await job("finish",{run:"2/1",passed:true});
  assert.equal((await status()).state,"published");
  assert.equal((await status()).canDeploy,false);
  await assert.rejects(status({deployProduction:true}));
  const key=crypto.randomUUID().replaceAll("-","").repeat(2);
  env.WEBSITE_PUBLISHER_KEY=key;
  const publish=(action,body={},token=key)=>publisherRequest(new Request(origin,{method:"POST",
    headers:{authorization:"Bearer "+token},body:JSON.stringify(body)}),env,action);
  assert.equal(await publish("claim"),null);
  assert.equal((await status({deployProduction:true})).state,"deploy_requested");
  assert.equal(await job("claim",{run:"3/1"}),null);
  await assert.rejects(publish("claim",{},"invalid"));
  const {run}=await publish("claim");
  assert.equal(await publish("claim"),null);
  assert.equal(await publish("preflight",{id,run}),true);
  assert.equal(await publish("preflight",{id,run:crypto.randomUUID()}),false);
  assert.equal((await job("finish",{run,passed:true})).state,"deploying");
  env.maintenanceSource.commit="b".repeat(40);
  assert.equal(await publish("preflight",{id,run}),false);
  assert.equal((await publish("finish",{id,run,passed:true,revision:env.maintenanceSource.commit})).state,"live");
});
test("cancelled work cannot be claimed and a failed patch remains available for revision",async()=>{
  const env=setup(),send=env.PANEL_DB.repositoryJob;
  const job=(operation,extra={})=>send({operation,id,owner:"hash",chat,production:true,currentCommit:commit,...extra});
  await job("create",{patch});
  await job("cancel");
  assert.equal(await job("claim",{run:"1/1"}),null);
  const next=crypto.randomUUID();
  await job("create",{id:next,patch});
  await job("claim",{run:"2/1"});
  await job("finish",{id:next,run:"2/1",passed:false});
  assert.deepEqual(await job("previous",{id:next}),{state:"failed",patch});
  assert.equal((await job("approve",{id:next})).state,"failed");
});

test("only the claiming run can record a known test stage for repair",async()=>{
  const env=setup(),send=env.PANEL_DB.repositoryJob;
  const job=(operation,extra={})=>send({operation,id,owner:"hash",chat,production:true,currentCommit:commit,run:"1/1",...extra});
  await job("create",{patch});
  await job("claim");
  assert.equal(await job("progress",{stage:"private log"}),null);
  assert.equal(await job("progress",{stage:"baseline/panel",run:"2/1"}),null);
  await job("progress",{stage:"candidate/browser"});
  assert.deepEqual(await changeStatus(env,owner,id,null,"hash"),{state:"running",stage:"candidate/browser",production:true,canDeploy:false});
  await job("finish",{passed:false});
  assert.deepEqual(await job("previous"),{state:"failed",patch,stage:"candidate/browser"});
  assert.equal(await job("progress",{stage:"candidate/worker"}),null);
});

test("protected infrastructure cannot be deployed through the production website publisher",async()=>{
  const send=setup().PANEL_DB.repositoryJob;
  const job=(operation,extra={})=>send({operation,id,owner:"hash",chat,production:true,currentCommit:commit,...extra});
  await job("create",{patch:{commit,edits:[...patch.edits,{path:"apps/admin/hosted/auth.mjs"}]}});
  await job("claim",{run:"1/1"});
  await job("finish",{run:"1/1",passed:true});
  await job("approve");
  await job("claim",{run:"2/1"});
  await job("finish",{run:"2/1",passed:true});
  assert.deepEqual(await job("deploy"),{state:"review"});
  assert.equal(await job("deployClaim"),null);
});
