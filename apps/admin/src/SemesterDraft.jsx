import React,{useEffect,useState} from "react";
import {Check,CloudUpload,UsersRound} from "lucide-react";
import {api} from "./api";
import {makeDraft} from "../semester-draft.mjs";
import {trainingWeekRange} from "./schedule.mjs";
import "./semester-draft.css";

const path="/semester/draft";
const date=(ms,compact=false)=>new Date(ms).toLocaleString(undefined,{
  ...(!compact || new Date(ms).toDateString()!==new Date().toDateString() ? {month:"short",day:"numeric"} : {}),
  hour:"numeric",minute:"2-digit",
});

export function useSemesterDraft(termId,restore) {
  const [head,setHead]=useState(null),[revision,setRevision]=useState(null);
  const [busy,setBusy]=useState("checking"),[error,setError]=useState("");
  const [conflict,setConflict]=useState(false),[retry,setRetry]=useState(0);
  const [enabled,setEnabled]=useState(false);
  function validate(data) {
    if(data.termId!==termId) throw Error("The semester changed. Reload this page.");
    return data;
  }
  useEffect(()=>{
    if(!termId) return;
    const controller=new AbortController();
    setBusy("checking");
    setError("");
    api(path,undefined,{signal:controller.signal}).then(data=>{
      if(controller.signal.aborted) return;
      setHead(validate(data).head);
      setEnabled(true);
    }).catch(e=>{
      if(!controller.signal.aborted && e.status!==403) setError(e.message);
    }).finally(()=>{if(!controller.signal.aborted)setBusy("");});
    return ()=>controller.abort();
  },[termId,retry]);

  async function run(action,work) {
    setBusy(action);
    setError("");
    try {return await work();}
    catch(e) {
      if(e.code==="DRAFT_CHANGED") setConflict(true);
      setError(e.message);
    } finally {setBusy("");}
    return false;
  }
  const open=(flights=false)=>run("opening",async()=>{
    const result=validate(await api(path+"?open=1"));
    setRevision(result.head?.revision || null);
    setHead(result.head);
    setConflict(false);
    if(result.draft) restore(result.draft,result.settings,flights);
    else setError("The shared draft was removed. You can save your copy.");
  });
  const save=(form,review,flightsFirst)=>run("saving",async()=>{
    const draft=makeDraft(form,review,flightsFirst);
    const result=validate(await api(path,{operation:"save",termId,revision,draft}));
    setRevision(result.head.revision);
    setHead(result.head);
    setConflict(false);
    return true;
  });
  const discard=()=>run("discarding",async()=>{
    await api(path,{operation:"discard",termId,revision});
    setHead(null);
    setRevision(null);
    setConflict(false);
  });
  const verify=()=>run("checking",async()=>{
    const latest=validate(await api(path));
    if((latest.head?.revision ?? null)!==revision) {
      setHead(latest.head);
      setConflict(true);
      setError("The shared draft changed. Load the latest version before reviewing.");
      return false;
    }
    return true;
  });
  return {head,revision,busy,error,conflict,enabled,save,discard,open,verify,
    retry:()=>setRetry(x=>x+1),needsOpen:(!!head && !revision) || conflict};
}

export function DraftActions({draft,dirty,onSave,compact=false}) {
  const {head,revision,enabled,busy,error,conflict,needsOpen}=draft;
  const [confirm,setConfirm]=useState("");
  if(!enabled && !error) return null;
  const saved=revision && !dirty && !needsOpen;
  if(!compact && head && needsOpen && !conflict && !dirty) return <section className="draft-welcome" aria-busy={!!busy}>
    <div className="draft-heading"><UsersRound size={20}/><strong>Shared draft</strong><span>Wing admins</span></div>
    <h2>{head.title || "New semester"}</h2>
    <div className="placement-totals">
      {head.first && <span>Starts {new Date(head.first+"T12:00:00").toLocaleDateString(undefined,{month:"short",day:"numeric"})}</span>}
      {head.weeks && <span>{head.weeks} training weeks</span>}
      {trainingWeekRange(head) && <span>{trainingWeekRange(head)}</span>}
      {!!head.positions && <span>{head.positions} positions</span>}
    </div>
    {error && <p role="alert" className="draft-error">{error}</p>}
    <footer>
      <button type="button" className="primary" disabled={!!busy} onClick={()=>void draft.open()}>Resume draft</button>
      <button type="button" disabled={!!busy} onClick={()=>void draft.open(true)}>Plan Flights and Squadrons</button>
      <span className="draft-state" role="status">{busy==="opening"?"Opening…":"Saved "+date(head.updated)}</span>
    </footer>
  </section>;
  return <div className={"draft-actions"+(compact?" draft-mini":"")} aria-busy={!!busy}>
    {enabled && !compact && <div className="draft-heading">
      <UsersRound aria-hidden="true" size={19}/>
      <strong>{needsOpen && head ? head.title || "Shared draft" : "Shared draft"}</strong>
      <span>{needsOpen && head ? "Shared by Wing admins" : "Wing admins"}</span>
    </div>}
    {error ? <span className="draft-error" role="alert">{error}</span> :
      <span role="status" className="draft-state">
        {busy==="saving" ? "Saving…" : busy==="opening" ? "Opening…" :
          needsOpen && head ? "Saved "+date(head.updated) :
          saved ? <><Check size={16}/>Saved {date(head.updated,compact)}</> :
          dirty ? "Unsaved changes" : ""}
      </span>}
    {!enabled ? <button type="button" disabled={!!busy} onClick={draft.retry}>Retry</button> :
    confirm ? <>
      <strong>{confirm==="discard" ? "Remove the draft for all admins?" : "Replace your edits with the saved draft?"}</strong>
      <button type="button" disabled={!!busy} onClick={()=>setConfirm("")}>Cancel</button>
      <button type="button" disabled={!!busy} onClick={()=>{
        setConfirm("");
        if(confirm==="discard") void draft.discard();
        else void draft.open();
      }}>{confirm==="discard"?"Remove shared draft":"Replace my edits"}</button>
    </> : needsOpen ?
      <button type="button" className="primary" disabled={!!busy} onClick={()=>{
        if(dirty || compact || conflict) setConfirm("open");
        else void draft.open();
      }}>{conflict?"Load latest":"Resume draft"}</button> :
    <>
      {revision && !compact && <button type="button" className="draft-remove" disabled={!!busy} onClick={()=>setConfirm("discard")}>Remove shared draft</button>}
      <button type="button" disabled={!!busy || !!saved} onClick={onSave}>
        <CloudUpload size={17} aria-hidden="true"/>{compact?"Save shared draft":"Save draft"}
      </button>
    </>}
  </div>;
}
