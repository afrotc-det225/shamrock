// Test the released source and staging proposal in matching offline environments.
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {areaFor,applyEdits,reviewedPath} from "../apps/admin/hosted/maintenance.mjs";
import assert from "node:assert/strict";

const proposal=JSON.parse(readFileSync(process.argv[2],"utf8"));
const {commit}=proposal;
assert.match(commit,/^[a-f0-9]{40}$/);
const git=(...args)=>execFileSync("git",args,{maxBuffer:64*1024*1024});
const root=git("rev-parse","--show-toplevel").toString().trim();
process.chdir(root);
git("merge-base","--is-ancestor",commit,"HEAD");
const edits=proposal.edits ?? [proposal];
const files={};
const tracked=new Set(git("ls-tree","--name-only","-r",commit).toString().split("\n"));
for(const {path} of edits){
  assert.ok(reviewedPath(path));
  if(tracked.has(path))files[areaFor(path)]=git("show",commit+":"+path).toString();
}
applyEdits(edits,files);
// Report fixed stage names from the trusted host. Do not forward logs, test
// outputs, GitHub identity tokens or private patch text into the other contexts.
async function progress(stage){
  const {ACTIONS_ID_TOKEN_REQUEST_URL:url,ACTIONS_ID_TOKEN_REQUEST_TOKEN:token}=process.env;
  if(!url || !token)return;
  try{
    const identity=new URL(url);
    identity.searchParams.set("audience","shamrock-staging-repository-tests");
    const result=await fetch(identity,{headers:{authorization:"Bearer "+token},redirect:"error",signal:AbortSignal.timeout(5000)});
    if(!result.ok)return;
    const {value}=await result.json();
    await fetch("https://shamrock.det225.workers.dev/api/repository-runner/progress",{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(5000),
      headers:{authorization:"Bearer "+value,"content-type":"application/json"},body:JSON.stringify({stage})});
  }catch{ /* Optional progress cannot replace the workflow's final receipt. */ }
}
const volume="shamrock-job-"+crypto.randomUUID();
// This disposable volume is the only writable workspace accessible to the candidate.
const docker=(...args)=>execFileSync("docker",args,{stdio:"inherit",timeout:600000});
try{
  const run=["run","--rm","--cap-drop=ALL","--security-opt=no-new-privileges","--pids-limit=256","--memory=2g","--cpus=2",
    "-v",volume+":/work","-w","/work"];
  const image="shamrock-repository-checks:node26-chromium";
  // Install browser libraries once, before giving any candidate code to the container.
  execFileSync("docker",["build","--tag",image,"-"],{
    input:["FROM node:26-bookworm",
      "RUN apt-get update && apt-get install -y --no-install-recommends chromium && rm -rf /var/lib/apt/lists/*",
      "ENV SHAMROCK_CHROMIUM_PATH=/usr/bin/chromium"].join("\n")+"\n",
    stdio:["pipe","inherit","inherit"], timeout:600000,
  });
  docker("volume","create",volume);
  const pipe=(data,args)=>execFileSync("docker",[...run,"-i",...args],{input:data,stdio:["pipe","inherit","inherit"],timeout:600000});
  pipe(git("archive","--format=tar",commit),[image,"sh","-ec",
    "tar xf - && git init -q && git add . && git -c user.name=Fixture -c user.email=fixture@invalid commit -qm baseline && npm ci --no-audit && npm --prefix apps/admin ci --no-audit"]);
  const checks={
    // The hostname routing tests load the proxy assets from the client build.
    panel:"npm run build:v3 && npm --prefix apps/admin run build:domain && npm --prefix apps/admin run build && npm --prefix apps/admin test",
    browser:"npm --prefix apps/admin run test:browser && node apps/admin/tests/assistant-code.browser.mjs && node apps/admin/tests/maintenance-runner.smoke.mjs",
    worker:"npm --prefix apps/admin run build:hosted -- --release",
    repository:"npm run check",
  };
  for(const suite of ["baseline","candidate"]){
    if(suite==="candidate"){
      // The Worker embeds source from HEAD, including new modules. Advance
      // only the disposable, offline repository before testing that bundle.
      pipe(JSON.stringify(proposal),["--network=none",image,"sh","-ec",
        "node scripts/apply-reviewed-proposal.mjs && git add -A && git -c user.name=Fixture -c user.email=fixture@invalid commit -qm candidate"]);
    }
    for(const [stage,command] of Object.entries(checks)){
      await progress(suite+"/"+stage);
      docker(...run,"--network=none",image,"sh","-ec",command);
    }
  }
  console.log("Released code and proposal passed repository checks.");
}finally{
  docker("volume","rm","-f",volume);
}
