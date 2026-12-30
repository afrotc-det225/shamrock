import assert from "node:assert/strict";
import test from "node:test";
import {autoRequest,publisherRequest} from "../hosted/website-changes.mjs";
import {runnerIdentity,repositoryJob} from "../hosted/repository-jobs.mjs";
import {deploymentTarget,publicationSafe,writable} from "../hosted/maintenance.mjs";
import {dispatch} from "../../../scripts/assistant-dispatch.mjs";
import {replaceAdapter} from "../../../scripts/assistant-google.mjs";

const base="a".repeat(40),revision="b".repeat(40);
const server="apps/admin/hosted/chat-history.mjs",google="apps/google-adapter/src/frontend-layout.ts";
const edit=path=>({area:path,path,before:"previous",after:"updated"});
const run="primary/53/1",owner="maintainer";
function queue(){
  const rows=new Map();
  const storage={transaction:f=>f({get:k=>rows.get(k),list:()=>structuredClone(rows),
    delete:k=>rows.delete(k),put:(k,v)=>rows.set(k,structuredClone(v))})};
  return (operation,params={})=>repositoryJob(storage,{id:"fixture",owner,run,operation,primary:true,automatic:true,
    currentCommit:base,production:true,patch:{commit:base,edits:[edit(server)]},...params},1000);
}
test("automatic delivery depends on current owner intent, with review and questions defaulting to no release",()=>{
  const check=(content,delivery="automatic")=>autoRequest({delivery,messages:[
    {role:"user",content:"Publish it."},{role:"user",content}]});
  for(const question of ["Can you improve this report?","Fix     the backend","I'd like you to add a column"])assert.ok(check(question));
  for(const question of ["Fix it but don’t deploy","Update this for my review","Draft a change","Fix it, ask me first",
    "Show me how to deploy","Explain how to fix the dashboard","Fix it without deploying","Fix it, no push"])assert.ok(!check(question));
  assert.ok(!check("Implement a chart","review"));
});
test("only the primary workflow on main can test and publish the exact backend revision and record its release",async()=>{
  const claims={repository_id:"1124974658",repository_owner_id:"261806974",event_name:"workflow_dispatch",
    workflow_ref:"afrotc-det225/shamrock/.github/workflows/assistant.yml@refs/heads/main",ref:"refs/heads/main",run_id:"53",run_attempt:"1"};
  assert.equal(runnerIdentity(claims),run);
  for(const key of Object.keys(claims))assert.throws(()=>runnerIdentity({...claims,[key]:"other"}));
  const send=queue();
  await send("create");
  assert.deepEqual(await send("pending"),{repository:true,website:false,google:false});
  assert.equal(await send("claim",{run:"13/1"}),null);
  assert.equal(await send("claim",{currentCommit:null}),null);
  assert.equal(await send("claim",{currentCommit:revision}),null);
  assert.equal((await send("claim")).operation,"test");
  assert.equal((await send("finish",{passed:true})).state,"approved");
  assert.equal((await send("claim",{selected:"fixture"})).operation,"publish");
  assert.equal((await send("finish",{passed:true,revision})).state,"deploy_requested");
  assert.equal(await send("googleClaim"),null);
  assert.equal((await send("deployClaim")).revision,revision);
  assert.equal(await send("preflight",{currentCommit:revision}),false);
  assert.equal(await send("preflight",{run:"other"}),false);
  assert.equal(await send("preflight"),true);
  const receipt={passed:true,currentCommit:revision,revision,tag:"web-2026.12.01-123456",version:crypto.randomUUID()};
  assert.equal((await send("deployFinish",receipt)).state,"live");
  assert.equal((await send("pending",receipt)).repository,true);
  assert.equal((await send("claim",receipt)).operation,"record");
  await send("finish",receipt);
  assert.equal((await send("pending",receipt)).repository,false);
});
test("manual changes stop at both approvals and other users cannot approve",async()=>{
  const send=queue();
  await send("create",{automatic:false});
  await send("claim");
  assert.equal((await send("finish",{passed:true})).state,"passed");
  assert.equal(await send("approve",{owner:"other"}),null);
  await send("approve");
  await send("claim");
  assert.equal((await send("finish",{passed:true,revision})).state,"published");
  assert.equal(await send("deployClaim"),null);
  assert.equal((await send("deploy")).state,"deploy_requested");
});
test("failed checks, stale source, private content, wrong revision and cancellation block the next step",async()=>{
  for(const result of ["failed","outdated","cancelled"]){
    const send=queue();
    await send("create");await send("claim");
    if(result==="cancelled")await send("cancel");
    assert.equal((await send("finish",{passed:result!=="failed",currentCommit:result==="outdated"?revision:base})).state,result);
    assert.equal(await send("claim"),null);
    assert.equal(await send("deployClaim"),null);
  }
  const send=queue();
  const edits=[{...edit(server),after:"secret = "+JSON.stringify("x".repeat(20))}];
  assert.equal(publicationSafe(edits),false);
  await send("create",{patch:{commit:base,edits}});
  assert.equal((await send("status")).state,"private");
  assert.equal(await send("claim"),null);
  const other=queue();
  await other("create");await other("claim");await other("finish",{passed:true});await other("claim");
  await other("finish",{passed:true,revision});await other("deployClaim");
  const different="c".repeat(40);
  assert.equal((await other("deployFinish",{passed:true,currentCommit:different,revision:different})).state,"release_failed");
});
test("client, Worker and server helpers can ship together. Native code waits for a separate verified installation",async()=>{
  assert.equal(deploymentTarget([server,"apps/admin/src/style.css","packages/domain/src/feature-recent.ts",
    "apps/worker/src/corrections.ts","apps/admin/tests/recent.test.mjs"].map(edit)),"website");
  for(const path of ["apps/admin/hosted/worker.mjs","apps/admin/hosted/repository-jobs.mjs","apps/worker/src/excusal-scope.ts",
    "apps/google-adapter/src/frontend-protections.ts",".github/workflows/assistant.yml"])assert.equal(writable(path,true),false);
  assert.equal(deploymentTarget([edit(server),edit(google)]),null);
  const send=queue();
  await send("create",{patch:{commit:base,edits:[edit(google)]}});
  await send("claim");await send("finish",{passed:true});await send("claim");
  assert.equal((await send("finish",{passed:true,revision})).state,"google_requested");
  assert.equal(await send("deployClaim"),null);
  assert.equal((await send("googleClaim")).target,"google");
  assert.equal(await send("googlePreflight"),true);
  assert.equal((await send("googleFinish",{passed:true,revision})).state,"deploy_requested");
  assert.equal((await send("deployClaim")).revision,revision);
});
test("Google verifies the old project, preserves its manifest and checks the installed result",async()=>{
  const project=source=>[{name:"appsscript",type:"JSON",source:"{}"},{name:"Cutover",type:"SERVER_JS",source:"unchanged"},
    {name:"ProductionForms",type:"SERVER_JS",source}];
  let current=project("drift"),writes=0;
  const api={get:async()=>current,put:async files=>{writes++;current=files;},preflight:async()=>true};
  const install=(overrides={})=>replaceAdapter({...api,...overrides},project("before"),project("after"));
  await assert.rejects(install());
  current=project("before");
  await assert.rejects(install({preflight:async()=>false}));
  await assert.rejects(install({put:async()=>{}}));
  assert.equal(writes,0);
  await install();await install();
  assert.equal(writes,1);assert.deepEqual(current,project("after"));
});
test("wake and Google keys have separate capabilities and fixed workflow arguments",async()=>{
  const key="c".repeat(64),site="https://shamrock.det225.workers.dev";
  const env={ENVIRONMENT:"production",APP_ORIGIN:site,BACKEND_ORIGIN:site,BACKEND_SERVICE_NAME:"shamrock",
    ASSISTANT_WAKE_KEY:key,ASSISTANT_GOOGLE_KEY:"b".repeat(64),WEBSITE_PUBLISHER_KEY:"d".repeat(64),
    maintenanceSource:{commit:base},PANEL_DB:{repositoryJob:async({operation})=>({repository:operation==="pending",website:true,google:true})}};
  const req=new Request(site,{headers:{authorization:"Bearer "+key}});
  assert.deepEqual(await publisherRequest(req,env,"pending"),{repository:true,website:false,google:false});
  for(const action of ["claim","googleClaim","finish"])await assert.rejects(publisherRequest(req,env,action));
  const calls=[];
  await dispatch({repository:true,website:"true",google:false,ref:"other"},{},500,args=>calls.push(args));
  await dispatch({repository:true,website:true},{repository:500},510,args=>calls.push(args));
  assert.deepEqual(calls.map(args=>args.slice(2,5)),[["assistant.yml","--ref","main"],["publish.yml","--ref","main"]]);
});

test("production review branches stop before website or Google publication",async()=>{
  for(const path of [server,google]){
    const send=queue();
    await send("create",{pullRequest:true,patch:{commit:base,edits:[edit(path)]}});
    await send("claim");
    assert.equal((await send("finish",{passed:true})).state,"approved");
    assert.equal((await send("claim")).operation,"publish");
    assert.equal((await send("finish",{passed:true,revision})).state,"published");
    assert.equal(await send("deploy"),null);
    assert.equal(await send("deployClaim"),null);
    assert.equal(await send("googleClaim"),null);
  }
});
