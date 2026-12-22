import React,{useEffect,useState} from "react";
import {ArrowRight,CloudUpload,Users} from "lucide-react";
import {api,name} from "./api";
import {Drawer} from "./components";
import {projectBoard} from "./flight-plan.mjs";
import {trainingWeekRange} from "./schedule.mjs";
import {handoffStatus} from "./handoff-status.mjs";
import FlightPlanner from "./FlightPlanner";
import "./semester-import.css";
import "./current-semester.css";

const path="/semester/current";
const pending=job=>job && !["done","failed"].includes(job.state);

export function useHandoff(enabled,busy,plans) {
  const [status,setStatus]=useState(null), [error,setError]=useState("");
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    if(!enabled || busy) return;
    const controller=new AbortController();
    let timer;
    async function read() {
      try {
        const result=await api(path,undefined,{signal:controller.signal});
        setStatus(result);
        setError("");
        if(pending(result.job)) timer=setTimeout(read,12000);
      } catch(e) {
        if(!controller.signal.aborted) setError(e.message);
      }
    }
    read();
    return ()=>{controller.abort();clearTimeout(timer);};
  },[enabled,busy,plans,attempt]);
  return {status:enabled?status:null,error,reload:()=>retry(n=>n+1)};
}

export function CurrentSemester({handoff,propose,refresh,current}) {
  const {status,error,reload}=handoff;
  const [board,setBoard]=useState(null), [review,setReview]=useState(null);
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
  return <section className="current-semester">
    {term && <div className="term-line">
      <div><strong>{term.label}</strong><span className="term-live">Active</span></div>
      <button onClick={()=>run(async()=>setBoard(await api(path+"?open=1")))} disabled={busy || !!waiting}>
        <Users size={16}/>Flight assignments</button>
    </div>}
    {plan && <div className="term-line">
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
        {progress.issue && <p>{ready && job.operation==="transition.accept"
          ? "Backup verified. Select Start "+plan.target+" to retry with this plan."
          : progress.detail}</p>}</div>
      <button onClick={reload}>Refresh</button></div>}
    {job?.state==="done" && Date.now()-job.updated<600000 && <div className="term-line" role="status">
      {progress.title}</div>}
    {(error || (issue && !review)) && <p className="error" role="alert">{error || issue} <button onClick={reload}>Refresh</button></p>}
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
    {board && <ActiveBoard data={board} close={()=>{setBoard(null);reload();}}/>}
  </section>;
}

function ActiveBoard({data,close}) {
  const {term,snapshot,basis}=data;
  const [revision,setRevision]=useState(data.revision);
  const [history,setHistory]=useState(()=>[{plan:data.flightPlan,moves:Object.fromEntries(data.moves.map(m=>[m.personId,m.flightId]))}]);
  const [review,setReview]=useState(false),[leaving,setLeaving]=useState(false);
  const [busy,setBusy]=useState(""), [error,setError]=useState("");
  const board=history.at(-1), locked=new Set();
  const base=Object.fromEntries(snapshot.people.map(p=>[p.personId,{flightId:p.flightId}]));
  const project=edits=>({...snapshot,people:snapshot.people.map(p=>({...p,...edits[p.personId]}))});
  const projection=projectBoard(snapshot,base,board,locked,{},project);
  const moves=snapshot.people.filter(p=>p.flightId!==projection.assignments[p.personId].flightId)
    .map(p=>({personId:p.personId,version:p.version,flightId:projection.assignments[p.personId].flightId}));
  const [saved,setSaved]=useState(()=>JSON.stringify(moves));
  const dirty=saved!==JSON.stringify(moves);
  const label=id=>projection.roster.flights.find(f=>f.flightId===id)?.displayLabel || "Unassigned";
  async function submit(action) {
    setBusy(action);setError("");
    try {
      const result=await api(path,{termId:term.termId,basis,revision,action,moves});
      if(action==="publish" || leaving) close();
      else {setRevision(result.revision);setSaved(JSON.stringify(moves));}
    } catch(e) {setError(e.message);setLeaving(false);setReview(false);}
    finally {setBusy("");}
  }
  function back(){
    if(busy) return;
    if(review) setReview(false);
    else if(dirty) setLeaving(true);
    else close();
  }
  return <Drawer modal title={term.label+" Flight Assignments"} onClose={back}>
    <div className="fields semester-import" data-review="true" key={review?"review":"edit"}>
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
        <FlightPlanner live snapshot={snapshot} jobs={[]} overrides={{}} locked={locked} board={board} projection={projection}
          commit={patch=>setHistory(old=>[...old.slice(-79),{...board,...patch}])}
          undo={()=>setHistory(old=>old.slice(0,-1))} canUndo={history.length>1}/>
      </div>}
    </div>
    <footer className="actions">
      <button disabled={!!busy} onClick={back}>{review?"Back":"Close"}</button>
      {!review && <button disabled={!!busy || !dirty} onClick={()=>submit("save")}><CloudUpload size={16}/>
        {busy==="save"?"Saving…":!dirty && revision?"Draft saved":"Save shared draft"}</button>}
      <button className="primary" disabled={!!busy || !moves.length} onClick={()=>review?submit("publish"):setReview(true)}>
        {review?(busy?"Publishing…":"Publish Flight assignments"):"Review changes ("+moves.length+")"}</button>
    </footer>
    {leaving && <Drawer modal title="Save Flight changes?" onClose={()=>setLeaving(false)}>
      <footer className="actions"><button disabled={!!busy} onClick={close}>Discard edits</button>
        <button className="primary" disabled={!!busy} onClick={()=>submit("save")}>Save shared draft</button></footer>
    </Drawer>}
  </Drawer>;
}
