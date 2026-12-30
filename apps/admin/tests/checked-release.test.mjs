import assert from "node:assert/strict";
import test from "node:test";
import {checkedMain, eligible} from "../../../scripts/checked-release.mjs";

const head = "a".repeat(40), base = "b".repeat(40);
const repo = {full_name:"afrotc-det225/shamrock"};
function github(){
  const data = {
    branches:{protected:true,commit:{sha:head}},
    workflows:{workflow_runs:[{head_sha:head,head_branch:"main",event:"push",head_repository:repo,
      path:".github/workflows/checks.yml",conclusion:"success",id:42}]},
    runs:{jobs:[{name:"Build and test",head_sha:head,conclusion:"success"}]},
    commits:[{merged_at:"2026-12-01",base:{repo,ref:"main"},merge_commit_sha:head}]
  };
  return {data,read:async path => data[path.split("/")[path.startsWith("/actions/")?2:1]]};
}
test("production requires protected main, its merged PR, a trusted push run and a successful build",async()=>{
  const {data,read} = github();
  assert.equal(await checkedMain(read),head);
  data.branches.protected=false;
  await assert.rejects(checkedMain(read));
  data.branches.protected=true;
  for(const change of [{event:"pull_request"},{head_sha:base},{conclusion:"failure"},{head_repository:{full_name:"fork"}}]){
    const f=github();
    Object.assign(f.data.workflows.workflow_runs[0],change);
    assert.equal(await checkedMain(f.read),null);
  }
  data.runs.jobs[0].conclusion="skipped";
  assert.equal(await checkedMain(read),null);
  data.runs.jobs[0].conclusion="success";
  data.commits[0].merge_commit_sha=base;
  await assert.rejects(checkedMain(read));
});
test("scheduled publication skips the live commit and stops on rollback, divergent history or partial traffic",async()=>{
  const current={id:"original",annotations:{"workers/commit_sha":base}};
  const active={version_id:current.id,percentage:100};
  const latest={id:current.id};
  const api=async path => path.endsWith("deployments") ? {deployments:[{versions:[active]}]} :
    path.endsWith("versions") ? {items:[latest]} : current;
  const ahead=async()=>({status:"ahead"});
  assert.equal(await eligible(api,base,ahead),false);
  assert.equal(await eligible(api,head,ahead),true);
  await assert.rejects(eligible(api,head,async()=>({status:"diverged"})));
  latest.id="reverted";
  await assert.rejects(eligible(api,head,ahead));
  active.percentage=50;
  await assert.rejects(eligible(api,head,ahead));
});

test("release receipts reject pull requests, mismatched jobs and failed verification",async()=>{
  const {verifiedReceipt}=await import("../../../scripts/record-website.mjs");
  const run={id:1,head_branch:"main",head_sha:base,event:"schedule",path:".github/workflows/main.yml",
    head_repository:{full_name:repo.full_name+"-staging-runner"},conclusion:"success"};
  const job={run_id:1,head_sha:base,conclusion:"success",name:"Verified "+head+" web-2026.12.31-120000 "+crypto.randomUUID()};
  assert.equal(verifiedReceipt(run,[job]).revision,head);
  for(const patch of [{head_branch:"test"},{head_repository:repo},{event:"pull_request"},{conclusion:"failure"}]){
    assert.equal(verifiedReceipt({...run,...patch},[job]),undefined);
  }
  for(const patch of [{run_id:2},{name:"Skipped"},{conclusion:"skipped"},{head_sha:head}]){
    assert.equal(verifiedReceipt(run,[{...job,...patch}]),undefined);
  }
});
