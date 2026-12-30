import React,{useMemo,useState} from "react";
import {FileText,Sheet,TriangleAlert,Plus,NotebookText,Image,ZoomIn,ZoomOut,Check} from "lucide-react";
import {Drawer,Field,Table} from "./components";
import {api,name} from "./api";
import {alphabetic} from "./RosterViews";
import {importFields,previewSemesterRows} from "./semester-import.mjs";
import {activePeople,draftOffices,mergeAssignments} from "./oplan.mjs";
import {DraftActions} from "./SemesterDraft";
import AssignmentEditor,{MatchRow} from "./AssignmentEditor";
import FlightPlanner from "./FlightPlanner";
import LeadershipChart from "./LeadershipChart";
import {emptyPlan,projectBoard,planProblem,flightDutyTitle} from "./flight-plan.mjs";
import "./semester-import.css";

const labels={personId:"Cadet ID",cadet:"Full name",firstName:"First name",lastName:"Last name",
  flight:"Flight",squadron:"Squadron",role:"Duty title"};
const quantity=(n,unit)=>n+" "+unit+(n===1?"":"s");
function Diagrams({doc}) {
  const [source,setSource]=useState(null),[zoom,setZoom]=useState(1);
  if(!doc?.image && !doc?.flightImage)return null;
  return <div className="source-tools">
    {[["Wing diagram",doc.image],["Flight diagram",doc.flightImage]].map(([title,image])=>image ?
      <button key={title} type="button" onClick={()=>{setZoom(1);setSource({title,image});}}>
        <Image size={16} aria-hidden="true"/>{title}
      </button> : null)}
    {source && <Drawer modal title={source.title} onClose={()=>setSource(null)}>
      <div className="diagram-view">
        <div className="diagram-zoom">
          <button type="button" aria-label="Zoom out" disabled={zoom===1} onClick={()=>setZoom(zoom-1)}><ZoomOut size={18}/></button>
          <output>{zoom*100}%</output>
          <button type="button" aria-label="Zoom in" disabled={zoom===5} onClick={()=>setZoom(zoom+1)}><ZoomIn size={18}/></button>
        </div>
        <div className="diagram-canvas" data-fit={zoom===1} tabIndex={0}><img alt={source.title+" from the OPLAN"} src={source.image} style={{width:zoom*100+"%"}}/></div>
      </div>
    </Drawer>}
  </div>;
}

function ColumnMatcher({file,mapping,close,apply}) {
  const [next,setNext]=useState(mapping);
  const columns=["Skip",...file.headers.map((label,i)=>label || "Column "+(i+1))];
  return <Drawer modal title="Match columns" onClose={close}>
    <div className="column-matcher">
      <table>
        <thead><tr><th scope="col">Field</th>{columns.map((label,i)=><th key={i} scope="col">{label}</th>)}</tr></thead>
        <tbody>{Object.keys(importFields).map(field=><tr key={field}>
          <th scope="row">{labels[field]}</th>
          {columns.map((label,i)=><td key={i}><label>
            <input type="radio" name={field} aria-label={labels[field]+", "+label} checked={next[field]===i-1}
              onChange={()=>setNext({...next,[field]:i-1})}/>
          </label></td>)}
        </tr>)}</tbody>
      </table>
    </div>
    <footer className="actions">
      <button type="button" onClick={close}>Cancel</button>
      <button type="button" className="primary" onClick={()=>apply(next)}>Apply columns</button>
    </footer>
  </Drawer>;
}

export default function SemesterImport({snapshot,meta,onApply,onClose,target,initial,project,overrides,startFlights,draft,saveDraft,formDirty}) {
  const [file,setFile]=useState(initial?.file),[doc,setDoc]=useState(initial?.doc);
  const [error,setError]=useState(""),[mapping,setMapping]=useState(initial?.mapping||{});
  const [settings,setSettings]=useState(initial?.settings);
  const [matching,setMatching]=useState(false);
  const [review,setReview]=useState(!!initial || startFlights),[reading,setReading]=useState("");
  const [chart,setChart]=useState(initial?.chart),[useChart,setUseChart]=useState(initial?.useChart??!!meta.assistantAvailable);
  const [flightChart,setFlightChart]=useState(initial?.flightChart);
  const [clearOld,setClearOld]=useState(initial?.clearOld??true),[verified,setVerified]=useState(false);
  const [corrections,setCorrections]=useState(initial?.corrections||{});
  const [tab,setTab]=useState(startFlights || !initial?.doc?"flights":"leadership");
  const [query,setQuery]=useState("");
  const [editing,setEditing]=useState(null);
  const [history,setHistory]=useState([{board:initial?.board || {plan:emptyPlan,moves:{}},jobs:initial?.jobs||[]}]);
  const {board,jobs}=history.at(-1);
  const {plan}=board;
  function setJobs(next) {setHistory([{board,jobs:next}]);}
  function commit(patch,nextJobs=jobs) {
    setHistory(h=>[...h.slice(-49),{board:{...board,...patch},jobs:nextJobs}]);
    setVerified(false);
  }
  function undo() {setHistory(h=>h.slice(0,-1));setVerified(false);}
  function edit(job) {setEditing(job);}
  function save(job) {
    setVerified(false);
    commit({},jobs.includes(editing)?jobs.map(j=>j===editing?job:j):[...jobs,job]);
    setEditing(null);
  }
  const people=useMemo(()=>activePeople(snapshot).sort((a,b)=>name(a).localeCompare(name(b))),[snapshot]);
  const rows=useMemo(()=>file && review ? previewSemesterRows(file,mapping,snapshot,corrections) : [],[file,mapping,snapshot,review,corrections]);
  const omitted=useMemo(()=>new Set(plan.flights.filter(f=>f.omit).map(f=>f.id)),[plan]);
  const excluded=job=>omitted.has(job.flightId) || omitted.has(job.parentId);
  const included=useMemo(()=>jobs.filter(job=>!excluded(job)),[jobs,omitted]);
  const result=useMemo(()=>mergeAssignments(snapshot,rows,included,settings,clearOld),[snapshot,rows,included,settings,clearOld]);
  const [editingRow,setEditingRow]=useState(null);
  const correct=(row,id)=>{
    setVerified(false);
    setCorrections({...corrections,[row.number]:id});
    setEditingRow(null);
  };
  const reset=()=>{setError("");setReview(false);setVerified(false);setQuery("");setEditing(null);setEditingRow(null);};
  async function load(event,isOplan) {
    const upload=event.target.files?.[0];
    if(!upload) return;

    reset();

    event.target.value="";
    setReading("Reading "+upload.name+"…");
    if(isOplan) {setDoc(null);setChart(null);setFlightChart(null);setJobs([]);setSettings(null);}
    else {setFile(null);setCorrections({});}
    try {
      const {readOplan,readAssignments}=await import("./semester-files.mjs");
      if (isOplan) {
        const data=await readOplan(upload);
        setDoc({...data,filename:upload.name});
        setUseChart(!!(data.image && meta.assistantAvailable));
      } else {
        const data=await readAssignments(upload);
        setHistory([{board:{plan,moves:{},exclusions:board.exclusions},jobs}]);
        setFile({...data,filename:upload.name});
        setMapping(data.mapping);
      }
    } catch(e) {
      setError(e.message.startsWith("CSV_") ? "The file contains an invalid quoted cell or exceeds the row limit." : e.message);
    } finally {setReading("");}
  }
  async function preview() {
    reset();
    try {
      if(doc && !jobs.length) {
        setReading("Checking the current Wing organization…");
        const current=settings || await api("/wing-organization");
        if(!current.canEdit || current.termId!==snapshot.terms.find(t=>t.isCurrent)?.termId)
          throw Error("Check your Wing administrator access and reload the semester.");
        setSettings(current);
        let diagram=chart;
        if (useChart && doc.image && !diagram) {
          setReading("Reading the chart with OpenAI. This can take a minute…");
          diagram=(await api("/semester/chart",{image:doc.image})).positions;
          setChart(diagram);
        }
        let flights=flightChart;
        if (useChart && doc.flightImage && !flights) {
          setReading("Reading the separate Flight diagram with OpenAI…");
          flights=(await api("/semester/chart",{image:doc.flightImage,flight:true})).positions;
          setFlightChart(flights);
        }
        setJobs(draftOffices(doc,useChart && diagram || [],snapshot,useChart && flights || []));
      }
      setTab(doc?"leadership":file?"sheet":"flights");
      setReview(true);
    } catch(e) {setError(e.message);}
    finally {setReading("");}
  }
  const abbreviated=rows.some(r=>r.abbreviated);

  const selected=included.filter(j=>!j.skip);
  const firstIssue=selected.find(j=>result.errors.has(j));
  const vacant=selected.filter(j=>!j.seats.some(s=>s.personId!==":vacant")).length;
  const count=selected.reduce((n,j)=>n+j.seats.filter(s=>s.personId && s.personId!==":vacant").length,0);
  const locked=new Set(Object.keys(overrides).filter(id=>Object.hasOwn(overrides[id],"flightId")));
  for(const j of selected) if(j.flightId) for(const seat of j.seats) if(seat.personId)locked.add(seat.personId);
  const projection=projectBoard(snapshot,result.assignments,board,locked,overrides,project);
  const {assignments,roster,blocked}=projection;
  const flights=new Map(roster.flights.map(f=>[f.flightId,f]));
  const jobTitle=job=>flightDutyTitle(job.title,flights.get(job.flightId));
  const parents=included.filter(j=>!j.skip&&!j.id.endsWith(":deputy")).map(j=>({value:j.id,label:jobTitle(j)}));
  for (const p of [{value:"operations",label:"Operations Group Commander"},
    ...roster.squadrons.map(s=>({value:s.squadronId,label:s.displayLabel+" Squadron Commander"})),
    ...roster.flights.map(f=>({value:f.flightId,label:f.displayLabel+" Flight Commander"}))])
    if(!parents.some(parent=>parent.value===p.value)) parents.push(p);
  const missing=roster.people.filter(p=>!p.flightId && !blocked.has(p.personId));
  const problem=result.problem || planProblem(snapshot,plan) || projection.problem ||
    (roster.people.some(p=>p.active && omitted.has(p.flightId))?"A cadet is still assigned to an excluded Flight. Include that Flight or change the assignment.":"");
  const stop=!!problem || !!result.errors.size || ((!!doc || abbreviated) && !verified);
  const reviewJobs=jobs.filter(j=>j.skip || result.errors.has(j) || (j.notes.length && !j.reviewed) || excluded(j));
  // Render unresolved jobs even when links are incomplete. The original draft
  // still has to pass validation before it can leave the editor.
  const byId=new Map();
  for(const j of selected) if(!byId.has(j.id)) byId.set(j.id,j);
  const positions=useMemo(()=>{
    const seen=new Set();
    return result.organization?.positions.flatMap(p=>{
      if(seen.has(p.id)) return [];
      seen.add(p.id);
      return result.errors.get(byId.get(p.id))?.includes("loop") ? [{...p,parentId:"wing"}] : [p];
    });
  },[result]);
  function reviewPosition(id,node,compact) {
    const job=byId.get(id);
    if(!job) return null;
    const issue=result.errors.has(job);
    const unresolved=job.seats.filter(s=>!s.personId).map(s=>s.name || "Unmatched");
    const deputy=id.endsWith(":deputy");
    const occupants=node.assigned || node.people;
    const label=issue?"Needs correction":job.notes.length && !job.reviewed?"Source note":"";
    return <button className={compact?"review-job":(deputy?"command-deputy":"command-primary")+" review-job"}
      type="button" data-flag={issue?"issue":label?"note":undefined} aria-label={"Edit "+jobTitle(job)+(label?", "+label:"")}
      onClick={()=>edit(job)}>
      {!compact && job.code && <small className="office-symbol">{job.code}</small>}
      <strong>{compact?jobTitle(job):deputy?"Deputy":node.title}</strong>
      {!compact && occupants.map(p=><span className="command-occupant" key={p.personId}><span>{p.rank} </span>{name(p)}</span>)}
      {!compact && !occupants.length && !unresolved.length && <span className="office-unassigned">Vacant</span>}
      {unresolved.length>0 && <span>{unresolved.join(", ")}</span>}
      {label && <small className="review-flag">{issue?<TriangleAlert size={14}/>:<NotebookText size={14}/>}{label}</small>}
    </button>;
  }
  const remove=oplan=>{
    reset();
    if(oplan) {setDoc(null);setJobs([]);setChart(null);setFlightChart(null);setSettings(null);}
    else {setFile(null);setCorrections({});}
  };
  const state={file,doc,jobs,settings,mapping,chart,flightChart,useChart,clearOld,corrections,board,restoredKey:initial?.restoredKey,flightsFirst:tab==="flights"};
  const previewData={assignments,organization:result.organization,flightPlan:plan,excluded:[...blocked.keys()]};
  const edited=initial ? ["file","doc","jobs","mapping","clearOld","corrections","board"]
    .some(key=>initial[key]!==state[key]) : !!(file || doc || history.length>1);
  const [closing,setClosing]=useState(false);
  const close=()=>{
    if(draft.busy==="saving")return;
    if(review && edited && draft.enabled) setClosing(true);
    else onClose();
  };
  const section={flights:"Flight Assignments",leadership:"Leadership",sheet:"Flight Roster",review:"Assignment Review"};
  const heading=(doc?.term || target || "Semester")+" "+section[tab];
  const positionCount=doc?.saved ? jobs.length : doc?.positions.length;
  return <Drawer modal title={review?heading:"Import semester assignments"} onClose={close}>
    <div className="fields semester-import" data-review={review} key={review?"review":"files"}>
      {!review ? <>
        <h3>Upload one or both files</h3>
        <div className="import-grid">
          <div className="import-upload">
            <FileText aria-hidden="true"/>
            {doc ? <h3>OPLAN</h3> : <Field label="OPLAN" type="file" accept=".docx,.png,.jpg,.jpeg" disabled={!!reading} onChange={e=>load(e,true)}/>}
            {doc ? <><strong>{doc.filename}</strong><p>{doc.term && <span>{doc.term} </span>}{positionCount ? quantity(positionCount,"position") : "Chart only"}</p>
              <div className="source-tools"><Diagrams doc={doc}/>
                <button disabled={!!reading} onClick={()=>remove(true)}>Remove OPLAN</button></div></> :
              <p>Word document (.docx) or chart image (PNG, JPEG)</p>}
          </div>
          <div className="import-upload">
            <Sheet aria-hidden="true"/>
            {file ? <h3>Flight assignments</h3> : <Field label="Flight assignments" type="file" accept=".xlsx,.csv,.tsv" disabled={!!reading} onChange={e=>load(e,false)}/>}
            {file ? <><strong>{file.filename}</strong><p>{quantity(file.data.length,"row")}{file.sheet && " from "+file.sheet}</p>
              <div className="source-tools">
                <button type="button" disabled={!!reading} onClick={()=>setMatching(true)}>Match columns</button>
                <button disabled={!!reading} onClick={()=>remove(false)}>Remove spreadsheet</button>
              </div></> :
              <p>Excel, CSV or TSV with Name and Flight columns, or one column per Flight.</p>}
          </div>
        </div>
        {doc?.image && <>
          {meta.assistantAvailable ? <label className="import-check"><input type="checkbox" checked={useChart} disabled={!!reading || !doc.positions.length}
            onChange={e=>{setJobs([]);setUseChart(e.target.checked);}}/>Read the {doc.flightImage?"Wing and Flight diagrams":"Wing diagram"} with OpenAI. This sends the images, including names and ranks, to OpenAI.</label> :
            <p>Chart reading is unavailable for this account. {doc.positions.length?"Review the positions table and duty descriptions.":"This OPLAN needs chart reading."}</p>}
        </>}
        {file && matching && <ColumnMatcher file={file} mapping={mapping} close={()=>setMatching(false)} apply={next=>{
          if(next!==mapping){setCorrections({});setMapping(next);}
          setMatching(false);
        }}/>}
        {error && <p className="error" role="alert">{error}</p>}
        {reading && <p role="status">{reading}</p>}
      </> : <>
        <div className="review-bar">
          <nav aria-label="Review semester assignments">
            {doc && <button type="button" aria-pressed={tab==="leadership"} onClick={()=>setTab("leadership")}>Leadership</button>}
            {doc || file ? <button type="button" aria-pressed={tab==="flights"} onClick={()=>setTab("flights")}>Flights <span className="wide-label">{missing.length} unassigned</span></button> :
              <div className="planner-progress"><strong>{roster.people.length-blocked.size-missing.length} of {roster.people.length-blocked.size} assigned</strong>
                <progress aria-label="Flight assignments" value={roster.people.length-blocked.size-missing.length} max={roster.people.length-blocked.size || 1}/></div>}
            {doc && <button type="button" aria-pressed={tab==="review"} onClick={()=>setTab("review")}>Review <span>{reviewJobs.length}</span></button>}
            {file && <button type="button" aria-pressed={tab==="sheet"} onClick={()=>setTab("sheet")}>Spreadsheet {rows.some(r=>r.error) && <TriangleAlert size={15} aria-label="Check rows"/>}</button>}
          </nav>
          <DraftActions compact draft={draft} dirty={edited || formDirty} onSave={()=>saveDraft(state,tab==="flights",previewData)}/>
          {doc && tab==="leadership" && <button type="button" aria-label="Add position" onClick={()=>edit({id:"job:"+crypto.randomUUID(),title:"",code:"",source:"Manual",parentId:"wing",seats:[],notes:[]})}><Plus size={16}/><span className="wide-label">Add position</span></button>}
        </div>
        {doc?.term && target && doc.term!==target && <p className="error">The OPLAN says {doc.term}. Your plan is for {target}. Check the semester before continuing.</p>}
        {problem && <p role="alert" className="error">{problem}</p>}
        <div className="import-summary" data-clear={!result.errors.size}>
          <div className="placement-totals" role="status">
            {doc && <><span>{quantity(selected.length,"position")}</span><span>{quantity(count,"matched appointment")}</span><span>{vacant} vacant</span></>}
            {file && <span>{quantity(rows.length,"spreadsheet row")}</span>}
            {!!result.errors.size && <span className="import-block">{result.errors.size} to fix</span>}
          </div>
          {firstIssue && tab!=="review" ? <button className="import-jump" type="button" onClick={()=>edit(firstIssue)}>Review {jobTitle(firstIssue) || "position"}</button> :
            tab!=="sheet" && rows.some(r=>r.error) && <button type="button" onClick={()=>setTab("sheet")}>Review spreadsheet errors</button>}
        </div>
        {!!jobs.filter(excluded).length && <p className="import-note">{quantity(jobs.filter(excluded).length,"position")} excluded with their Flight. Reinclude the Flight to restore them.</p>}
        {tab==="leadership" && doc && <>
          <LeadershipChart roster={roster} draftPositions={positions} query={query} onQueryChange={setQuery} reviewPosition={reviewPosition}/>
        </>}
        {tab==="flights" && <FlightPlanner jobs={jobs} overrides={overrides} snapshot={snapshot}
          projection={projection} locked={locked} board={board} commit={commit} edit={edit} undo={undo} canUndo={history.length>1}/>}
        {tab==="sheet" && <div>
          <h3>Flight assignments and spreadsheet duties</h3>
          <Table headers={["Row","Source","Cadet","Squadron","Flight","Duty title","Review"]}>
            {rows.map(row=><tr key={row.number}>
              <td>{row.number}</td><td>{row.sourceName}</td>
              <td><button type="button" onClick={()=>setEditingRow(row)}>{row.personId ? row.cadet : "Find cadet"}</button></td>
              <td>{row.squadron}</td><td>{flights.get(row.changes.flightId)?.displayLabel || row.flight}</td>
              <td>{flightDutyTitle(row.role,flights.get(row.changes.flightId))}</td>
              <td className={row.error?"error":""}>{row.error || (row.abbreviated ? "Check short name" : "Ready")}</td>
            </tr>)}
          </Table>
        </div>}
        {tab==="review" && doc && <div className="source-review">
          <section className="review-notes">
            <div className="review-heading"><h3>Corrections and source notes</h3><Diagrams doc={doc}/></div>
            {!reviewJobs.length && <p className="review-complete"><Check size={17}/>No corrections needed</p>}
            {reviewJobs.map(job=><button type="button" className="review-line" disabled={excluded(job)} key={jobs.indexOf(job)} onClick={()=>{
              if(job.skip){setVerified(false);setJobs(jobs.map(j=>j===job?{...j,skip:false}:j));}else edit(job);
            }}>
              <strong>{jobTitle(job)}</strong><span className={result.errors.has(job)?"import-block":""}>{excluded(job)?"Excluded with its Flight":job.skip?"Restore skipped position":result.errors.get(job) || job.notes.join(" ") || "Check the Flight."}</span>
            </button>)}
          </section>
          {!!result.outgoing.length && <section className="previous-duties">
            <h3>Previous duty titles <span>{result.outgoing.length}</span></h3>
            <dl>{[...result.outgoing].sort(alphabetic).map(p=><div key={p.personId}>
              <dt>{name(p)}</dt><dd>{p.role}</dd>
            </div>)}</dl>
          </section>}
        </div>}
      </>}
    </div>
    <footer className="actions">
      <button type="button" onClick={review?reset:onClose}>{review?"Back":"Cancel"}</button>
      {review && <div className="import-confirm">
        {!!missing.length && tab!=="flights" && <span>{missing.length} unassigned</span>}
        {doc && !!result.outgoing.length && <label className="import-check"><input type="checkbox" checked={clearOld}
          onChange={e=>{setVerified(false);setClearOld(e.target.checked);}}/>Clear previous duty titles for {quantity(result.outgoing.length,"cadet")} without new appointments.</label>}
        {doc && <label className="import-check"><input type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/>I checked the assignments and reporting lines for activation.</label>}
        {abbreviated && !doc && <label className="import-check"><input type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/>I checked the matches for abbreviated names against the Flight roster.</label>}
      </div>}
      {review ? <button className="primary" type="button" disabled={stop || !!draft.busy}
        onClick={()=>onApply(previewData,state)}>Add assignments to plan</button> :
        <button type="button" className="primary" disabled={!!reading || (!file&&!doc && !startFlights && !initial) || (doc && !positionCount&&!useChart)} onClick={preview}>Preview assignments</button>}
    </footer>
    {closing && <Drawer modal title="Unsaved assignments" onClose={()=>setClosing(false)}>
      <footer className="actions draft-close">
        <button type="button" disabled={!!draft.busy} onClick={()=>setClosing(false)}>Keep editing</button>
        <button type="button" disabled={!!draft.busy} onClick={onClose}>Discard edits</button>
        {!draft.needsOpen && <button type="button" className="primary" disabled={!!draft.busy} onClick={async()=>{
          const saved=await saveDraft(state,tab==="flights",previewData);
          setClosing(false);
          if(saved) onClose();
        }}>Save and close</button>}
      </footer>
    </Drawer>}
    {editing && <AssignmentEditor job={editing} adding={!jobs.includes(editing)} problem={result.errors.get(editing)}
      people={people} parents={parents} close={()=>setEditing(null)} save={save}/>}
    {editingRow && <MatchRow row={editingRow} people={people} close={()=>setEditingRow(null)} correct={id=>correct(editingRow,id)}/>}
  </Drawer>;
}
