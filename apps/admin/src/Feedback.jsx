import React, {useEffect, useState} from "react";
import {ExternalLink, Pencil, RefreshCw} from "lucide-react";
import {api} from "./api";
import {Drawer, Empty, Select} from "./components";
import {SkeletonStatus,SkeletonTable} from "./LoadingSkeleton";
import {objectives} from "../training-objectives.mjs";
import FeedbackSubmission from "./FeedbackSubmission";
import FeedbackPlans from "./FeedbackPlans";
import "./feedback.css";

import {cadetLabel, labLabel, byCode, EntryEditor} from "./FeedbackFields";
const shortDate=value=>new Date(value).toLocaleDateString("en-US",{month:"short",day:"numeric",timeZone:"America/Indiana/Indianapolis"});

function Correction({entry,board,close,save}) {
  const [row,setRow]=useState(entry),[removing,setRemoving]=useState(false);
  const [error,setError]=useState(""),[busy,setBusy]=useState(false);
  async function apply() {
    setBusy(true);
    try {
      await save({kind:removing ? "withdraw" : "correct",entryId:entry.entryId,version:entry.version,
        personId:row.personId,comment:row.comment,objectives:row.objectives});
      close();
    } catch(e) {setError(e.message); setBusy(false);}
  }
  return <Drawer title="Correct feedback" modal onClose={()=>!busy && close()}>
    <div className="fb-editor">
      <p>{labLabel(entry)} · {entry.recipient}</p>
      {entry.driveId && <a href={"https://drive.google.com/open?id="+encodeURIComponent(entry.driveId)}
        target="_blank" rel="noopener noreferrer">Open original in Drive <ExternalLink size={14}/></a>}
      {removing ? <p>Withdraw this comment from the cadet and Flight Commander? OGV retains the change history.</p>
        : <EntryEditor row={row} people={board.people} codes={Object.keys(objectives)}
          update={patch=>setRow({...row,...patch})}/>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="fb-actions"><button disabled={busy} onClick={()=>setRemoving(!removing)}>{removing ? "Cancel" : "Withdraw"}</button>
        <button className="primary" disabled={busy} onClick={apply}>{removing ? "Confirm withdrawal" : "Save correction"}</button></div>
    </div>
  </Drawer>;
}

function Records({board,mode,save}) {
  const [cadet,setCadet]=useState(""),[code,setCode]=useState(""),[editing,setEditing]=useState(null);
  const mine=mode==="Received", ogv=mode==="OGV records";
  const people=board.people.filter(p=>ogv || p.flightId===board.flight?.id);
  const roster=new Map(people.map(p=>[p.personId,p]));
  const entries=board.entries.filter(e=>mine ? e.personId===board.me : ogv || roster.has(e.personId));
  const counts=new Map();
  for (const e of entries) counts.set(e.personId,(counts.get(e.personId)||0)+1);
  const codes=[...new Set(entries.flatMap(e=>e.objectives))].sort();
  const shown=entries.filter(e=>(!cadet || cadet===e.personId) && (!code || e.objectives.includes(code)));
  return <>
    <div className="fb-filters">
      {!mine && <Select label="Cadet" value={cadet} onChange={setCadet} options={[
        {value:"",label:ogv ? "All cadets" : "All of "+board.flight.label+" Flight"},
        ...people.map(p=>({value:p.personId,label:cadetLabel(p)+" ("+(counts.get(p.personId)||0)+")"}))]}/>}
      {!!entries.length && <Select label="Training objective" value={code} onChange={setCode}
        options={[{value:"",label:"All objectives"},...codes.map(c=>({value:c,label:byCode(c)}))]}/>}
    </div>
    {!shown.length ? <Empty>{entries.length ? "No feedback matches these filters." :
      mine ? "Your evaluator comments will appear here after LLAB." : "No feedback has been published this semester."}</Empty>
    : <div className="fb-log">{shown.map(e=><article key={e.entryId}>
      <header><div>
        {!mine && <h3>{roster.has(e.personId) ? cadetLabel(roster.get(e.personId)) : e.recipient}</h3>}
        <div className="fb-event">{labLabel(e)} · {shortDate(e.startAt || e.submittedAt)}</div>
      </div>{ogv && board.writable && <button onClick={()=>setEditing(e)}><Pencil size={14}/>Correct</button>}</header>
      <p>{e.comment}</p>
      <div className="fb-tags">{e.objectives.map(c=><span key={c}>TO {byCode(c)}</span>)}</div>
      {ogv && <small>Evaluator · {e.evaluator}</small>}
    </article>)}</div>}
    {editing && <Correction entry={editing} board={board} close={()=>setEditing(null)} save={save}/>}
  </>;
}

export default function Feedback({personId}) {
  const [board,setBoard]=useState(null),[error,setError]=useState(""),[revision,reload]=useState(0);
  const [mode,setMode]=useState("Received"),[message,setMessage]=useState("");
  useEffect(()=>{
    const controller=new AbortController();
    setError("");
    api("/feedback",undefined,{signal:controller.signal}).then(data=>{
      if (data.me!==personId) throw Error("Your account changed. Reload SHAMROCK.");
      setBoard(data);
    }).catch(e=>{if (!controller.signal.aborted) {setBoard(null);setError(e.message);}});
    return ()=>controller.abort();
  },[personId,revision]);
  if (error) return <p role="alert">{error} <button onClick={()=>reload(r=>r+1)}>Retry</button></p>;
  if (!board) return <SkeletonStatus label="Loading feedback"><SkeletonTable rows={4} columns={2}/></SkeletonStatus>;
  const labs=board.labs.map(l=>({...l,codes:l.codes || Object.keys(l.opportunities)}));
  const tabs=["Received",...(board.flight ? ["My Flight"] : []),...(labs.length ? ["Submit feedback"] : []),
    ...(board.lead ? ["OGV records","LLAB plans"] : [])];
  const selected=tabs.includes(mode) ? mode : "Received";
  const post=(body,sheet)=>api("/feedback",{...body,termId:board.term.termId,personIdForSession:personId},{sheet});
  const save=async body=>{
    const receipt=await post(body);
    setMessage(({plan:"LLAB plan saved.",correct:"Correction published.",withdraw:"Feedback withdrawn.",
      publish:"Published "+receipt.published+(receipt.published===1 ? " comment." : " comments.")})[body.kind]);
    if (body.kind==="plan") window.scrollTo(0,0);
    reload(r=>r+1);
  };
  return <section className="feedback">
    <header className="fb-title"><h2>{board.term.label}</h2>
      {!["Submit feedback","LLAB plans"].includes(selected) && <button aria-label="Refresh feedback"
        onClick={()=>{setBoard(null);reload(r=>r+1);}}><RefreshCw size={16}/>Refresh</button>}</header>
    {tabs.length>1 && <nav aria-label="Feedback views">{tabs.map(tab=><button key={tab}
      aria-pressed={selected===tab} onClick={()=>{setMode(tab);setMessage("");}}>{tab}</button>)}</nav>}
    {message && <p role="status" className="fb-success">{message}</p>}
    {selected==="Submit feedback" ? <FeedbackSubmission board={board} labs={labs} post={post} save={save}/>
      : selected==="LLAB plans" ? <FeedbackPlans board={board} labs={labs} save={save}/>
      : <Records key={selected} board={board} mode={selected} save={save}/>}
  </section>;
}
