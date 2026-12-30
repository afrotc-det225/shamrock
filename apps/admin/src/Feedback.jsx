import React, {useCallback, useEffect, useMemo, useRef, useState} from "react";
import {CirclePlay, ExternalLink, FolderOpen, Pencil} from "lucide-react";
import {api} from "./api";
import {Drawer, Empty, Select} from "./components";
import {SkeletonStatus,SkeletonTable} from "./LoadingSkeleton";
import {objectives,objectiveDetails} from "../training-objectives.mjs";
import {CadetField} from "./FeedbackPicker";
import FeedbackDemo from "./FeedbackDemo";
import {FeedbackPrintMode} from "./FeedbackWorksheet";
import FeedbackSubmission from "./FeedbackSubmission";
import {savedLabs} from "./feedback-storage";
import FeedbackPlans from "./FeedbackPlans";
import FeedbackStaffing from "./FeedbackStaffing";
import "./feedback.css";

import {cadetLabel, labLabel, EntryEditor} from "./FeedbackFields";
const compactTab={"Submit feedback":"Submit","LLAB plans":"Plans","OGV records":"Records"};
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
  return <Drawer title={board.demo ? "Correct demo feedback" : "Correct feedback"} modal onClose={()=>!busy && close()}>
    <div className="fields fb-editor">
      <p><b>{entry.recipient}</b><br/>{labLabel(entry)}</p>
      {entry.driveId && <a href={"https://drive.google.com/open?id="+encodeURIComponent(entry.driveId)}
        target="_blank" rel="noopener noreferrer">Open original in Drive <ExternalLink size={14}/></a>}
      {removing ? <p>{board.demo ? "Withdraw this demo comment?" : "Withdraw this comment? The cadet and their Flight Commander will no longer see it. OGV will keep a record of the change."}</p>
        : <EntryEditor row={row} people={board.people} codes={Object.keys(objectives)}
          update={patch=>setRow({...row,...patch})}/>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
    <footer className="actions">
      <button disabled={busy} onClick={()=>setRemoving(!removing)}>{removing ? "Cancel" : "Withdraw"}</button>
      <button className="primary" disabled={busy} onClick={apply}>{removing ? "Confirm withdrawal" : "Save correction"}</button>
    </footer>
  </Drawer>;
}

function DriveFolder({destination,save,term,writable}) {
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false);
  const [error,setError]=useState(""),[link,setLink]=useState("");
  const url=destination.folder ? "https://drive.google.com/drive/folders/"+destination.folder : "";
  async function submit(event,create=false) {
    event.preventDefault();
    if ((!create && !link.trim()) || busy) return;
    setBusy(true);
    setError("");
    try {
      await save({kind:"folder",...(create ? {create:true} : {link:link.trim()}),version:destination.version});
      setOpen(false);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  return <>
    <button className="fb-folder" onClick={()=>{setLink(url);setError("");setOpen(true);}}>
      <FolderOpen size={17}/>Drive folder
    </button>
    {open && <Drawer title="Evaluation sheets" modal onClose={()=>!busy && setOpen(false)}>
      <form className="fields fb-editor" onSubmit={submit}>
        <h3>{term.label}</h3>
        {destination.canCreate && writable && destination.setup!=="pending" && <div>
          <button type="button" className="primary" disabled={busy} onClick={event=>submit(event,true)}>
            <FolderOpen size={17}/>{destination.setup==="retrying" ? "Retry setup" : "Create private folder"}
          </button>
          <p>Only the OGV chief and deputy can view these sheets.</p>
        </div>}
        {destination.account && <div><strong>SHAMROCK account</strong><p>{destination.account}</p></div>}
        <label className="field">Drive folder link
          <input type="url" inputMode="url" autoComplete="off" required value={link} disabled={busy || !writable}
            onChange={event=>setLink(event.target.value)} placeholder="https://drive.google.com/drive/folders/…"/>
        </label>
        {url && <a href={url} target="_blank" rel="noopener noreferrer">Open saved folder <ExternalLink size={14}/></a>}
        <p role="status">{destination.verified ? (destination.connected ? "Archiving originals" : "Uploads have stopped. Ask your SHAMROCK administrator to reconnect Google Drive.")
          : destination.setup==="pending" ? "Setting up the private OGV folder…"
          : destination.setup==="retrying" ? (destination.connected ? "You can publish comments while SHAMROCK tries to set up the folder again. Photos won’t be saved yet."
            : "Check the OGV chief and deputy assignments and the Google Drive connection. SHAMROCK will try again.")
          : destination.connected ? "Verify the folder to save photos. For now, you can publish comments." : "Until Google Drive connects, you can publish comments but can’t save photos."}</p>
        {error && <p className="error" role="alert">{error}</p>}
        <footer className="actions">
          <button type="button" disabled={busy} onClick={()=>setOpen(false)}>Cancel</button>
          <button type="submit" className="primary" disabled={!writable || !link.trim() || busy}>
            {busy ? "Saving…" : destination.connected ? "Verify and save" : "Save folder"}
          </button>
        </footer>
      </form>
    </Drawer>}
  </>;
}

function Records({board,mode,save}) {
  const [cadet,setCadet]=useState(""),[event,setEvent]=useState(""),[editing,setEditing]=useState(null);
  const mine=mode==="Received", ogv=mode==="OGV records";
  const people=board.people.filter(p=>ogv || p.flightId===board.flight?.id);
  const roster=new Map(people.map(p=>[p.personId,p]));
  const entries=board.entries.filter(e=>mine ? e.personId===board.me : ogv || roster.has(e.personId));
  const counts=new Map(), events=new Map(), groups=new Map();
  for (const e of entries) {
    counts.set(e.personId,(counts.get(e.personId)||0)+1);
    events.set(e.eventId,labLabel(e));
    if ((cadet && cadet!==e.personId) || (event && event!==e.eventId)) continue;
    if (!groups.has(e.eventId)) groups.set(e.eventId,[]);
    groups.get(e.eventId).push(e);
  }
  return <>
    {!mine && <div className="fb-filters">
      <CadetField people={people} counts={counts} value={cadet} onChange={setCadet}
        placeholder={ogv ? "All cadets" : board.flight.id ? "All of "+board.flight.label+" Flight" : "Unassigned cadets"}/>
      {events.size>1 && <Select label="LLAB" value={event} onChange={setEvent}
        options={[{value:"",label:"All LLABs"},...Array.from(events,([value,label])=>({value,label}))]}/>}
      {(event || cadet) && <button onClick={()=>{setCadet("");setEvent("");}}>Clear filters</button>}
      {ogv && board.destination && <DriveFolder destination={board.destination} term={board.term} writable={board.matrixWritable} save={save}/>}
    </div>}
    {!groups.size ? <Empty>{entries.length ? "No comments match these filters." :
      mine ? "You’ll see your feedback here when an evaluator publishes it." : "No feedback has been published this semester."}</Empty>
    : <div className="fb-log">{Array.from(groups,([eventId,rows])=>{
      const first=rows[0], date=first.startAt || first.submittedAt;
      return <section key={eventId} className="fb-week">
        <header><h3>{labLabel(first)}</h3><time dateTime={date}>{shortDate(date)}</time></header>
        {rows.map(e=><article key={e.entryId}>
          {!mine && <header>
            <strong>{roster.has(e.personId) ? cadetLabel(roster.get(e.personId)) : e.recipient}</strong>
            {ogv && e.driveId && <a href={"https://drive.google.com/open?id="+encodeURIComponent(e.driveId)}
              target="_blank" rel="noopener noreferrer">Original sheet <ExternalLink size={14}/></a>}
            {ogv && board.writable && <button title="Correct feedback" aria-label={"Correct feedback for "+e.recipient} onClick={()=>setEditing(e)}><Pencil size={16}/></button>}
          </header>}
          <p>{e.comment}</p>
          <small>{e.evaluator ? <>Evaluated by <strong>{e.evaluator}</strong></> : "Evaluator unavailable"}</small>
          <div className="fb-topics">
            {e.objectives.map(c=><p key={c}><b>TO {c} {objectives[c]}</b>{objectiveDetails[c]}</p>)}
          </div>
        </article>)}
      </section>;
    })}</div>}
    {editing && <Correction entry={editing} board={board} close={()=>setEditing(null)} save={save}/>}
  </>;
}

export default function Feedback({personId,administrator=false}) {
  const endpoint=administrator ? "/feedback/admin" : "/feedback";
  const [board,setBoard]=useState(null),[error,setError]=useState(""),[revision,reload]=useState(0);
  const [mode,setMode]=useState(""),[message,setMessage]=useState("");
  const [saved,setSaved]=useState(()=>new Map());
  const published=useRef(false);
  const [demo,setDemo]=useState(false);
  const trigger=useRef(null);
  // On phones an on-screen keyboard can shrink the visible area without
  // changing 100dvh. The picker and editor dialogs are portaled under body.
  useEffect(()=>{
    const viewport=window.visualViewport;
    if (!viewport) return;
    const style=document.body.style;
    function fit() {
      if (viewport.scale!==1) return;
      style.setProperty("--fb-height",viewport.height+"px");
      style.setProperty("--fb-top",viewport.offsetTop+"px");
    }
    fit();
    viewport.addEventListener("resize",fit);
    viewport.addEventListener("scroll",fit);
    return ()=>{
      viewport.removeEventListener("resize",fit);
      viewport.removeEventListener("scroll",fit);
      style.removeProperty("--fb-height");
      style.removeProperty("--fb-top");
    };
  },[]);
  const remember=useCallback((event,hasDraft)=>setSaved(previous=>{
    if (hasDraft && previous.has(event) && previous.get(event)===Math.max(...previous.values())) return previous;
    const next=new Map(previous);
    if (hasDraft) next.set(event,Date.now());
    else next.delete(event);
    return next;
  }),[]);
  useEffect(()=>{
    const controller=new AbortController();
    setError("");
    api(endpoint,undefined,{signal:controller.signal}).then(async data=>{
      if (administrator ? !data.administrator : data.me!==personId) throw Error("Your account changed. Reload SHAMROCK.");
      if (data.labs.some(l=>l.draft)) {
        const times=await savedLabs(data.labs).catch(()=>new Map());
        if (controller.signal.aborted) return;
        setSaved(times);
        setMode(current=>current || (times.size ? "Submit feedback" : "Received"));
      }
      setBoard(data);
    }).catch(e=>{if (!controller.signal.aborted) {setBoard(null);setError(e.message);}});
    return ()=>controller.abort();
  },[personId,revision,administrator,endpoint]);
  // Draft recovery follows the board identity. Keep that identity stable
  // when autosave updates the list of saved LLABs.
  const records=useMemo(()=>board && {...board,people:board.people.filter(person=>person.flightId)},[board]);
  if (error) return <p role="alert">{error} <button onClick={()=>reload(r=>r+1)}>Retry</button></p>;
  if (!board) return <SkeletonStatus label="Loading feedback"><SkeletonTable rows={4} columns={2}/></SkeletonStatus>;
  const practicing=demo && board.canDemo;
  const post=(body,sheet)=>api(endpoint,{...body,termId:board.term.termId,personIdForSession:board.me},{sheet});
  const save=async body=>{
    const receipt=await post(body);
    if (body.kind==="publish") {
      published.current=true;
      setMessage("Published "+receipt.published+(receipt.published===1 ? " comment." : " comments."));
      return;
    }
    if (body.kind==="groups") {
      // Keep the LLAB selected and use the saved revision before allowing another edit.
      try {
        const latest=await api(endpoint);
        if (!latest.lead || latest.me!==board.me || latest.term.termId!==board.term.termId) throw Error();
        setBoard(latest);
        setMessage("Groups saved.");
      } catch {
        setBoard(null);
        setError("Groups saved. Reload to check the latest assignments.");
      }
      return;
    }
    if (body.kind==="folder") {
      setMessage(receipt.verified ? "Drive folder verified." : "Folder saved. Photos will be saved once Google Drive connects.");
      reload(r=>r+1);
      return;
    }
    setMessage(({plan:"LLAB plan saved.",staffing:"Staffing saved.",correct:"Correction published.",withdraw:"Feedback withdrawn."})[body.kind]);
    reload(r=>r+1);
  };
  // Keep the live selection, filters and editor mounted but inert. The second
  // workspace receives no write callback, archive connection or live draft keys.
  return <>
    <FeedbackPrintMode.Provider value={practicing ? "off" : "live"}>
      <FeedbackWorkspace {...{board,records,mode,message,save,post,saved,remember}} suspended={practicing}
        startDemo={e=>{trigger.current=e.currentTarget;setDemo(true);window.scrollTo(0,0);}}
        navigate={(tab,selected)=>{
          // Refresh records after the editor has cleared the published draft.
          if (published.current && tab!==selected) {
            published.current=false;setBoard(null);reload(r=>r+1);
          }
          setMode(tab);setMessage("");
        }}/>
    </FeedbackPrintMode.Provider>
    {practicing && <FeedbackPrintMode.Provider value="demo">
      <FeedbackDemo Workspace={FeedbackWorkspace} people={board.people} labs={board.labs}
        me={board.me} planner={board.planner} scan={board.demoScan ?
          (codes,sheet,signal)=>api("/feedback/demo/scan",{kind:"demo-scan",termId:board.term.termId,
            personIdForSession:board.me,codes},{sheet,signal}) : null}
        exit={()=>{
          setDemo(false);
          requestAnimationFrame(()=>trigger.current?.focus());
        }}/>
    </FeedbackPrintMode.Provider>}
  </>;
}

function FeedbackWorkspace({board,records,mode,message,save,post,saved,remember,startDemo,navigate,demo,suspended}) {
  const {administrator}=board;
  const labs=board.labs.map(l=>({...l,codes:l.codes ? [...l.codes].sort() : Object.keys(l.opportunities).sort()}));
  const assigned=labs.filter(l=>l.canSubmit);
  const tabs=administrator ? ["LLAB plans","Staffing","OGV records",...(assigned.length ? ["Submit feedback"] : [])] :
    ["Received",...(board.flight ? ["My Flight"] : []),...(assigned.length ? ["Submit feedback"] : []),
    ...(board.evaluations || board.planner ? ["LLAB plans","Staffing"] : []),
    ...(board.lead ? ["OGV records"] : [])];
  const selected=tabs.includes(mode) ? mode : tabs[0];
  const matrix=selected==="LLAB plans" || selected==="Staffing";
  return <section hidden={suspended} inert={suspended} className={matrix ? "feedback fb-wide" : "feedback"}>
    {tabs.length>1 && <header className="fb-title">
      <nav aria-label="Feedback views">{tabs.map(tab=><button key={tab} aria-label={tab}
        aria-pressed={selected===tab} onClick={()=>navigate(tab,selected)}><span>{tab}</span><span>{compactTab[tab] || tab}</span></button>)}</nav>
      {board.canDemo && <button className="fb-demo-start" onClick={startDemo}><CirclePlay size={17}/>Demo</button>}
    </header>}
    {message && <p role="status" className="fb-success">{message}</p>}
    {selected==="Submit feedback" ? <FeedbackSubmission demo={demo} board={records} labs={assigned} post={post} save={save} saved={saved} remember={remember}/>
      : selected==="Staffing" ? <FeedbackStaffing board={board} labs={labs} save={save}/>
      : selected==="LLAB plans" ? <FeedbackPlans board={board} labs={labs} save={save}/>
      : <Records key={selected} board={records} mode={selected} save={save}/>}
  </section>;
}
