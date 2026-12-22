import {createHash} from "node:crypto";
import {assembleTransitionSnapshot} from "../../../.build/v3/packages/domain/src/transition-transport.js";

export const hash=text=>createHash("sha256").update(text).digest("hex");

// Installation-private storage, independent of the records database. No read,
// replace or delete RPC for archive contents. Read every page back before proof.
function backup(kv,{descriptor,descriptorHash,start,pages}) {
  const key="semester-backup:"+descriptorHash;
  const store=(suffix,text)=>{
    const prior=kv.get(key+suffix);
    if(prior!==undefined && prior!==text) throw Error("Archive mismatch");
    if(prior===undefined) kv.put(key+suffix,text);
  };
  if(pages) {
    if(hash(JSON.stringify(descriptor))!==descriptorHash) throw Error("Archive descriptor changed");
    store(":manifest",JSON.stringify(descriptor));
    pages.forEach((text,i)=>{
      const n=start+i;
      if(hash(text)!==descriptor.pages[n].sha256) throw Error("Archive page changed");
      for(let j=0;j<text.length;j+=24000) store(":"+n+":"+j,text.slice(j,j+24000));
    });
    return true;
  }
  const saved=JSON.parse(kv.get(key+":manifest"));
  const data=saved.pages.map(({sequence})=>{
    let text="";
    for(let j=0;j<128000;j+=24000) {
      const piece=kv.get(key+":"+sequence+":"+j);
      if(piece===undefined) break;
      text+=piece;
    }
    return JSON.parse(text);
  });
  const {assembledSnapshotHash}=assembleTransitionSnapshot(saved,data,descriptorHash,hash);
  store(":verified",assembledSnapshotHash);
  return {snapshotHash:assembledSnapshotHash,descriptorHash,archiveBinding:key,protected:true,private:true,valuesOnly:true};
}

// All compare-and-write operations below run in a synchronous storage transaction.
export function semesterWork(kv,input) {
  const {op,termId,revision}=input;
  if(op==="backup") return backup(kv,input);
  // Drive work is independent of workbook publication and later Flight jobs.
  // Persist only the acceptance receipt, never the outgoing reader list.
  const folderKey="semester-ogv",lockKey="semester-ogv-lock";
  if(op==="folderJob") return kv.get(folderKey);
  if(op==="folderResult") {
    const current=kv.get(folderKey);
    if(!current || current.id!==input.id) return;
    if(input.done) kv.delete(folderKey);
    else kv.put(folderKey,{id:current.id,attempts:current.attempts+1});
    return;
  }
  if(op==="folderLock") {
    const lock=kv.get(lockKey);
    if(lock && lock.until>Date.now() && lock.token!==input.token) return false;
    if(input.release) kv.delete(lockKey);
    else kv.put(lockKey,{token:input.token,until:Date.now()+120000});
    return true;
  }
  const key="semester-work", draftKey="active-flights:"+termId;
  const job=kv.get(key);
  const pending=job && !["failed","done"].includes(job.state);
  const summary=job ? {operation:job.command.operation,state:job.state,updated:job.updated,
    ...(job.failedAt ? {failedAt:job.failedAt} : {})} : null;
  if(op==="status") return summary;
  if(op==="poll") return pending ? job : null;
  if(op==="advance") {
    if(!pending || job.command.commandId!==input.id || job.state!==input.from) return false;
    // An accepted receipt can be recovered directly as done after an interruption.
    if(job.command.operation==="transition.accept" && job.state!=="publishing" &&
       ["publishing","done"].includes(input.state)) kv.put(folderKey,{id:input.id,attempts:0});
    if(input.state==="done" && job.command.operation==="flights.publish") kv.delete("active-flights:"+job.termId);
    const finished=["failed","done"].includes(input.state);
    const command=finished ? {commandId:input.id,operation:job.command.operation} : job.command;
    kv.put(key,{...job,command,state:input.state,updated:Date.now(),
      ...(input.state==="failed" ? {failedAt:job.state} : {})});
    return true;
  }
  const draft=kv.get(draftKey) || {revision:null,moves:[]};
  if(op==="read") return {draft,job:summary && {...summary,termId:job.termId}};
  if(pending || draft.revision!==revision) return false;
  if(op==="draft") {
    const next={revision:crypto.randomUUID(),moves:input.moves,...(input.delegation ? {delegation:input.delegation} : {})};
    kv.put(draftKey,next);
    return next;
  }
  if(op==="queue") {
    kv.put(key,{command:input.command,termId,updated:Date.now(),state:input.command.operation==="transition.accept"?"backup":"queued"});
    return true;
  }
  throw Error("Unknown semester operation");
}
