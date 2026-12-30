// Run from an independently reviewed checkout on a trusted deployment host.
// No credential is supplied to Git, Docker, a browser, or the coding model.
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {isDeepStrictEqual} from "node:util";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {setTimeout as wait} from "node:timers/promises";
import {publicOrigin,upstreamOrigin} from "../apps/hostname-proxy/protocol.mjs";
import {buildWebsite,hash} from "./assistant-website-build.mjs";

const media={html:"text/html",css:"text/css",js:"application/javascript",svg:"image/svg+xml",
  png:"image/png",woff:"font/woff",woff2:"font/woff2"};
const sorted=bindings=>[...bindings].sort((a,b)=>a.name.localeCompare(b.name));
const requestOptions={redirect:"error",cache:"no-store"};
export async function uploadAssets(api,assets){
  const manifest={},content=new Map();
  for(const [path,bytes] of assets){
    if(path==="/_headers")continue;
    const digest=hash(bytes).slice(0,32);
    const type=media[path.split(".").pop()];
    assert.ok(type && !path.startsWith("/_"));
    manifest[path]={hash:digest,size:bytes.length};
    content.set(digest,new Blob([bytes.toString("base64")],{type}));
  }
  const session=await api("/scripts/shamrock/assets-upload-session",{manifest});
  let jwt=session.jwt;
  for(const bucket of session.buckets ?? []){
    const form=new FormData();
    for(const digest of bucket){
      assert.ok(content.has(digest));
      form.append(digest,content.get(digest),digest);
    }
    const uploaded=await api("/assets/upload?base64=true",form,session.jwt);
    if(uploaded?.jwt)jwt=uploaded.jwt;
  }
  assert.ok(jwt);
  return jwt;
}

// Cloudflare can append JavaScript Detections immediately before </body>
// on the custom domain. Match its nonce to the response policy, never to
// an arbitrary value from the markup. All other bytes must match the build.
function matchesHome(actual,expected,origin,policy){
  if(hash(actual)===hash(expected))return true;
  if(origin!==publicOrigin)return false;
  const end=expected.lastIndexOf("</body>");
  if(end<0 || actual.length<=expected.length || actual.length>expected.length+4096)return false;
  const insertionEnd=end+actual.length-expected.length;
  if(!actual.subarray(0,end).equals(expected.subarray(0,end)) ||
     !actual.subarray(insertionEnd).equals(expected.subarray(end)))return false;
  const added=actual.subarray(end,insertionEnd).toString();
  const nonce=policy?.match(/(?:^|;\s*)script-src 'self' 'nonce-([a-f0-9]{32})'(?=;|$)/)?.[1];
  if(!nonce && policy?.includes("'nonce-"))return false;
  // Older releases have no nonce. Keep their rollback checks working.
  const tags=nonce ? [`<script nonce="${nonce}">`,`<script nonce='${nonce}'>`] : ["<script>"];
  return tags.some(tag=>added.startsWith(tag+"(function(){")) && added.endsWith("})();</script>") &&
    !added.slice(8,-9).includes("<") && added.includes("window.__CF$cv$params=") &&
    added.includes("/cdn-cgi/challenge-platform/scripts/jsd/main.js") && !added.includes("://");
}

const protectedRead="/api/state?profile=attendance";
const edgeChallenge=response=>response.status===403 &&
  response.headers.get("cf-mitigated")==="challenge" &&
  response.headers.get("content-type")?.split(";")[0].trim()==="text/html";

// The public domain can challenge GitHub-hosted requests before they reach
// the Worker. Record only paths already challenged on the previous release.
// A new challenge, an ordinary 403 or a challenged asset still fails closed.
export async function publicChallenges(send=fetch){
  const paths=new Set();
  for(const path of ["/","/health",protectedRead]){
    const res=await send(publicOrigin+path,{...requestOptions,signal:AbortSignal.timeout(12000)});
    if(edgeChallenge(res))paths.add(path);
    else {
      assert.equal(res.status,path===protectedRead ? 401 : 200);
      if(path==="/health")assert.equal((await res.json()).controlStore?.ready,true);
    }
    if(!res.bodyUsed)await res.body?.cancel();
  }
  return paths;
}

export async function verifyWebsite(assets,send=fetch,canary,{challenges=new Set(),report=()=>{}}={}){
  const client=[...assets.keys()].find(key=>/^\/assets\/main-[\w-]+\.js$/.test(key));
  const style=[...assets.keys()].find(key=>/^\/assets\/main-[\w-]+\.css$/.test(key));
  assert.ok(client && style);
  for(const origin of canary ? [upstreamOrigin] : [upstreamOrigin,publicOrigin]){
    const headers=canary ? {"Cloudflare-Workers-Version-Overrides":'shamrock="'+canary+'"'} : {};
    const read=path=>send(origin+path,{...requestOptions,headers,signal:AbortSignal.timeout(12000)});
    const challenged=(path,res)=>{
      if(origin!==publicOrigin || !challenges.has(path) || !edgeChallenge(res))return false;
      report("Cloudflare still challenges the runner at "+path+". Confirm this public route in a browser.");
      return true;
    };
    for(const path of ["/",client,style]){
      const result=await read(path);
      if(path==="/" && challenged(path,result))continue;
      assert.equal(result.status,200);
      const actual=Buffer.from(await result.arrayBuffer());
      if(path==="/")assert.ok(matchesHome(actual,assets.get("/index.html"),origin,result.headers.get("content-security-policy")),"Unexpected home page");
      else assert.equal(hash(actual),hash(assets.get(path)));
    }
    const health=await read("/health");
    if(!challenged("/health",health)){
      assert.equal(health.status,200);
      assert.equal((await health.json()).controlStore?.ready,true);
    }
    const denied=await read(protectedRead);
    if(!challenged(protectedRead,denied))assert.equal(denied.status,401);
  }
}

export function releaseTag(date=new Date()){
  return "web-"+date.toISOString().slice(0,19).replaceAll("-",".").replace("T","-").replaceAll(":","");
}

export async function publishWebsite({api,build,preflight,database,verify=verifyWebsite,label="SHAMROCK Assistant website",pause=wait,report=()=>{},receipt=()=>{}}){
  const panel=(suffix,body)=>api("/scripts/shamrock"+suffix,body);
  const active=async()=>(await panel("/deployments")).deployments[0].versions;
  const deploy=versions=>panel("/deployments",{strategy:"percentage",versions});
  const before=await active();
  assert.ok(before.length===1 && before[0].percentage===100);
  const base=before[0].version_id;
  const {bindings,script_runtime:runtime}=(await panel("/versions/"+base)).resources;
  const byName=Object.fromEntries(bindings.map(item=>[item.name,item]));
  assert.ok(database && byName.DB?.id===database && byName.GENERATION?.text==="2" &&
    byName.ENVIRONMENT?.text==="production" && byName.APP_ORIGIN?.text===upstreamOrigin &&
    byName.BACKEND_SERVICE_NAME?.text==="shamrock" && !byName.STAGING_DATASET && !byName.REHEARSAL_DB);
  assert.equal(await preflight(),true);
  report("Verifying branch and building website");
  const {revision,worker,assets}=build();
  const config=runtime.assets;
  assert.equal(assets.get("/_headers").toString(),config.raw_headers);
  report("Uploading verified assets and Worker version");
  const jwt=await uploadAssets(api,assets);
  const metadata={
    main_module:"worker.mjs",compatibility_date:runtime.compatibility_date,compatibility_flags:runtime.compatibility_flags,
    bindings:bindings.map(({name,type})=>({name,type:type==="assets"?"assets":"inherit"})),
    assets:{jwt,config:{html_handling:config.html_handling,not_found_handling:config.not_found_handling,
      _headers:config.raw_headers,run_worker_first:config.raw_run_worker_first}},
    annotations:{"workers/message":label+" "+revision,"workers/commit_sha":revision,"workers/tag":releaseTag()},
  };
  const form=new FormData();
  form.append("metadata",new Blob([JSON.stringify(metadata)],{type:"application/json"}));
  form.append("worker.mjs",new Blob([worker],{type:"application/javascript+module"}),"worker.mjs");
  assert.equal((await panel("/versions")).items[0].id,base);
  const {id}=await panel("/versions?bindings_inherit=strict",form);
  assert.ok(id && id!==base);
  // The upload can succeed before the version is visible to reads. Retry
  // that read only, never the upload or a change to the traffic split.
  let next;
  for(let attempt=1;attempt<=8;attempt++){
    try{next=(await panel("/versions/"+id)).resources;break;}
    catch(error){if(error.status!==404 || attempt===8)throw error;await pause(2000);}
  }
  assert.deepEqual(sorted(next.bindings),sorted(bindings));
  assert.deepEqual(next.script_runtime,runtime);
  assert.equal(await preflight(),true);
  assert.deepEqual(await active(),before);
  const target=[{version_id:id,percentage:100}];
  const canary=[...before,{version_id:id,percentage:0}];
  async function confirmTraffic(expected,previous){
    for(let attempt=1;;attempt++){
      const serving=await active();
      if(isDeepStrictEqual(serving,expected))return;
      // Only the immediately preceding traffic split can be a stale read.
      if(attempt>=8 || !isDeepStrictEqual(serving,previous))throw Error("Unexpected active versions");
      await pause(2000);
    }
  }
  async function check(candidate){
    for(let attempt=1;attempt<=6;attempt++){
      try{await verify(assets,fetch,candidate);return;}
      catch(error){if(attempt===6)throw error;await pause(4000);}
    }
  }
  try{
    report("Checking the candidate before switching traffic");
    await deploy(canary);
    await confirmTraffic(canary,before);
    await check(id);
    assert.equal(await preflight(),true);
    assert.deepEqual(await active(),canary);
    report("Switching traffic and verifying both website addresses");
    await deploy(target);
    await confirmTraffic(target,canary);
    await check();
    assert.deepEqual(await active(),target);
    receipt({version:id,tag:metadata.annotations["workers/tag"]});
    return revision;
  }catch(error){
    const serving=await active();
    if((serving.length===1 && serving[0].version_id===id && serving[0].percentage===100) ||
       (serving.length===2 && serving.some(v=>v.version_id===id && v.percentage===0) &&
        serving.some(v=>v.version_id===base && v.percentage===100))){
      await deploy(before);
      await confirmTraffic(before,serving);
    }
    throw error;
  }
}

async function run(){
  const {WEBSITE_PUBLISHER_KEY:key,CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:token,SHAMROCK_PRODUCTION_DATABASE_ID:database}=process.env;
  assert.ok(/^[a-f0-9]{64}$/.test(key) && /^[a-f0-9]{32}$/.test(account) && token && database);
  const control=async(action,body={})=>{
    const res=await fetch(upstreamOrigin+"/api/website-publisher/"+action,{...requestOptions,
      method:"POST",signal:AbortSignal.timeout(20000),headers:{authorization:"Bearer "+key,"content-type":"application/json"},body:JSON.stringify(body)});
    assert.ok(res.ok);
    return res.json();
  };
  const api=async(path,body,auth=token)=>{
    const headers={authorization:"Bearer "+auth};
    if(body && !(body instanceof FormData)){body=JSON.stringify(body);headers["content-type"]="application/json";}
    const res=await fetch("https://api.cloudflare.com/client/v4/accounts/"+account+"/workers"+path,
      {...requestOptions,signal:AbortSignal.timeout(60000),headers,method:body?"POST":"GET",body});
    const data=await res.json();
    if(!res.ok || !data.success)throw Object.assign(Error("Cloudflare request failed"),{status:res.status});
    return data.result;
  };
  const job=await control("claim");
  if(!job)return;
  const lease={id:job.id,run:job.run};
  const directory=mkdtempSync(join(tmpdir(),"shamrock-website-"));
  let revision,release;
  try{
    const challenges=await publicChallenges();
    const verify=(assets,send,canary)=>verifyWebsite(assets,send,canary,{challenges,report:console.log});
    revision=await publishWebsite({api,database,verify,report:console.log,receipt:value=>{release=value;},
      preflight:()=>control("preflight",lease),build:()=>buildWebsite(directory,job)});
  }finally{
    rmSync(directory,{recursive:true,force:true});
    const result=await control("finish",{...lease,passed:Boolean(revision),revision,...release});
    assert.equal(result?.state,revision?"live":"release_failed");
  }
  console.log("Verified SHAMROCK website release",revision);
}

if(import.meta.main){
  process.umask(0o077);
  run().catch(()=>{
    console.error("Website publication could not be confirmed. Check the active version and job before retrying.");
    process.exitCode=1;
  });
}
