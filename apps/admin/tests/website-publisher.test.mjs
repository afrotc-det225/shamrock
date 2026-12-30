import assert from "node:assert/strict";
import test from "node:test";
import {execFileSync} from "node:child_process";
import {mkdirSync,mkdtempSync,rmSync,writeFileSync,readFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {publicChallenges,publishWebsite,verifyWebsite} from "../../../scripts/publish-assistant-website.mjs";
import {verifyTree} from "../../../scripts/assistant-website-build.mjs";
import {websiteOnly} from "../hosted/maintenance.mjs";

test("runner applies new and repeated file edits, and the publisher rejects unrelated branch changes",t=>{
  const cwd=mkdtempSync(join(tmpdir(),"shamrock-branch-check-"));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const git=(...args)=>execFileSync("git",["-c","user.name=Fixture","-c","user.email=fixture@invalid",
    "-c","commit.gpgSign=false",...args],{cwd,encoding:"utf8"}).trim();
  const path="apps/admin/src/style.css",created="apps/admin/src/Badge.jsx";
  mkdirSync(join(cwd,"apps/admin/src"),{recursive:true});
  git("init","-q");
  writeFileSync(join(cwd,path),".title { color: red; }");
  git("add",".");git("commit","-qm","Base");
  const edit=(path,before,after)=>({area:path,path,before,after});
  const patch={commit:git("rev-parse","HEAD"),edits:[
    edit(path,"red","green"),edit(path,".title",".badge"),edit(created,"","export function Badge(){return <p>Wing</p>}"),
  ]};
  const script=fileURLToPath(new URL("../../../scripts/apply-reviewed-proposal.mjs",import.meta.url));
  execFileSync(process.execPath,[script],{cwd,input:JSON.stringify(patch),env:{...process.env,GITHUB_ACTIONS:"true"}});
  assert.equal(readFileSync(join(cwd,path),"utf8"),".badge { color: green; }");
  git("add","--update");git("commit","-qm","Candidate");
  verifyTree(cwd,git("rev-parse","HEAD"),patch);
  writeFileSync(join(cwd,"extra.txt"),"unreviewed");
  git("add",".");git("commit","--amend","-qm","Extra");
  assert.throws(()=>verifyTree(cwd,git("rev-parse","HEAD"),patch));
  for(const extra of [
    "apps/admin/hosted/worker.mjs","apps/google-adapter/src/index.ts"])
    assert.equal(websiteOnly([...patch.edits,edit(extra,"a","b")]),false);
});

const assets=new Map([["/_headers",Buffer.from("headers")],["/index.html",Buffer.from("<body>Home</body>")],["/assets/main-123.css",Buffer.from("CSS")],
  ["/assets/main-123.js",Buffer.from("JS")],["/workspace-start/leadership/overview/index.html",Buffer.from("Overview")]]);
const revision="b".repeat(40);
function fixture(){
  const bindings=[["ENVIRONMENT","production"],["APP_ORIGIN","https://shamrock.det225.workers.dev"],["GENERATION","2"],
    ["BACKEND_SERVICE_NAME","shamrock"]].map(([name,text])=>({name,text,type:"plain_text"}));
  bindings.push({name:"DB",id:"database",type:"d1"},{name:"ASSETS",type:"assets"});
  const resources={bindings,script_runtime:{compatibility_date:"2026-11-16",compatibility_flags:["nodejs_compat"],assets:{raw_headers:"headers"}}};
  const versions=id=>[{version_id:id,percentage:100}];
  let current=versions("base");
  const published=[];
  async function api(path,body,auth){
    if(path.endsWith("/deployments")){
      if(!body)return {deployments:[{versions:current}]};
      current=body.versions;published.push(current.length===2?"canary":current[0].version_id);return {};
    }
    if(path.endsWith("/versions"))return {items:[{id:"base"}]};
    if(path.endsWith("/assets-upload-session")){
      assert.equal(Object.keys(body.manifest).length,4);
      return {jwt:"session",buckets:[Object.values(body.manifest).map(v=>v.hash)]};
    }
    if(path.endsWith("/assets/upload?base64=true")){
      assert.equal(auth,"session");assert.equal([...body.keys()].length,4);
      return {jwt:"completion"};
    }
    if(path.endsWith("/versions?bindings_inherit=strict")){
      const metadata=JSON.parse(await body.get("metadata").text());
      assert.equal(metadata.assets.jwt,"completion");
      assert.equal(metadata.annotations["workers/commit_sha"],revision);
      assert.match(metadata.annotations["workers/tag"],/^web-\d{4}\.\d{2}\.\d{2}-\d{6}$/);
      assert.deepEqual(metadata.bindings,bindings.map(b=>({name:b.name,type:b.type==="assets"?"assets":"inherit"})));
      return {id:"candidate"};
    }
    assert.match(path,/versions\/(base|candidate)$/);
    return {resources};
  }
  return {api,preflight:async()=>true,database:"database",build:()=>({worker:Buffer.from("fixture"),assets,revision}),
    verify:async()=>{},pause:async()=>{},published,replace:()=>{current=versions("other");}};
}

test("publication requires a fresh lease, same target and verified release, with guarded rollback",async()=>{
  const happy=fixture();
  assert.equal(await publishWebsite(happy),revision);
  assert.deepEqual(happy.published,["canary","candidate"]);
  const badCanary=fixture();
  await assert.rejects(publishWebsite({...badCanary,verify:async()=>{throw Error("Canary failed");}}));
  assert.deepEqual(badCanary.published,["canary","base"]);
  for(const failure of [{database:"wrong"},{preflight:async()=>false}]){
    const stale=fixture();
    await assert.rejects(publishWebsite({...stale,...failure}));
    assert.deepEqual(stale.published,[]);
  }
  for(const replaced of [true,false]){
    const failed=fixture();
    await assert.rejects(publishWebsite({...failed,verify:async(_assets,_send,canary)=>{
      if(canary)return;
      if(replaced)failed.replace();
      throw Error("failed verification");
    }}));
    assert.deepEqual(failed.published,replaced ? ["canary","candidate"] : ["canary","candidate","base"]);
  }
});
test("a delayed version and traffic readback never repeat the upload or deployment",async()=>{
  const f=fixture();
  let uploads=0,reads=0,delays=0,stale;
  const api=async(path,body,auth)=>{
    if(path.includes("?bindings_inherit"))uploads++;
    if(path.endsWith("/versions/candidate") && !reads++)throw Object.assign(Error(),{status:404});
    if(path.endsWith("/deployments")){
      if(body)stale=await f.api(path);
      else if(stale){const prior=stale;stale=null;return prior;}
    }
    return f.api(path,body,auth);
  };
  assert.equal(await publishWebsite({...f,api,pause:async()=>{delays++;}}),revision);
  assert.equal(uploads,1);
  assert.equal(delays,3);
  assert.deepEqual(f.published,["canary","candidate"]);
});

test("a missing or inaccessible upload never changes traffic",async()=>{
  for(const status of [404,403]){
    const f=fixture();
    let reads=0;
    const api=async(path,...args)=>{
      if(path.endsWith("/versions/candidate")){reads++;throw Object.assign(Error(),{status});}
      return f.api(path,...args);
    };
    await assert.rejects(publishWebsite({...f,api}),{status});
    assert.equal(reads,status===404?8:1);
    assert.deepEqual(f.published,[]);
  }
});

test("both website hosts must serve matching assets and deny anonymous record reads",async()=>{
  const seen=new Set();
  const send=async url=>{
    const {origin,pathname}=new URL(url);
    seen.add(origin);
    if(pathname==="/health")return Response.json({controlStore:{ready:true}});
    if(pathname==="/api/state")return new Response(null,{status:401});
    return new Response(assets.get(pathname==="/"?"/index.html":pathname));
  };
  await verifyWebsite(assets,send);
  assert.equal(seen.size,2);
  await assert.rejects(verifyWebsite(assets,async url=>url.endsWith(".js")?new Response("old"):send(url)));
});

test("only the custom hostname may append Cloudflare JavaScript Detections to the exact page",async()=>{
  const script="<script>(function(){window.__CF$cv$params={};let src='/cdn-cgi/challenge-platform/scripts/jsd/main.js';})();</script>";
  const check=(extra,home="Home",canonical=false,policy="")=>verifyWebsite(assets,async url=>{
    const {hostname,pathname}=new URL(url);
    if(pathname==="/health")return Response.json({controlStore:{ready:true}});
    if(pathname==="/api/state")return new Response(null,{status:401});
    if(pathname==="/" && (canonical || hostname==="shamrock.afrotc.org"))
      return new Response("<body>"+home+extra+"</body>",{headers:{"content-security-policy":policy}});
    return new Response(assets.get(pathname==="/"?"/index.html":pathname));
  });
  await check(script);
  const nonce="ab".repeat(16), policy=`default-src 'self'; script-src 'self' 'nonce-${nonce}'; base-uri 'none'`;
  const signed=script.replace("<script>",`<script nonce="${nonce}">`);
  await check(signed,"Home",false,policy);
  await assert.rejects(check(signed));
  await assert.rejects(check(script,"Home",false,policy));
  await assert.rejects(check(signed,"Home",false,policy.replace(nonce,"cd".repeat(16))));
  await assert.rejects(check(signed,"Changed",false,policy));
  await assert.rejects(check(signed,"Home",true,policy));
  await assert.rejects(check(signed+signed,"Home",false,policy));
  await assert.rejects(check(script,"Changed"));
  await assert.rejects(check(script,"Home",true));
  await assert.rejects(check(script+script));
  await assert.rejects(check("<script>unexpected()</script>"));
});

test("only pre-existing Cloudflare challenges on public non-asset routes are reported separately",async()=>{
  const challenge=()=>new Response("challenge",{status:403,headers:{"cf-mitigated":"challenge","content-type":"text/html; charset=UTF-8"}});
  const send=async url=>{
    const {hostname,pathname}=new URL(url);
    if(hostname==="shamrock.afrotc.org" && !pathname.startsWith("/assets/"))return challenge();
    if(pathname==="/health")return Response.json({controlStore:{ready:true}});
    if(pathname==="/api/state")return new Response(null,{status:401});
    return new Response(assets.get(pathname==="/"?"/index.html":pathname));
  };
  const challenges=await publicChallenges(send),reported=[];
  assert.equal(challenges.size,3);
  await verifyWebsite(assets,send,undefined,{challenges,report:item=>reported.push(item)});
  assert.equal(reported.length,3);
  await assert.rejects(verifyWebsite(assets,send));
  await assert.rejects(publicChallenges(async()=>new Response(null,{status:403})));
  for(const [url,fail] of [
    ["https://shamrock.det225.workers.dev/",challenge],
    ["https://shamrock.afrotc.org/assets/main-123.js",challenge],
    ["https://shamrock.afrotc.org/assets/main-123.css",()=>new Response("stale")],
    ["https://shamrock.afrotc.org/",()=>new Response(null,{status:403})],
    ["https://shamrock.afrotc.org/health",()=>Response.json({controlStore:{ready:false}})],
    ["https://shamrock.afrotc.org/api/state?profile=attendance",()=>new Response("records")],
  ])await assert.rejects(verifyWebsite(assets,addr=>addr===url?fail():send(addr),undefined,{challenges}));
});
