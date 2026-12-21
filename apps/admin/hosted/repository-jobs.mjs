import {createRemoteJWKSet,jwtVerify} from "jose";
import {websiteOnly} from "./maintenance.mjs";
import {PanelError} from "../errors.mjs";
import {boundedJson} from "./http.mjs";

const repo="afrotc-det225/shamrock-staging-runner";
const issuer="https://token.actions.githubusercontent.com";
const keys=createRemoteJWKSet(new URL(issuer+"/.well-known/jwks"));
const audience="shamrock-staging-repository-tests";
const day=86400000;
const prefix="repository-test/";
const uuid=/^[0-9a-f-]{36}$/;
export function runnerIdentity(claims){
  if(claims.repository_id!=="1473995318" || claims.repository_owner_id!=="261806974" ||
     claims.workflow_ref!==repo+"/.github/workflows/check.yml@refs/heads/main" ||
     claims.ref!=="refs/heads/main" || !["schedule","workflow_dispatch"].includes(claims.event_name) ||
     !/^\d+$/.test(claims.run_id) || !/^\d+$/.test(claims.run_attempt))throw new Error("Unexpected runner");
  return claims.run_id+"/"+claims.run_attempt;
}
export async function runnerOperation(request,operation){
  try{
    const token=request.headers.get("authorization")?.match(/^Bearer ([\w.-]+)$/)?.[1];
    const {payload}=await jwtVerify(token,keys,{issuer,audience,algorithms:["RS256"]});
    const run=runnerIdentity(payload);
    if(operation==="claim")return {operation,run};
    if(operation==="progress"){
      const {stage}=await boundedJson(request,128);
      if(!validStage(stage))throw new Error();
      return {operation,run,stage};
    }
    const {id,passed}=await boundedJson(request,256);
    if(!uuid.test(id) || typeof passed!=="boolean")throw new Error();
    return {operation,run,id,passed};
  }catch{throw new PanelError("FORBIDDEN","The test runner or its result could not be verified.",403);}
}
const validStage=stage=>typeof stage==="string" && /^(baseline|candidate)\/(repository|panel|browser|worker)$/.test(stage);
const native=job=>(job.patch.edits ?? [job.patch]).some(edit=>edit.path?.startsWith("apps/google-adapter/"));
function expired(job,now){
  return (["running","publishing","deploying"].includes(job.state) && now-job.started>35*60000) ||
    (job.state==="queued" && now-job.at>day) ||
    (["approved","deploy_requested"].includes(job.state) && now-job.approvedAt>day);
}

export async function repositoryJob(storage,input,now){
  return storage.transaction(async tx=>{
    const {operation,id,run,currentCommit}=input;
    if(["status","previous","preflight"].includes(operation)){
      const job=await tx.get(prefix+id);
      if(!job || now-job.at>7*day || (operation==="status" && job.owner && job.owner!==input.owner))return null;
      if(operation==="preflight")return job.state==="deploying" && !expired(job,now) &&
        job.run===run && job.patch.commit===currentCommit;
      if(operation==="previous")return job.chat===input.chat && job.owner===input.owner &&
        job.patch?.commit===currentCommit && !expired(job,now) ? {state:job.state,patch:job.patch,...(job.stage && {stage:job.stage})} : null;
      if(expired(job,now))return {state:"expired"};
      if(["passed","approved","published","deploy_requested"].includes(job.state) && currentCommit){
        if(native(job))return {state:"native"};
        if(job.patch.commit!==currentCommit)return {state:"outdated"};
        if(job.production && job.state==="published" && !websiteOnly(job.patch.edits))return {state:"review"};
      }
      return {state:job.state,...(job.stage && ["running","failed"].includes(job.state) && {stage:job.stage})};
    }
    const records=await tx.list({prefix});
    const jobs=[];
    for(const [key,job] of records){
      if(now-job.at>7*day){await tx.delete(key);continue;}
      if(expired(job,now)){job.state="expired";await tx.put(key,job);}
      jobs.push(job);
    }
    if(operation==="progress"){
      const job=jobs.find(j=>j.state==="running" && j.run===run);
      if(!job || !validStage(input.stage))return null;
      job.stage=input.stage;
      await tx.put(prefix+job.id,job);
      return {state:"running"};
    }
    if(operation==="create"){
      if(jobs.filter(j=>now-j.at<day).length>=20 || records.has(prefix+id))return null;
      const job={id,at:now,state:"queued",patch:input.patch,chat:input.chat,owner:input.owner,production:input.production===true};
      await tx.put(prefix+id,job);return id;
    }
    if(operation==="claim"){
      const publishing=jobs.some(j=>j.state==="publishing");
      const job=jobs.find(j=>["running","publishing"].includes(j.state) && j.run===run)
        ?? jobs.find(j=>j.state==="queued" || (j.state==="approved" && !publishing && (!currentCommit || j.patch.commit===currentCommit)));
      if(!job)return null;
      if(["queued","approved"].includes(job.state)){
        Object.assign(job,{run,state:job.state==="approved"?"publishing":"running",started:now});await tx.put(prefix+job.id,job);
      }
      return {id:job.id,patch:job.patch,operation:job.state==="publishing"?(job.websiteRelease?"release":"publish"):"test"};
    }
    // The GitHub runner can publish approved source but cannot claim or
    // finish a production deployment. Only one independent publisher at a time.
    if(operation==="deployClaim"){
      if(jobs.some(j=>j.state==="deploying"))return null;
      const job=jobs.find(j=>j.production && j.state==="deploy_requested" && j.patch.commit===currentCommit);
      if(!job)return null;
      Object.assign(job,{run,state:"deploying",started:now});
      await tx.put(prefix+job.id,job);
      return {id:job.id,run,patch:job.patch};
    }
    const job=jobs.find(j=>j.id===id);
    if(!job)return null;
    if(["release","approve","deploy","cancel"].includes(operation)){
      if(job.owner && job.owner!==input.owner)return null;
      if(operation==="cancel" && ["queued","approved","deploy_requested"].includes(job.state)){
        job.state="cancelled";
        await tx.put(prefix+id,job);
      }
      if((operation==="deploy" && job.state==="published" && job.production) ||
         (operation==="release" && job.state==="passed" && !job.production) ||
         (operation==="approve" && job.state==="passed")){
        if(native(job))return {state:"native"};
        if(job.patch.commit!==currentCommit)return {state:"outdated"};
        if(job.production && job.state==="published" && !websiteOnly(job.patch.edits))return {state:"review"};
        job.websiteRelease=operation==="release";
        job.approvedAt=now;
        job.state=operation==="deploy"?"deploy_requested":"approved";
        await tx.put(prefix+id,job);
      }
    }
    if(operation==="deployFinish" && job.run===run && job.state==="deploying"){
      job.state=input.passed && currentCommit===input.revision && currentCommit!==job.patch.commit ? "live":"release_failed";
      await tx.put(prefix+id,job);
    }
    if(operation==="finish" && job.run===run && job.state==="publishing"){
      job.state=input.passed?(job.websiteRelease?"live":"published"):(job.websiteRelease?"release_failed":"passed");await tx.put(prefix+id,job);
    }else if(operation==="finish" && job.run===run && job.state==="running"){
      job.state=input.passed?"passed":"failed";await tx.put(prefix+id,job);
    }
    if(job.production && job.state==="published" && !websiteOnly(job.patch.edits))return {state:"review"};
    return {state:job.state};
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
