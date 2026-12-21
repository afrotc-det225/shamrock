// Run only from the pinned publisher checkout. The proposed tree is installed
// and executed in the test runner's disposable, disconnected containers.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {writeFileSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {verifyTree} from "./assistant-website-build.mjs";
import {deploymentTarget,publicationSafe} from "../apps/admin/hosted/maintenance.mjs";

const repo="afrotc-det225/shamrock";
const source="https://github.com/"+repo+".git";
const origin="https://shamrock.det225.workers.dev/api/repository-runner/";
const env=process.env;
const identity=async()=>{
  const url=new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL);
  url.searchParams.set("audience","shamrock-staging-repository-tests");
  const response=await fetch(url,{redirect:"error",headers:{authorization:"Bearer "+env.ACTIONS_ID_TOKEN_REQUEST_TOKEN},signal:AbortSignal.timeout(15000)});
  assert.ok(response.ok);
  return (await response.json()).value;
};
async function control(action,data){
  const response=await fetch(origin+action,{method:"POST",redirect:"error",signal:AbortSignal.timeout(20000),
    headers:{authorization:"Bearer "+await identity(),"content-type":"application/json"},body:JSON.stringify(data)});
  assert.ok(response.ok);
  return response.json();
}
const execute=(file,args,cwd,extra={},input)=>execFileSync(file,args,{
  cwd,env:{PATH:env.PATH,HOME:env.HOME,GIT_TERMINAL_PROMPT:"0",...extra},
  input,stdio:["pipe","pipe","pipe"],maxBuffer:64*1024*1024,timeout:1800000,
}).toString().trim();
const sha=/^[0-9a-f]{40}$/;
const uuid=/^[0-9a-f-]{36}$/;
const auth=()=>({GIT_CONFIG_COUNT:"1",GIT_CONFIG_KEY_0:"http.https://github.com/.extraheader",
  GIT_CONFIG_VALUE_0:"Authorization: Basic "+Buffer.from("x-access-token:"+env.GH_TOKEN).toString("base64")});
function record(job,cwd,git){
  const {id,revision,base,tag,version}=job;
  assert.ok(sha.test(revision)&&sha.test(base)&&uuid.test(version)&&/^web-\d{4}\.\d{2}\.\d{2}-\d{6}$/.test(tag));
  git("fetch","--no-tags",source,"refs/heads/proposals/"+id);
  assert.equal(git("rev-parse","FETCH_HEAD"),revision);
  assert.equal(git("show","-s","--format=%P",revision),base);
  const ref="refs/tags/"+tag;
  if(git("ls-remote",source,ref)){
    git("fetch","--no-tags",source,ref);
    assert.equal(git("rev-parse","FETCH_HEAD^{}"),revision);
  }else{
    git("tag","-a",tag,revision,"-m","SHAMROCK production website release","-m",
      "Worker: shamrock\nCloudflare version: "+version+"\nVerification: The production publisher confirmed the tested revision and active traffic.");
    execute("git",["push",source,ref],cwd,auth());
  }
  const gh=(...args)=>execute("gh",["release",...args,"--repo",repo],cwd,{GH_TOKEN:env.GH_TOKEN});
  try{gh("view",tag,"--json","tagName");return;}catch{/* Create only when the tag is already verified. */}
  gh("create",tag,"--verify-tag","--title","Assistant website update · "+tag.slice(4),
    "--notes","The production publisher verified this Assistant update after automated tests.\n\n[View changes](https://github.com/"+repo+"/compare/"+base+"..."+revision+")");
}
async function processJob(job){
  const {id,operation,patch}=job;
  assert.match(id,uuid);
  const dir=mkdtempSync(join(tmpdir(),"shamrock-check-"));
  const cwd=join(dir,"source");
  const git=(...args)=>execute("git",args,cwd);
  let passed=false,revision;
  try{
    execute("git",["init","-q","source"],dir);
    git("config","user.name","SHAMROCK Assistant");
    git("config","user.email","41898282+github-actions[bot]@users.noreply.github.com");
    if(operation==="record"){
      console.log("Recording the confirmed production release");
      record(job,cwd,git);
    }else{
      assert.ok(["test","publish"].includes(operation));
      assert.match(patch.commit,sha);
      assert.ok(publicationSafe(patch.edits));
      const target=deploymentTarget(patch.edits);
      assert.ok(target);
      git("fetch","--no-tags",source,patch.commit);
      git("checkout","--quiet","--detach","FETCH_HEAD");
      assert.equal(git("rev-parse","HEAD"),patch.commit);
      if(operation==="test"){
        console.log("Checking the released source and proposed code offline");
        const file=join(dir,"patch.json");
        writeFileSync(file,JSON.stringify(patch),{mode:0o600});
        execute(process.execPath,["scripts/test-codex-job.mjs",file],cwd,{
          ACTIONS_ID_TOKEN_REQUEST_URL:env.ACTIONS_ID_TOKEN_REQUEST_URL,
          ACTIONS_ID_TOKEN_REQUEST_TOKEN:env.ACTIONS_ID_TOKEN_REQUEST_TOKEN,
        });
      }else{
        console.log("Publishing the tested branch in SHAMROCK");
        execute(process.execPath,[join(import.meta.dirname,"apply-reviewed-proposal.mjs")],cwd,
          {GITHUB_ACTIONS:"true"},JSON.stringify(patch));
        git("add","--update");
        git("diff","--cached","--check");
        const date=new Date(job.createdAt).toISOString();
        execute("git",["commit","-qm","Apply tested SHAMROCK change"],cwd,{GIT_AUTHOR_DATE:date,GIT_COMMITTER_DATE:date});
        revision=git("rev-parse","HEAD");
        verifyTree(cwd,revision,patch,target);
        const ref="refs/heads/proposals/"+id;
        execute("git",["push","--quiet",source,"HEAD:"+ref],cwd,auth());
        assert.equal(git("ls-remote","--heads",source,ref).split("\t")[0],revision);
      }
    }
    passed=true;
  }finally{
    rmSync(dir,{recursive:true,force:true});
    const result=await control("finish",{id,passed,...(passed && revision && {revision})});
    if(passed && operation==="test" && result?.state==="approved"){
      const next=await control("claim?publish="+id);
      if(next){
        assert.ok(next.id===id && next.operation==="publish");
        await processJob(next);
      }
    }
  }
}
async function run(){
  assert.equal(env.GITHUB_REPOSITORY,repo);assert.equal(env.GITHUB_REF,"refs/heads/main");
  assert.equal(env.GITHUB_WORKFLOW_REF,repo+"/.github/workflows/assistant.yml@refs/heads/main");
  process.umask(0o077);
  const job=await control("claim");
  if(job)await processJob(job);
  else console.log("No queued SHAMROCK work.");
}
if(import.meta.main)run().catch(()=>{
  // Child output and API responses can include private source before publication.
  console.error("SHAMROCK work did not finish. Check the stage in Assistant.");
  process.exitCode=1;
});
