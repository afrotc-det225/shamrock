// The production publisher cannot write to this repository. Accept a receipt
// only from its successful protected-main job, never from a pull request.
import {execFileSync} from "node:child_process";
import assert from "node:assert/strict";

const project = "afrotc-det225/shamrock";
const publisher = project+"-staging-runner";
const gh = (...args) => execFileSync("gh",args,{encoding:"utf8"}).trim();
const git = (...args) => execFileSync("git",args,{encoding:"utf8"}).trim();
const read = async path => {
  const url = "https://api.github.com/repos/"+publisher+"/actions/"+path;
  const response=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(20000)});
  assert.equal(response.status,200);
  return response.json();
};

export function verifiedReceipt(run, jobs){
  if (run.conclusion!=="success" || run.head_branch!=="main" || run.head_repository?.full_name!==publisher ||
      run.path!==".github/workflows/main.yml" || !["schedule","workflow_dispatch"].includes(run.event)) return;
  for (const job of jobs){
    const match=/^Verified ([a-f0-9]{40}) (web-\d{4}\.\d{2}\.\d{2}-\d{6}) ([a-f0-9-]{36})$/.exec(job.name);
    if (match && job.conclusion==="success" && job.run_id===run.id && job.head_sha===run.head_sha){
      return {revision:match[1],tag:match[2],version:match[3],time:job.completed_at};
    }
  }
}

async function record(){
  assert.equal(process.env.GITHUB_REPOSITORY,project);
  assert.equal(process.env.GITHUB_REF,"refs/heads/main");
  const {workflow_runs:runs}=await read("workflows/main.yml/runs?branch=main&status=success&per_page=30");
  const releases=new Set(JSON.parse(gh("release","list","--repo",project,"--limit","100","--json","tagName")).map(r=>r.tagName));
  let recorded=0;
  // A no-op poll has a skipped publish job. Read only runs since our last receipt.
  const pending=[];
  for(const run of runs){
    const {jobs}=await read("runs/"+run.id+"/jobs");
    const receipt=verifiedReceipt(run,jobs);
    if(!receipt)continue;
    if(releases.has(receipt.tag))break;
    pending.push({...receipt,id:run.id});
  }
  for(const {revision,tag,version,time,id} of pending.reverse()){
    git("merge-base","--is-ancestor",revision,"origin/main");
    if(!git("tag","--list",tag)){
      git("-c","user.name=SHAMROCK releases","-c","user.email=github-actions[bot]@users.noreply.github.com",
        "tag","-a",tag,revision,"-m","SHAMROCK production website release","-m",
        "Worker: shamrock\nCloudflare version: "+version+"\nVerified at 100%: "+time+"\nVerification: https://github.com/"+publisher+"/actions/runs/"+id);
      git("push","origin","refs/tags/"+tag);
    }
    assert.equal(git("rev-parse",tag+"^{commit}"),revision);
    gh("release","create",tag,"--repo",project,"--verify-tag","--title","SHAMROCK website "+tag.slice(4),
      "--notes","Verified at 100% traffic. [Deployment checks](https://github.com/"+publisher+"/actions/runs/"+id+").",
      "--generate-notes");
    recorded++;
  }
  console.log("Recorded",recorded,"verified website releases.");
}

if(import.meta.main)await record();
