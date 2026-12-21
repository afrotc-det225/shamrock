import React, {useEffect, useRef, useState} from "react";
import {api} from "./api";
import runnerUrl from "./assistant-sandbox.js?worker&url";
import { runnable } from "../hosted/maintenance.mjs";

export function MaintenanceProposal({proposal:p,autoTest=false,onRevise}) {
  const [results,setResults] = useState(null), [status,setStatus] = useState("");
  const active = useRef(null);
  useEffect(()=>()=>active.current?.(),[]);
  const run = () => {
    const basename = runnerUrl.split("/").pop();
    const worker = new Worker("/api/assistant-runner/" + basename,{type:"module"});
    const stop = () => {clearTimeout(timer);worker.terminate();active.current=null;};
    const fail = () => {stop();setStatus("Test runner unavailable or timed out.");};
    const timer = setTimeout(fail,10000);
    active.current=stop;
    worker.onmessage = e => {stop();setResults(e.data);setStatus("");};
    worker.onerror = fail;
    setStatus("Running…"); worker.postMessage(p);
  };
  useEffect(()=>{
    if(autoTest && Object.hasOwn(runnable,p.area))run();
    return ()=>active.current?.();
  },[autoTest,p]);
  const [job,setJob]=useState({state:"loading"});
  const [posting,setPosting]=useState(false);
  const [refreshKey,setRefreshKey]=useState(0);
  const [confirmed,setConfirmed]=useState(null);
  const testState=job.state;
  async function submit(action){
    if(posting)return;
    setPosting(true);setStatus("");setConfirmed(null);
    try{
      setJob(await api("/chat/repository-test",{id:p.jobId,[action]:true}));
    }catch(e){setStatus(e.message);}
    finally{setPosting(false);setRefreshKey(k=>k+1);}
  }
  useEffect(()=>{
    if(!p.jobId || posting)return;
    const controller=new AbortController();
    let timer,reading=false;
    async function refresh(){
      if(document.hidden || reading)return;
      reading=true;
      let result;
      try{result=await api("/chat/repository-test?id="+encodeURIComponent(p.jobId),undefined,{signal:controller.signal});}
      catch{result={state:"unavailable"};}
      reading=false;
      if(controller.signal.aborted)return;
      setJob(result);
      if(["queued","running","approved","publishing","deploy_requested","deploying","installing","google_requested","unavailable"].includes(result.state))timer=setTimeout(refresh,10000);
    }
    function visible(){clearTimeout(timer);if(!document.hidden)refresh();}
    refresh();
    document.addEventListener("visibilitychange",visible);
    return ()=>{controller.abort();clearTimeout(timer);document.removeEventListener("visibilitychange",visible);};
  },[p.jobId,refreshKey,posting]);
  const where = {
    "Wing overview":"/overview","Wing charts":"/overview","Wing reporting and historical comparisons":"/overview",
    "Birthday agenda":"/overview","Excusal queue":"/excusals","Excusals page":"/excusals","Excusal permissions":"/excusals",
    "Cadet profile fields":"/me/profile","Cadet profile and submissions":"/me/profile","Cadet sorting":"/cadets",
    "Cadet directory and Leadership":"/cadets","Directory roster views":"/cadets","Attendance matrix":"/attendance",
    "Attendance page":"/attendance","Attendance corrections":"/attendance","Event management page":"/events",
    "Semester planner":"/semester","Semester transitions":"/semester",
  };
  const [suite,check]=job.stage?.split("/") ?? [];
  const checkName={repository:"repository tests",panel:"panel tests and build",browser:"browser checks",worker:"server build"}[check];
  const stage=checkName && (suite==="baseline"?"current release":"proposed change")+" · "+checkName;
  const labels={
    loading:"Checking status…",queued:"Waiting for repository checks",running:stage ? "Checking the "+stage : "Running repository checks",passed:"Repository checks passed",
    approved:job.production?"Waiting to publish the branch":"Waiting for the staging update",
    publishing:job.production?"Publishing the branch":"Updating staging",
    google_requested:"Waiting for the Google adapter publisher",installing:"Updating and checking the Google adapter",
    private:"This change may contain private information. It was not published.",
    publish_failed:"GitHub could not confirm the branch. No deployment was requested.",
    deploy_requested:"Waiting for the production publisher",deploying:"Updating and verifying the production website",
    live:job.production?"Live on the production website":"Live on staging",
    failed:stage ? "Checks failed. Last reported step was the "+stage+"." : "Repository checks failed. The runner returned no error details.",expired:"This change has expired.",
    native:"This change needs a separate Google Sheets or Forms update.",
    outdated:"The website has changed since these checks. Ask for a fresh version.",
    release_failed:"The update could not be verified. Check the website before trying again.",
    review:job.primary?"This change needs separate review. Request Google and website changes separately.":"Published for engineering review. This change needs a separate release.",published:"Published to a review branch",unavailable:"Update status unavailable",cancelled:"Cancelled",
  };
  const files=new Map();
  for(const edit of p.edits ?? [p]){
    if(!files.has(edit.path))files.set(edit.path,[]);
    files.get(edit.path).push(edit);
  }
  const approval=testState==="passed" ? (job.production ?
    ["publishBranch","I reviewed the diff for private data and approve making this code public on GitHub.","Publish review branch"] :
    ["publishWebsite","I approve publishing this code publicly and updating the staging website.","Update staging"]) :
    testState==="published" && job.canDeploy ?
      ["deployProduction","I approve deploying this tested branch to the production SHAMROCK website.","Update production website"] : null;
  return <section className="code-change" aria-label="Website change">
    <details>
      <summary>Review {files.size} {files.size===1?"file":"files"} <small>Based on {p.commit?.slice(0,10)}</small></summary>
      {p.inspected?.length>0 && <p className="hint">Read {p.inspected.length} source {p.inspected.length===1?"file":"files"} in {p.steps} {p.steps===1?"step":"steps"}.</p>}
      {[...files].map(([path,edits])=><div key={path}>
        <strong>{!edits[0].before && "New file · "}{path}</strong>
        {edits.map((edit,i)=><pre key={i}>{edit.before && <del>{edit.before}</del>}{edit.after && <ins>{edit.after}</ins>}</pre>)}
      </div>)}
    </details>
    {job.automatic && ["queued","running","approved","publishing"].includes(testState) &&
      <p className="hint">After checks pass, SHAMROCK will publish the code to GitHub and deploy it to production.</p>}
    {p.jobId && <p role="status">{labels[testState] ?? "Checking update status"}</p>}
    {p.jobId===undefined && <p>This is a draft. Only the configured owner can queue repository checks.</p>}
    {testState==="unavailable" && <button onClick={()=>setRefreshKey(k=>k+1)}>Check again</button>}
    {testState==="failed" && onRevise && <button onClick={onRevise}>Revise change</button>}
    {testState==="live" && <a href={where[p.area] ?? "/overview"}>Open updated page</a>}
    {job.primary && job.revision && <a href={"https://github.com/afrotc-det225/shamrock/commit/"+job.revision} target="_blank" rel="noreferrer">View GitHub changes</a>}
    {!job.primary && ["published","review"].includes(testState) && <a href={"https://github.com/afrotc-det225/shamrock-staging-runner/tree/proposals/"+p.jobId} target="_blank" rel="noreferrer">Open tested branch</a>}
    {testState==="published" && !job.canDeploy && <p>The production publisher is disabled. The website is unchanged.</p>}
    {approval && <div className="change-approval">
      <label><input type="checkbox" checked={confirmed===approval[0]} onChange={e=>setConfirmed(e.target.checked?approval[0]:null)}/>{approval[1]}</label>
      <button disabled={posting || confirmed!==approval[0]} onClick={()=>submit(approval[0])}>{approval[2]}</button>
    </div>}
    {(["queued","approved","google_requested"].includes(testState) || (job.primary && testState==="running") || (testState==="deploy_requested" && job.target!=="google")) && <button disabled={posting} onClick={()=>submit("cancel")}>Cancel queued work</button>}
    {p.jobId===null && <p>The daily repository test allowance has been used.</p>}
    {Object.hasOwn(runnable,p.area) ? <button disabled={status==="Running…"} onClick={run}>Test with fictional data</button>
      : null}
    {Object.hasOwn(runnable,p.area) && !p.example && <p>The model supplied no runnable example for the requested behavior. Only regression cases are available.</p>}
    {status && <p role="status">{status}</p>}
    {results && <table><thead><tr><th>Check</th><th>Released code</th><th>Proposal</th></tr></thead>
      <tbody>{results.map(r=><tr key={r.name}><td>{r.name}</td><td>{r.baseline}</td><td>{r.candidate}</td></tr>)}</tbody></table>}
  </section>;
}
