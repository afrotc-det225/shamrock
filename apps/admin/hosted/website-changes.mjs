import {timingSafeEqual} from "node:crypto";
import {PanelError} from "../errors.mjs";
import {checkChatId} from "./chat-history.mjs";
import {boundedJson} from "./http.mjs";
import {wakeRunner} from "./repository-jobs.mjs";
import {isProductionSite,isUnifiedSite} from "./site.mjs";

export function isMaintainer(env,user){
  if(!isUnifiedSite(env))return false;
  // Production may pin the verified school account already resolved by
  // session(). Never match on a client-provided address or a delegated view.
  const account=env.ASSISTANT_OWNER_PRINCIPAL;
  if(account)return !env.ASSISTANT_OWNER_SUB && isProductionSite(env) &&
    /^school\.[a-f0-9]{64}$/.test(account) && user.wingAccess===true &&
    Boolean(user.schoolEmail && user.google_sub) && user.principal_id===account &&
    [account,"google."+account.slice(7)].includes(user.bindingPrincipal);
  return Boolean(env.ASSISTANT_OWNER_SUB && env.ASSISTANT_OWNER_SUB===user.google_sub);
}
export const publisherEnabled=env=>isProductionSite(env) && /^[a-f0-9]{64}$/.test(env.WEBSITE_PUBLISHER_KEY ?? "");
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
  if(!production && body && result?.state==="approved")await wakeRunner(env);
  return {...result,state:result?.state ?? "expired",production,canDeploy};
}

// The owner setting is a ceiling. Read-only and draft wording in the
// current user message must never inherit a prior implementation request.
export function autoRequest(body){
  const message=body?.messages?.at(-1);
  if(body?.delivery!=="automatic" || message?.role!=="user" || typeof message.content!=="string")return false;
  const question=message.content.trim().replaceAll("’","'").replace(/\s+/g," ");
  if(/\b(?:draft|propos(?:al|e) only|review (?:it |this )?first|for (?:my )?review|before (?:you )?(?:publish|deploy|push|ship)\w*|do not|don't|never|not (?:yet|now|live|deploy|publish|push)|no (?:changes|deployment|publication|publishing|deploy|push|release)|without (?:publishing|deploying|pushing|shipping)|hold off|wait for (?:me|approval)|plan only|suggestions? only|dry run|ask (?:me )?first|only (?:show|test|plan)|(?:deploy|publish|release|ship) later)\b/i.test(question))return false;
  return /^(?:(?:can|could|would|will) you |please |go ahead and |i (?:want|need) you to |i(?:'d| would) like you to |also )*(?:add|build|change|clear|correct|create|deploy|edit|enable|extend|fix|implement|improve|make|move|publish|refactor|remove|rename|replace|restore|revise|ship|support|update|use)\b/i.test(question);
}

// Different keys for the wake signal, the Google custodian and the website
// publisher. None may create work, change its scope or grant approval.
export async function publisherRequest(request,env,action){
  const google=action.startsWith("google");
  const expected=action==="pending"?env.ASSISTANT_WAKE_KEY:google?env.ASSISTANT_GOOGLE_KEY:env.WEBSITE_PUBLISHER_KEY;
  const token=request.headers.get("authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if(!publisherEnabled(env) || !/^[a-f0-9]{64}$/.test(expected ?? "") || !token ||
    !timingSafeEqual(Buffer.from(token),Buffer.from(expected)))throw forbidden();
  const currentCommit=env.maintenanceSource?.commit;
  if(!currentCommit)throw forbidden();
  if(action==="pending")return env.PANEL_DB.repositoryJob({operation:"pending",currentCommit});
  if(action==="claim" || action==="googleClaim")
    return env.PANEL_DB.repositoryJob({operation:google?"googleClaim":"deployClaim",run:crypto.randomUUID(),currentCommit});
  const {id,run,passed,revision,tag,version}=await boundedJson(request,512);
  const job={id:checkChatId(id),run:checkChatId(run),currentCommit};
  if(action==="preflight" || action==="googlePreflight")return env.PANEL_DB.repositoryJob({...job,operation:action});
  if(!["finish","googleFinish"].includes(action) || typeof passed!=="boolean" || (passed && !/^[a-f0-9]{40}$/.test(revision)))throw forbidden();
  return env.PANEL_DB.repositoryJob({...job,operation:google?"googleFinish":"deployFinish",passed,revision,tag,version});
}
