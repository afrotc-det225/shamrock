import {PanelError} from "../errors.mjs";
import {validateDraft} from "../semester-draft.mjs";

// The installation-scoped Durable Object serializes the revision check and
// replacement in one synchronous transaction. Nothing reaches a transition queue.
export function semesterDraftStore(kv,{termId,operation,revision,draft,actor},now=Date.now()) {
  const key="semester-draft:v1";
  const saved=kv.get(key);
  const current=saved?.termId===termId ? saved : null;
  const head=item=>item ? {
    revision:item.revision,updated:item.updated,title:item.draft.title,
    first:item.draft.first,weeks:item.draft.weeks,firstTrainingWeek:item.draft.firstTrainingWeek,
    positions:item.draft.review?.jobs.filter(j=>!j.skip).length || 0,
  } : null;
  if(operation==="status") return {head:head(current)};
  if(operation==="open") return {head:head(current),draft:current?.draft ?? null};
  if(!["save","discard"].includes(operation)) throw Error("Invalid draft operation");
  if(revision!==(current?.revision ?? null)) return {conflict:true};
  if(operation==="discard") {
    if(current) kv.delete(key);
    return {head:null};
  }
  const next={termId,actor,draft,updated:now,revision:crypto.randomUUID()};
  kv.put(key,next);
  return {head:head(next)};
}

export async function semesterDraft({backend,store,method,open,body}) {
  const identity=backend.identity();
  const forbidden=()=>{throw new PanelError("FORBIDDEN","Wing administrator access is required.",403);};
  if(backend.preview) forbidden();
  const {access}=await backend.post("/v1/admin/panel/access",identity);
  if(!access.capabilities.fullSnapshot) forbidden();
  const {termId,version,canEdit,positions}=await backend.post("/v1/admin/wing-organization",identity);
  if(!canEdit || !termId) forbidden();
  const input={termId,actor:identity.principalId};
  if(method==="GET") input.operation=open ? "open" : "status";
  else {
    if(method!=="POST" || !["save","discard"].includes(body?.operation) ||
      !(body.revision===null || typeof body.revision==="string" && /^[a-f0-9-]{36}$/.test(body.revision)))
      throw new PanelError("INVALID_REQUEST","Check the draft and try again.");
    if(body.termId!==termId) throw new PanelError("TERM_CHANGED","The current semester changed. Reload Semester planning.",409);
    input.revision=body.revision;
    input.operation=body.operation;
    if(input.operation==="save") {
      try {input.draft=validateDraft(body.draft);}
      catch {throw new PanelError("INVALID_DRAFT","Check the draft fields before saving.");}
    }
  }
  const result=await store(input);
  if(result.conflict) throw new PanelError("DRAFT_CHANGED","Another admin changed this draft. Your changes are still here.",409);
  return {...result,termId,...(result.draft?.review?.jobs.length ? {settings:{version,canEdit,positions}} : {})};
}
