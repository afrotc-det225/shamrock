import {timingSafeEqual} from "node:crypto";
import {PanelError} from "../errors.mjs";
import {checkChatId} from "./chat-history.mjs";
import {boundedJson} from "./http.mjs";
import {wakeRunner} from "./repository-jobs.mjs";
import {isProductionSite,isUnifiedSite} from "./site.mjs";

export const isMaintainer=(env,user)=>Boolean(isUnifiedSite(env) && env.ASSISTANT_OWNER_SUB &&
  env.ASSISTANT_OWNER_SUB===user.google_sub);
const publisherEnabled=env=>isProductionSite(env) && /^[a-f0-9]{64}$/.test(env.WEBSITE_PUBLISHER_KEY ?? "");
const forbidden=()=>new PanelError("FORBIDDEN","Website changes require the configured SHAMROCK owner.",403);

export async function changeStatus(env,user,id,body,owner){
  if(!isMaintainer(env,user))throw forbidden();
  const production=isProductionSite(env),canDeploy=publisherEnabled(env);
  let operation="status";
  if(body){
    if(body.cancel===true)operation="cancel";
    else if(production && body.publishBranch===true)operation="approve";
    else if(production && canDeploy && body.deployProduction===true)operation="deploy";
    else if(!production && body.publishWebsite===true)operation="release";
    else throw new PanelError("INVALID_REQUEST","Review the change and confirm the intended action.");
  }
  const currentCommit=env.maintenanceSource?.commit;
  if(!currentCommit)throw forbidden();
  const result=await env.PANEL_DB.repositoryJob({operation,id:checkChatId(id),currentCommit,owner});
  if(body && result?.state==="approved")await wakeRunner(env);
  return {state:result?.state ?? "expired",production,canDeploy,...(result?.stage && {stage:result.stage})};
}

// This key only gives the separate publisher access to already approved
// production work. No repository, Cloudflare or model token crosses this API.
export async function publisherRequest(request,env,action){
  const token=request.headers.get("authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if(!publisherEnabled(env) || !token || !timingSafeEqual(Buffer.from(token),Buffer.from(env.WEBSITE_PUBLISHER_KEY)))throw forbidden();
  const currentCommit=env.maintenanceSource?.commit;
  if(!currentCommit)throw forbidden();
  if(action==="claim")return env.PANEL_DB.repositoryJob({operation:"deployClaim",run:crypto.randomUUID(),currentCommit});
  const {id,run,passed,revision}=await boundedJson(request,512);
  const job={id:checkChatId(id),run:checkChatId(run),currentCommit};
  if(action==="preflight")return env.PANEL_DB.repositoryJob({...job,operation:"preflight"});
  if(action!=="finish" || typeof passed!=="boolean" || (passed && !/^[a-f0-9]{40}$/.test(revision)))throw forbidden();
  return env.PANEL_DB.repositoryJob({...job,operation:"deployFinish",passed,revision});
}
