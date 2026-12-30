// Trusted publisher code. Never import or run a proposal in the publisher process.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {readFileSync,realpathSync,statSync} from "node:fs";
import {createHash,randomUUID} from "node:crypto";
import {applyEdits,areaFor,deploymentTarget,publicationSafe} from "../apps/admin/hosted/maintenance.mjs";

export const hash=bytes=>createHash("sha256").update(bytes).digest("hex");
const command=(cwd,bin,args,input)=>execFileSync(bin,args,{
  cwd,input,timeout:600000,maxBuffer:96*1024*1024,stdio:["pipe","pipe","pipe"],
  env:{PATH:process.env.PATH,HOME:process.env.HOME,GIT_TERMINAL_PROMPT:"0"},
});

// Verify the entire tree against the privately approved patch. A branch
// name, a passing status, or even the right parent is insufficient.
export function verifyTree(cwd,revision,{commit,edits},target="website"){
  assert.match(commit,/^[0-9a-f]{40}$/);
  assert.match(revision,/^[0-9a-f]{40}$/);
  assert.ok(["website","google"].includes(target));
  assert.equal(deploymentTarget(edits),target);
  assert.ok(publicationSafe(edits));
  const git=(...args)=>command(cwd,"git",args).toString();
  assert.equal(git("show","-s","--format=%P",revision).trim(),commit);
  const files={};
  for(const {path} of edits){
    if(git("ls-tree",commit,"--",path)){
      assert.match(git("ls-tree",commit,"--",path),/^100644 blob /);
      files[areaFor(path)]=git("show",commit+":"+path);
    }
    assert.match(git("ls-tree",revision,"--",path),/^100644 blob /);
  }
  const outputs=applyEdits(edits,files);
  const paths=git("diff","--no-renames","--name-only","-z",commit,revision).split("\0").slice(0,-1);
  assert.deepEqual(paths.sort(),[...outputs.keys()].sort());
  for(const [path,content] of outputs)assert.equal(hash(command(cwd,"git",["show",revision+":"+path])),hash(content));
}

export function buildWebsite(directory,{id,patch,primary=false,revision:expected,target="website"}){
  assert.match(id,/^[0-9a-f-]{36}$/);
  const git=(...args)=>command(directory,"git",args);
  git("init","--bare","-q");
  git("fetch","--no-tags",primary?"https://github.com/afrotc-det225/shamrock.git":"https://github.com/afrotc-det225/shamrock-staging-runner.git",
    "refs/heads/proposals/"+id+":refs/heads/candidate");
  const revision=git("rev-parse","refs/heads/candidate").toString().trim();
  if(primary)assert.equal(revision,expected);
  verifyTree(directory,revision,patch,target);
  const docker=(...args)=>command(directory,"docker",args);
  const volume="shamrock-website-"+randomUUID(), client=volume+"-client";
  const limits=["--cap-drop=ALL","--security-opt=no-new-privileges","--pids-limit=256","--memory=2g","--cpus=2","-w","/work"];
  const flags=[...limits,"-v",volume+":/work"];
  const image="node:26-bookworm";
  docker("volume","create",volume);
  try{
    docker("volume","create",client);
    command(directory,"docker",["run","--rm","-i",...flags,image,"sh","-ec",
      "cat >/tmp/source.bundle && git clone -q -b candidate /tmp/source.bundle . && npm ci --ignore-scripts --no-audit && npm --prefix apps/admin ci --ignore-scripts --no-audit"],
      git("bundle","create","-","refs/heads/candidate"));
    // The client prerender executes proposed React code. Keep the Worker
    // build, its dependencies and the Git objects read-only in that container.
    docker("run","--rm","--network=none",...limits,"-v",volume+":/source:ro","-v",client+":/work",image,"sh","-ec",
      "cp -R /source/. . && npm --prefix apps/admin run build:domain && npm --prefix apps/admin run build");
    docker("run","--rm","--network=none",...flags,"-v",client+":/client:ro",image,"sh","-ec",
      'test "$(realpath /client/apps/admin/dist)" = /client/apps/admin/dist && '+
      'test -z "$(find /client/apps/admin/dist ! -type f ! -type d -print -quit)" && '+
      'cp -R /client/apps/admin/dist apps/admin/dist && npm --prefix apps/admin run build:hosted -- --release');
    const reader=docker("create","--network=none","-v",volume+":/work:ro",image,"true").toString().trim();
    try{
      for(const name of ["apps/admin/dist",".build/admin/hosted-worker.mjs",".build/admin/hosted-release.json"])
        docker("cp",reader+":/work/"+name,"./");
    }finally{docker("rm",reader);}
    return readBuild(directory,revision);
  }finally{docker("volume","rm","-f",volume,client);}
}

export function readBuild(directory,revision){
  const root=realpathSync(directory);
  function file(name,digest){
    const path=root+"/"+name;
    assert.equal(realpathSync(path),path);
    const stat=statSync(path);
    assert.ok(stat.isFile() && stat.size<12000000);
    const bytes=readFileSync(path);
    if(digest)assert.equal(hash(bytes),digest);
    return bytes;
  }
  const release=JSON.parse(file("hosted-release.json"));
  assert.equal(release.dirty,false);
  assert.equal(release.sourceCommit,revision);
  const assets=new Map();
  for(const [path,digest] of Object.entries(release.assets)){
    assert.match(path,/^\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*$/);
    assert.match(digest,/^[a-f0-9]{64}$/);
    assets.set(path,file("dist"+path,digest));
  }
  assert.match(release.workerSha256,/^[a-f0-9]{64}$/);
  assert.ok(assets.has("/_headers") && assets.has("/index.html"));
  return {revision,assets,worker:file("hosted-worker.mjs",release.workerSha256)};
}
