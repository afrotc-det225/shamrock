import {createRemoteJWKSet,jwtVerify} from "jose";
import {deploymentTarget,publicationSafe,websiteOnly} from "./maintenance.mjs";
import {PanelError} from "../errors.mjs";
import {boundedJson} from "./http.mjs";

const repo="afrotc-det225/shamrock-staging-runner";
const primaryRepo="afrotc-det225/shamrock";
const issuer="https://token.actions.githubusercontent.com";
const keys=createRemoteJWKSet(new URL(issuer+"/.well-known/jwks"));
const audience="shamrock-staging-repository-tests";
const day=86400000;
const prefix="repository-test/";
const uuid=/^[0-9a-f-]{36}$/;
const sha=/^[a-f0-9]{40}$/;
export function runnerIdentity(claims){
  const primary=claims.repository_id==="1124974658" &&
    claims.workflow_ref===primaryRepo+"/.github/workflows/assistant.yml@refs/heads/main";
  const staging=claims.repository_id==="1473995318" &&
    claims.workflow_ref===repo+"/.github/workflows/check.yml@refs/heads/main";
  if(!(primary||staging) || claims.repository_owner_id!=="261806974" ||
     claims.ref!=="refs/heads/main" || !["schedule","workflow_dispatch"].includes(claims.event_name) ||
     !/^\d+$/.test(claims.run_id) || !/^\d+$/.test(claims.run_attempt))throw new Error("Unexpected runner");
  return (primary?"primary/":"")+claims.run_id+"/"+claims.run_attempt;
}
export async function runnerOperation(request,operation){
  try{
    const token=request.headers.get("authorization")?.match(/^Bearer ([\w.-]+)$/)?.[1];
    const {payload}=await jwtVerify(token,keys,{issuer,audience,algorithms:["RS256"]});
    const run=runnerIdentity(payload);
    if(operation==="claim"){
      const selected=new URL(request.url).searchParams.get("publish");
      if(selected && (!run.startsWith("primary/") || !uuid.test(selected)))throw Error();
      return {operation,run,selected};
    }
    if(operation==="progress"){
      const {stage}=await boundedJson(request,128);
      if(!validStage(stage))throw new Error();
      return {operation,run,stage};
    }
    const {id,passed,revision}=await boundedJson(request,256);
    if(!uuid.test(id) || typeof passed!=="boolean" || (revision!==undefined && !sha.test(revision)))throw Error();
    return {operation,run,id,passed,revision};
  }catch{throw new PanelError("FORBIDDEN","The test runner or its result could not be verified.",403);}
}
const validStage=stage=>typeof stage==="string" && /^(baseline|candidate)\/(repository|panel|browser|worker)$/.test(stage);
const native=job=>(job.patch.edits ?? [job.patch]).some(edit=>edit.path?.startsWith("apps/google-adapter/"));
const inFlight=["running","publishing","deploying","installing"];
const waiting=["queued","approved","deploy_requested","google_requested"];
function expired(job,now){
  return (inFlight.includes(job.state) && now-job.started>35*60000) ||
    (waiting.includes(job.state) && now-(job.approvedAt ?? job.at)>day);
}
function status(job,currentCommit){
  const info=job.primary ? {primary:true,automatic:job.automatic,target:job.target,
    ...(job.revision && {revision:job.revision})} : {};
  let state=job.state;
  if(["passed","approved","published","deploy_requested","google_requested","queued"].includes(state) && currentCommit){
    if(job.patch.commit!==currentCommit)state="outdated";
    else if(native(job) && !job.primary)state="native";
    else if(job.primary && !job.safe)state="private";
    else if(job.primary && !job.target)state="review";
    else if(job.production && !job.primary && state==="published" && !websiteOnly(job.patch.edits))state="review";
  }
  return {state,...info,...(job.stage && ["running","failed"].includes(state) && {stage:job.stage})};
}
const matching=(job,commit)=>job.primary ? !!commit && job.patch.commit===commit : !commit || job.patch.commit===commit;
const canRecord=job=>job.primary && job.state==="live" && job.tag && !job.recorded;
const currentRunner=(job,run)=>Boolean(job.primary)===run?.startsWith("primary/");
const deployState=job=>job.target==="google" && !job.googleInstalled?"google_requested":"deploy_requested";

export async function repositoryJob(storage,input,now){
  return storage.transaction(async tx=>{
    const {operation,id,run,currentCommit}=input;
    const save=j=>tx.put(prefix+j.id,j);
    if(["status","previous","preflight","googlePreflight"].includes(operation)){
      const job=await tx.get(prefix+id);
      if(!job || now-job.at>7*day || (operation==="status" && job.owner && job.owner!==input.owner))return null;
      if(operation==="preflight" || operation==="googlePreflight")
        return job.state===(operation==="preflight"?"deploying":"installing") && !expired(job,now) &&
          job.run===run && job.patch.commit===currentCommit;
      if(operation==="previous")return job.chat===input.chat && job.owner===input.owner &&
        job.patch?.commit===currentCommit && !expired(job,now) ? {state:job.state,patch:job.patch,...(job.stage && {stage:job.stage})} : null;
      return expired(job,now)?{state:"expired"}:status(job,currentCommit);
    }
    const records=await tx.list({prefix});
    const jobs=[];
    for(const [key,job] of records){
      if(now-job.at>7*day){await tx.delete(key);continue;}
      if(expired(job,now)){job.state="expired";await save(job);}
      jobs.push(job);
    }
    const current=jobs.filter(j=>matching(j,currentCommit));
    if(operation==="pending"){
      // No job identifier, request text, URL or command ever reaches the dispatcher.
      return {repository:current.some(j=>j.primary && ["queued","approved"].includes(j.state)) ||
          jobs.some(j=>canRecord(j) && (!j.recordAt || now-j.recordAt>10*60000)),
        website:current.some(j=>j.state==="deploy_requested") && !jobs.some(j=>j.state==="deploying"),
        google:current.some(j=>j.state==="google_requested") && !jobs.some(j=>j.state==="installing")};
    }
    if(operation==="progress"){
      const job=jobs.find(j=>j.state==="running" && j.run===run);
      if(!job || !validStage(input.stage))return null;
      job.stage=input.stage;
      await save(job);
      return {state:"running"};
    }
    if(operation==="create"){
      if(jobs.filter(j=>now-j.at<day).length>=20 || records.has(prefix+id))return null;
      const job={id,at:now,state:"queued",patch:input.patch,chat:input.chat,owner:input.owner,production:input.production===true};
      if(job.production && input.primary===true){
        job.primary=true;
        job.pullRequest=input.pullRequest===true;
        job.target=deploymentTarget(job.patch.edits);
        job.safe=publicationSafe(job.patch.edits);
        job.automatic=!!(job.target && job.safe && input.automatic===true && input.owner);
        if(!job.safe || !job.target)job.state=job.safe?"review":"private";
      }
      await save(job);return id;
    }
    if(operation==="claim"){
      const primary=run.startsWith("primary/");
      const eligible=current.filter(j=>currentRunner(j,run));
      const publishing=jobs.some(j=>j.state==="publishing");
      const job=eligible.find(j=>["running","publishing"].includes(j.state) && j.run===run)
        ?? eligible.find(j=>j.state==="approved" && !publishing && (!input.selected || j.id===input.selected))
        ?? (!input.selected && eligible.find(j=>j.state==="queued"));
      if(!job){
        if(!primary || input.selected)return null;
        const record=jobs.find(j=>canRecord(j) && (!j.recordAt || now-j.recordAt>10*60000));
        if(!record)return null;
        record.recordRun=run;record.recordAt=now;await save(record);
        return {id:record.id,operation:"record",revision:record.revision,tag:record.tag,version:record.version,base:record.patch.commit};
      }
      if(["queued","approved"].includes(job.state)){
        Object.assign(job,{run,state:job.state==="approved"?"publishing":"running",started:now});await save(job);
      }
      return {id:job.id,patch:job.patch,...(job.primary && {createdAt:job.at}),operation:job.state==="publishing"?(job.websiteRelease?"release":"publish"):"test"};
    }
    if(operation==="deployClaim" || operation==="googleClaim"){
      const google=operation==="googleClaim";
      if(jobs.some(j=>["deploying","installing"].includes(j.state)))return null;
      const job=current.find(j=>j.production && j.state===(google?"google_requested":"deploy_requested"));
      if(!job || (job.primary && (!job.safe || !sha.test(job.revision) || !job.target ||
         job.target!==deploymentTarget(job.patch.edits) || deployState(job)!==job.state)))return null;
      Object.assign(job,{run,state:google?"installing":"deploying",started:now});
      await save(job);
      return {id:job.id,run,patch:job.patch,...(job.primary && {primary:true,revision:job.revision,target:job.target})};
    }
    const job=jobs.find(j=>j.id===id);
    if(!job || (operation==="deploy" && job.pullRequest))return null;
    if(["release","approve","deploy","cancel"].includes(operation)){
      if(job.owner && job.owner!==input.owner)return null;
      if(operation==="cancel" && (waiting.includes(job.state) || (job.primary && job.state==="running")) && !job.googleInstalled){
        job.state="cancelled";await save(job);
      }
      if((operation==="deploy" && job.state==="published" && job.production) ||
         (operation==="release" && job.state==="passed" && !job.production) ||
         (operation==="approve" && job.state==="passed")){
        if(native(job) && !job.primary)return {state:"native"};
        if(!matching(job,currentCommit))return {state:"outdated"};
        if(job.primary && (!job.safe || !job.target))return status(job,currentCommit);
        if(job.production && !job.primary && job.state==="published" && !websiteOnly(job.patch.edits))return {state:"review"};
        job.websiteRelease=operation==="release";
        job.approvedAt=now;
        job.state=operation==="deploy"?deployState(job):"approved";await save(job);
      }
    }
    if(operation==="googleFinish" && job.state==="installing" && job.run===run){
      job.googleInstalled=!!(input.passed && input.revision===job.revision && matching(job,currentCommit));
      job.state=job.googleInstalled?"deploy_requested":"release_failed";await save(job);
    }
    if(operation==="deployFinish" && job.run===run && job.state==="deploying"){
      job.state=input.passed && currentCommit===input.revision && currentCommit!==job.patch.commit &&
        (!job.primary || job.revision===currentCommit) ? "live":"release_failed";
      if(job.primary && job.state==="live" && /^web-\d{4}\.\d{2}\.\d{2}-\d{6}$/.test(input.tag) && uuid.test(input.version)){
        job.tag=input.tag;job.version=input.version;
      }
      await save(job);
    }
    if(operation==="finish" && canRecord(job) && job.recordRun===run && input.passed){
      job.recorded=true;await save(job);
    }
    if(operation==="finish" && job.run===run && job.state==="publishing"){
      if(job.primary){
        if(!input.passed || !sha.test(input.revision) || input.revision===job.patch.commit)job.state="publish_failed";
        else{
          job.revision=input.revision;
          job.state=!matching(job,currentCommit)?"outdated":job.automatic && !job.pullRequest?deployState(job):"published";
          job.approvedAt=now;
        }
      }else job.state=input.passed?(job.websiteRelease?"live":"published"):(job.websiteRelease?"release_failed":"passed");
      await save(job);
    }else if(operation==="finish" && job.run===run && job.state==="running"){
      job.state=!input.passed?"failed":!matching(job,currentCommit)?"outdated":job.automatic?"approved":"passed";
      if(job.state==="approved")job.approvedAt=now;
      await save(job);
    }
    return status(job,currentCommit);
  });
}
export async function wakeRunner(env){
  if(!env.STAGING_RUNNER_DISPATCH)return "scheduled";
  try{
    const response=await fetch("https://api.github.com/repos/"+repo+"/actions/workflows/check.yml/dispatches",{
      method:"POST",redirect:"manual",signal:AbortSignal.timeout(10000),headers:{
        authorization:"Bearer "+env.STAGING_RUNNER_DISPATCH,"user-agent":"SHAMROCK-staging",
        "content-type":"application/json"},body:JSON.stringify({ref:"main"})});
    return response.ok ? "dispatched" : "scheduled (GitHub "+response.status+")";
  }catch{ return "scheduled (dispatch unavailable)"; }
}
