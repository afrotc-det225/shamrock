import React,{useEffect,useRef,useState} from "react";
import {ArrowRight,CloudUpload,Pencil} from "lucide-react";
import {retryWorkspaceRequest} from "./workspace-retry";
import {api,name} from "./api";
import {pageHref} from "./page-url";
import {Drawer} from "./components";
import {flightCommands,projectBoard,semesterCatalog,isAbroad} from "./flight-plan.mjs";
import {alphabetic} from "./RosterViews";
import {cellStyle,flightColors,yearColors} from "./roster-colors";
import {trainingWeekRange} from "./schedule.mjs";
import {handoffStatus} from "./handoff-status.mjs";
import FlightPlanner,{composition,flightGroups} from "./FlightPlanner";
import "./semester-import.css";
import "./current-semester.css";

const path="/semester/current";
const pending=job=>job && !["done","failed"].includes(job.state);

// Check just the effective permission for navigation. Roster and draft data
// are fetched only on the planning page or when opening the board.
export function useFlightAccess(hosted,preview) {
  const entry=preview?.entryAuditId;
  const key=hosted && (!preview || preview.status==="ready" && entry) ? entry || "self" : null;
  const [access,setAccess]=useState(null);
  useEffect(()=>{
    setAccess(null);
    if(!key)return;
    const controller=new AbortController();
    const {signal}=controller;
    // A slow optional permission check must never strand the main menu.
    const timeout=setTimeout(()=>setAccess({key,allowed:false}),1500);
    const load=()=>retryWorkspaceRequest(()=>api(path+"?access=1",undefined,{signal}),signal)
      .then(result=>{if(!signal.aborted)setAccess({key,allowed:!!result.allowed});})
      .catch(()=>{if(!signal.aborted)setAccess({key,allowed:false});})
      .finally(()=>clearTimeout(timeout));
    load();
    window.addEventListener("online",load);
    return ()=>{clearTimeout(timeout);controller.abort();window.removeEventListener("online",load);};
  },[key,entry]);
  return !key ? false : access?.key===key ? access.allowed : undefined;
}

export function useHandoff(enabled,busy,plans,overview=false,flightPreview) {
  const [status,setStatus]=useState(null), [error,setError]=useState("");
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    if(!enabled || busy) return;
    const controller=new AbortController();
    let timer;
    async function read() {
      try {
        const request=url=>api(url,undefined,{signal:controller.signal});
        // The roster endpoint is restricted to Flight planners. Other
        // administrators retain their existing preparation workflow.
        const result=overview ? await request(path+"?open=1").catch(error=>{
          if(error.status===403)return request(path);
          throw error;
        }) : await request(path);
        if(controller.signal.aborted)return;
        setStatus(result);
        setError("");
        if(pending(result.job)) timer=setTimeout(read,12000);
      } catch(e) {
        if(!controller.signal.aborted) setError(e.message);
      }
    }
    read();
    return ()=>{controller.abort();clearTimeout(timer);};
  },[enabled,busy,plans,attempt,overview,flightPreview]);
  return {status:enabled?status:null,error,reload:()=>retry(n=>n+1)};
}

export function FlightAssignments({preview}) {
  const {status,error,reload}=useHandoff(true,false,0,true,preview?.entryAuditId);
  const [submitted,setSubmitted]=useState(null);
  const waiting=pending(status?.job);
  const issue=error || (status && (!status.allowed || !status.snapshot || status.entryAuditId!==preview?.entryAuditId)
    ? "Flight assignments are unavailable for this account." : "");
  const progress=status===submitted ? null : handoffStatus(status?.job);
  const ready=status && !issue && !waiting && !submitted;
  return <section className="flight-page">
    <header>
      <h1>{status && !issue ? status.term.label+" Flight Assignments" : "Flight assignments"}</h1>
    </header>
    {ready ? <ActiveBoard data={status} focus={window.history.state?.flightFocus}
      published={()=>{setSubmitted(status);reload();}}/> :
      <div className="flight-status">
        {issue ? <p role="alert" className="error">{issue}</p> :
          <p role="status">{progress?.title || (submitted?"Flight changes queued":"Loading Flight assignments…")}</p>}
        {(issue || waiting || submitted) && <button onClick={()=>{
          if(submitted && !waiting && status!==submitted && !issue)setSubmitted(null);
          else reload();
        }}>{submitted && !waiting && status!==submitted && !issue?"Return to assignments":"Refresh"}</button>}
      </div>}
  </section>;
}

export function CurrentSemester({handoff,propose,refresh,current,mode}) {
  const {status,error,reload}=handoff;
  const [review,setReview]=useState(null);
  const [issue,setIssue]=useState(""), [busy,setBusy]=useState(false);
  const {term,job}=status || {};
  useEffect(()=>{
    if(current && term && current.termId!==term.termId) void refresh(true);
  },[current?.termId,term?.termId]);
  if(!status?.allowed && !(propose && error)) return null;
  const plan=propose && status?.plan;
  const waiting=pending(job);
  const progress=handoffStatus(job);
  const ready=plan?.state==="ready" && !plan.outdated;
  const dates=p=>trainingWeekRange(p.schedule)+" starting "+new Date(p.schedule.firstSunday+"T12:00:00")
    .toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"});
  async function run(fn) {
    setBusy(true);setIssue("");
    try {await fn();} catch(e){setIssue(e.message);} finally {setBusy(false);}
  }
  function activate() {
    return run(async()=>{
      const {termId,revision,transitionId,version,planHash}=review;
      await api(path,{action:"activate",termId,revision,transitionId,version,planHash});
      setReview(null);reload();
    });
  }
  function openBoard(focus) {
    history.pushState({flightFocus:focus},"",pageHref("leadership","Flight assignments"));
    window.dispatchEvent(new PopStateEvent("popstate"));
  }
  return <section className="current-semester" data-mode={mode}>
    {plan && mode!=="current" && <div className="term-line">
      <div><strong>{plan.target}</strong><span>Prepared</span>
        <p>{dates(plan)}</p>
        {!!plan.outdated && <p className="error">Records changed after preparation. Cancel and prepare the updated draft.</p>}
      </div>
      {!waiting && <div className="section-actions">
        <button disabled={busy} onClick={()=>propose("transition.cancel",{transitionId:plan.transitionId,
          planHash:plan.planHash,expectedVersion:plan.version})}>Review cancellation</button>
        <button className="primary" disabled={busy || !!plan.outdated} onClick={()=>setReview({...plan,
          termId:term.termId,source:term.label,revision:status.revision})}>Start {plan.target}</button>
      </div>}
    </div>}
    {(waiting || progress?.issue) && <div className="term-line" role={progress.issue?"alert":"status"}>
      <div><strong className={progress.issue?"error":undefined}>{progress.title}</strong>
        {progress.issue && <p>{mode==="current" && plan && job.operation==="transition.accept"
          ? "Open Next semester to review the preparation."
          : ready && job.operation==="transition.accept"
          ? "Backup verified. Select Start "+plan.target+" to retry with this plan."
          : progress.detail}</p>}</div>
      <button onClick={reload}>Refresh</button></div>}
    {mode!=="next" && job?.state==="done" && Date.now()-job.updated<600000 && <div className="term-line" role="status">
      {progress.title}</div>}
    {(error || (issue && !review)) && <p className="error" role="alert">{error || issue} <button onClick={reload}>Refresh</button></p>}
    {mode==="current" && status.snapshot && <FlightOverview data={status} open={openBoard}
      disabled={busy || !!waiting || !!error} />}
    {review && <Drawer modal title={"Start "+review.target+"?"} onClose={()=>{if(!busy)setReview(null);}}>
      <div className="fields term-confirm">
        <strong>{dates(review)}</strong>
        {!!review.positions && <p>Replace the Wing chart with {review.positions} reviewed positions.</p>}
        <p>{review.state==="ready" ? "The "+review.source+" backup is verified. Switch the Wing to "+review.target+" now?"
          : "SHAMROCK will back up "+review.source+" and switch the Wing to "+review.target+" now."}</p>
        <p>The new staff can assign Flights before training begins. Unassigned cadets stay off attendance rosters until assigned.</p>
        {issue && <p className="error" role="alert">{issue}</p>}
      </div>
      <footer className="actions"><button disabled={busy} onClick={()=>setReview(null)}>Back</button>
        <button className="primary" disabled={busy} onClick={activate}>{review.state==="ready"?"Activate semester":"Back up and activate"}</button></footer>
    </Drawer>}
  </section>;
}

function FlightOverview({data,open,disabled}) {
  const {snapshot,flightPlan,moves}=data;
  const [preview,setPreview]=useState(false);
  const draft=!!moves.length && !pending(data.job);
  const roster=semesterCatalog(snapshot,flightPlan);
  const {seats}=flightCommands(roster,snapshot.flights);
  const {flights,squadrons}=flightGroups(roster);
  const edits=new Map((draft && preview ? moves : []).map(m=>[m.personId,m.flightId]));
  const abroad=new Set(snapshot.flights.filter(isAbroad).map(f=>f.flightId));
  const included=roster.people.filter(p=>p.active && !abroad.has(p.flightId))
    .map(p=>edits.has(p.personId) ? {...p,flightId:edits.get(p.personId)} : p);
  const unassigned=included.filter(p=>!p.flightId);
  const assigned=included.length-unassigned.length;
  const excluded=roster.people.length-included.length;
  return <div className="flight-overview">
    <header>
      <h2>Flights and Squadrons</h2>
      <button className="primary" disabled={disabled} onClick={()=>open()}>
        <Pencil size={16}/>{draft?"Resume shared draft":"Flight assignments"}
      </button>
    </header>
    <div className="placement-summary">
      {draft && <div className="plan-options" role="group" aria-label="Compare assignments">
        <button aria-pressed={!preview} onClick={()=>setPreview(false)}>Published</button>
        <button aria-pressed={preview} onClick={()=>setPreview(true)}>Draft</button>
      </div>}
      <div><strong>{assigned} of {included.length} assigned</strong>
        <progress aria-label="Flight placements" value={assigned} max={included.length || 1}/>
      </div>
      <button disabled={disabled} onClick={()=>open("pool")}>{unassigned.length} unassigned</button>
      {!!excluded && <span>{excluded} excluded</span>}
      {draft && <span>{moves.length} unpublished {moves.length===1?"change":"changes"}</span>}
    </div>
    {squadrons.map(s=>{
      const group=flights.filter(f=>f.squadronId===s.squadronId);
      const total=included.filter(p=>group.some(f=>p.flightId===f.flightId)).length;
      return <section className="plan-squadron" key={s.squadronId} data-tone={s.label.toLowerCase()}>
        <h3>{s.displayLabel} Squadron <span>{total} {total===1?"cadet":"cadets"}</span></h3>
        <div>{group.map(f=>{
          const members=included.filter(p=>p.flightId===f.flightId);
          return <button className="flight-overview-item" key={f.flightId} disabled={disabled}
            aria-label={"Plan "+f.displayLabel+" Flight"} onClick={()=>open(f.flightId)}>
            <span style={cellStyle(flightColors(f.label,s.label))}><strong>{f.displayLabel} Flight</strong>
              <b>{members.length}</b><ArrowRight size={16}/></span>
            {["Commander","Deputy"].map((title,i)=>{
              const occupants=seats.get(f.flightId+(i?":deputy":""));
              return <span key={title}><small>{title}</small>{occupants?.map(p=>name(p)).join(", ") || "Vacant"}</span>;
            })}
            <span className="flight-composition">{composition(members).map(([year,n])=>
              <span key={year} style={cellStyle(yearColors(year))}>{year} <b>{n}</b></span>)}</span>
          </button>;
        })}</div>
      </section>;
    })}
  </div>;
}

function ActiveBoard({data,focus,published}) {
  const {term,snapshot,basis,readOnly}=data;
  const [revision,setRevision]=useState(data.revision);
  const [history,setHistory]=useState(()=>[{plan:data.flightPlan,moves:Object.fromEntries(data.moves.map(m=>[m.personId,m.flightId]))}]);
  const [review,setReview]=useState(false),[leaving,setLeaving]=useState(false);
  const [busy,setBusy]=useState(""), [error,setError]=useState("");
  const board=history.at(-1), locked=new Set();
  const base=Object.fromEntries(snapshot.people.map(p=>[p.personId,{flightId:p.flightId}]));
  const project=edits=>({...snapshot,people:snapshot.people.map(p=>({...p,...edits[p.personId]}))});
  const projection=projectBoard(snapshot,base,board,locked,{},project);
  const moves=snapshot.people.filter(p=>p.flightId!==projection.assignments[p.personId].flightId).sort(alphabetic)
    .map(p=>({personId:p.personId,version:p.version,flightId:projection.assignments[p.personId].flightId}));
  const [saved,setSaved]=useState(()=>JSON.stringify(moves));
  const replay=useRef(false);
  const dirty=saved!==JSON.stringify(moves);
  const label=id=>projection.roster.flights.find(f=>f.flightId===id)?.displayLabel || "Unassigned";
  async function submit(action) {
    if(readOnly)return;
    setBusy(action);setError("");
    try {
      const result=await api(path,{termId:term.termId,basis,revision,action,moves});
      if(action==="publish") published();
      else if(leaving) leaving();
      else {setRevision(result.revision);setSaved(JSON.stringify(moves));}
    } catch(e) {setError(e.message);setLeaving(false);setReview(false);}
    finally {setBusy("");}
  }
  useEffect(()=>{
    if(!dirty && !busy)return;
    const controller=new AbortController();
    const options={signal:controller.signal,capture:true};
    const url=location.href, state=window.history.state;
    window.addEventListener("beforeunload",event=>{
      event.preventDefault();
      event.returnValue=true;
    },options);
    window.addEventListener("popstate",event=>{
      if(location.href===url)return;
      if(!busy && window.confirm("Discard unsaved Flight changes?"))return;
      event.stopImmediatePropagation();
      window.history.pushState(state,"",url);
    },options);
    document.addEventListener("click",event=>{
      if(replay.current || event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)return;
      const link=event.target.closest(".sidebar .workspace-page-link, .sidebar a, .mobile-bar a");
      if(!link || link.dataset.guideTarget || link.getAttribute("aria-current")==="page")return;
      event.preventDefault();
      event.stopPropagation();
      if(!busy)setLeaving(()=>()=>{
        replay.current=true;
        try {link.click();} finally {replay.current=false;}
        setLeaving(false);
      });
    },options);
    return ()=>controller.abort();
  },[dirty,busy]);
  return <>
    <div className="fields semester-import active-assignments" data-review="true" key={review?"review":"edit"}>
      {error && <p role="alert" className="error">{error}</p>}
      {data.skipped>0 && <p role="status">Roster changes affected {data.skipped} saved assignments. Check those cadets again.</p>}
      {review ? <div className="term-changes">
        <h3>{moves.length} {moves.length===1?"change":"changes"} for upcoming events</h3>
        {moves.map(m=>{
          const person=snapshot.people.find(p=>p.personId===m.personId);
          return <div key={m.personId}><strong>{name(person)}</strong>
            <span>{label(person.flightId)}</span><ArrowRight size={16}/><b>{label(m.flightId)}</b></div>;
        })}
      </div> : <div inert={busy?true:undefined}>
        <FlightPlanner live readOnly={readOnly} focus={focus} snapshot={snapshot} jobs={[]} overrides={{}} locked={locked} board={board} projection={projection}
          commit={patch=>setHistory(old=>[...old.slice(-79),{...board,...patch}])}
          undo={()=>setHistory(old=>old.slice(0,-1))} canUndo={history.length>1}/>
      </div>}
    </div>
    {(!readOnly || review || moves.length>0) && <footer className="actions">
      {review && <button disabled={!!busy} onClick={()=>setReview(false)}>Back</button>}
      {!readOnly && !review && <button disabled={!!busy || !dirty} onClick={()=>submit("save")}><CloudUpload size={16}/>
        {busy==="save"?"Saving…":!dirty && revision?"Draft saved":"Save shared draft"}</button>}
      {(!readOnly || (!review && moves.length>0)) && <button className="primary" disabled={!!busy || !moves.length} onClick={()=>review?submit("publish"):setReview(true)}>
        {review?(busy?"Publishing…":"Publish Flight assignments"):"Review changes ("+moves.length+")"}</button>}
    </footer>}
    {leaving && <Drawer modal title="Save Flight changes?" onClose={()=>setLeaving(false)}>
      <footer className="actions"><button disabled={!!busy} onClick={leaving}>Discard edits</button>
        <button className="primary" disabled={!!busy} onClick={()=>submit("save")}>Save shared draft</button></footer>
    </Drawer>}
  </>;
}
