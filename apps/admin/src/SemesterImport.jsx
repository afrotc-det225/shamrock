import React,{useMemo,useState,useRef} from "react";
import {FileText,Sheet} from "lucide-react";
import {Drawer,Field,Select,Table} from "./components";
import {api,name} from "./api";
import {importFields,previewSemesterRows} from "./semester-import.mjs";
import {activePeople,draftOffices,mergeAssignments} from "./oplan.mjs";
import "./semester-import.css";

const labels={personId:"Cadet ID",cadet:"Full name",firstName:"First name",lastName:"Last name",
  flight:"Flight",squadron:"Squadron",role:"Duty title"};
const quantity=(n,unit)=>n+" "+unit+(n===1?"":"s");
const emptySeat=()=>({name:"",personId:"",rank:""});

// Show the parsed hierarchy before any Directory matches are accepted.
// Walk each row at most once, even while a duplicate or cycle is being corrected.
function ReportingLines({jobs,people,errors,edit}) {
  const seen=new Set(), lines=[];
  function visit(job,level) {
    if(seen.has(job)) return;
    seen.add(job);
    const seats=job.seats.filter(s=>s.personId!==":vacant").map(s=>{
      const person=people.find(p=>p.personId===s.personId);
      return person ? name(person) : (s.name || "Unmatched")+" (check match)";
    });
    lines.push(<li key={lines.length} data-level={Math.min(level,4)}>
      <button type="button" onClick={()=>edit(job)}>
        <strong>{job.title || "New duty title"}</strong> <small>{job.code}</small>
        <span>{seats.join(" · ") || "Vacant"}{errors.has(job) && " · Needs correction"}</span>
      </button>
    </li>);
    for(const report of jobs) if(report.parentId===job.id) visit(report,level+1);
  }
  for(const job of jobs) if(!job.parentId) visit(job,0);
  for(const job of jobs) if(!seen.has(job)) visit(job,0);
  return <ol className="import-outline" aria-label="OPLAN reporting lines">{lines}</ol>;
}

function Office({job,problem,people,parents,change,officeRef}) {
  const [open,setOpen]=useState(false);
  const updateSeat=(index,patch)=>change({seats:job.seats.map((s,i)=>i===index?{...s,...patch}:s)});
  const supervisor=parents.find(p=>p.value===job.parentId);
  return <details ref={officeRef} className="import-office" data-issue={!!problem} onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>
      <span>{job.title || "New duty title"} {job.skip ? " (skipped)" : ""}</span>
      <small>{[job.code,supervisor && "Reports to "+supervisor.label,job.source].filter(Boolean).join(" · ")}</small>
      {!job.skip && <span className="import-seats">{job.seats.map((s,i)=>{
        const person=people.find(p=>p.personId===s.personId);
        return <span key={i}>{person ? [s.rank,name(person)].filter(Boolean).join(" ") :
          s.personId===":vacant" ? "Vacant" : (s.name || "Unmatched")+" — choose a cadet"}</span>;
      })}{!job.seats.length && "Vacant"}</span>}
      {!job.skip && !!job.notes.length && <small className="import-note">{job.notes.join(" ")}</small>}
      {problem && <small className="import-block">{problem}</small>}
    </summary>
    {open && <div className="import-edit">
      <p>{job.source} · {job.original} {job.group && "("+job.group+")"}</p>
      {job.chart && <p>Diagram · {job.chart.title} {job.chart.code} {job.chart.reportsTo && " · Reports to "+job.chart.reportsTo}</p>}
      {job.duty && <p>Duty description reports to {job.duty}.</p>}
      {!job.skip && <>
        <div className="import-grid">
          {!job.fixed && <Field label="Duty title" value={job.title} maxLength={120} onChange={e=>change({title:e.target.value})}/>}
          <Field label="Office symbol" value={job.code} maxLength={64} onChange={e=>change({code:e.target.value})}/>
          {!job.fixed && <Select label="Reports to" options={[{label:"Choose an office",value:""},...parents.filter(p=>p.value!==job.id)]}
            value={parents.some(p=>p.value===job.parentId)?job.parentId:""} onChange={parentId=>change({parentId})}/>}
        </div>
        {job.seats.map((seat,i)=><div className="import-grid" key={i}>
          {!seat.personId && seat.candidateId && <p className="import-candidate">
            Same surname in the Directory · {people.filter(p=>p.personId===seat.candidateId).map(p=>name(p)+" · "+p.asYear)}
          </p>}
          <Select label={seat.name ? "Match "+seat.name : "Assign cadet"} value={seat.personId} onChange={personId=>updateSeat(i,{personId})}
            options={[{label:"Choose a cadet",value:""},{label:"Leave vacant",value:":vacant"},
              ...people.map(p=>({value:p.personId,label:name(p)+" · "+p.asYear+" · "+p.personId.slice(-6)}))]}/>
          <Field label="Rank" placeholder="Keep current" value={seat.rank} maxLength={24} onChange={e=>updateSeat(i,{rank:e.target.value})}/>
        </div>)}
      </>}
      <div className="section-actions">
        {!job.skip && <button type="button" onClick={()=>change({seats:[...job.seats,emptySeat()]})}>Add cadet</button>}
        {job.id!=="wing" && <button type="button" onClick={()=>change({skip:!job.skip})}>{job.skip?"Restore position":"Skip position"}</button>}
      </div>
    </div>}
  </details>;
}

export default function SemesterImport({snapshot,meta,onApply,onClose,target,initial}) {
  const [file,setFile]=useState(initial?.file),[doc,setDoc]=useState(initial?.doc);
  const [error,setError]=useState(""),[mapping,setMapping]=useState(initial?.mapping||{});
  const [jobs,setJobs]=useState(initial?.jobs||[]),[settings,setSettings]=useState(initial?.settings);
  const [review,setReview]=useState(!!initial),[reading,setReading]=useState("");
  const [chart,setChart]=useState(initial?.chart),[useChart,setUseChart]=useState(initial?.useChart??!!meta.assistantAvailable);
  const [flightChart,setFlightChart]=useState(initial?.flightChart);
  const [clearOld,setClearOld]=useState(initial?.clearOld??true),[verified,setVerified]=useState(false);
  const [corrections,setCorrections]=useState(initial?.corrections||{});
  const [filter,setFilter]=useState("all");
  const offices=useRef([]);
  const outline=useRef(null);
  function edit(job) {
    const index=jobs.indexOf(job);
    if(outline.current) outline.current.open=false;
    setFilter("all");
    requestAnimationFrame(()=>{
      const office=offices.current[index];
      if (!office) return;
      office.open=true;
      office.querySelector("summary").focus({preventScroll:true});
      office.scrollIntoView({block:"start"});
    });
  }
  const people=useMemo(()=>activePeople(snapshot).sort((a,b)=>name(a).localeCompare(name(b))),[snapshot]);
  const rows=useMemo(()=>file && review ? previewSemesterRows(file,mapping,snapshot,corrections) : [],[file,mapping,snapshot,review,corrections]);
  const result=useMemo(()=>mergeAssignments(snapshot,rows,jobs,settings,clearOld),[snapshot,rows,jobs,settings,clearOld]);
  const [editingRow,setEditingRow]=useState(null);
  const personOptions=()=>[{value:"",label:"Choose a cadet"},...people.map(p=>({value:p.personId,label:name(p)+" · "+p.asYear+" · "+p.personId.slice(-6)}))];
  const correct=(row,id)=>{
    setVerified(false);
    setCorrections({...corrections,[row.number]:id});
    setEditingRow(null);
  };
  const parents=jobs.filter(j=>!j.skip&&!j.id.endsWith(":deputy")).map(j=>({value:j.id,label:j.title}));
  for (const p of [{value:"operations",label:"Operations Group Commander"},
    ...snapshot.squadrons.map(s=>({value:s.squadronId,label:s.label+" Squadron Commander"})),
    ...snapshot.flights.map(f=>({value:f.flightId,label:f.label+" Flight Commander"}))])
    if(!parents.some(parent=>parent.value===p.value)) parents.push(p);
  const reset=()=>{setError("");setReview(false);setVerified(false);setFilter("all");setEditingRow(null);};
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
      setReview(true);
    } catch(e) {setError(e.message);}
    finally {setReading("");}
  }
  const abbreviated=rows.some(r=>r.abbreviated);
  const stop=!!result.problem || !!result.errors.size || ((!!doc || abbreviated) && !verified);
  const selected=jobs.filter(j=>!j.skip);
  const firstIssue=selected.find(j=>result.errors.has(j));
  const vacant=selected.filter(j=>!j.seats.some(s=>s.personId!==":vacant")).length;
  const count=selected.reduce((n,j)=>n+j.seats.filter(s=>s.personId && s.personId!==":vacant").length,0);
  const visible=j=>filter==="all" || (filter==="issues" ? result.errors.has(j) : !j.skip && !!j.notes.length);
  const remove=oplan=>{
    reset();
    if(oplan) {setDoc(null);setJobs([]);setChart(null);setFlightChart(null);setSettings(null);}
    else {setFile(null);setCorrections({});}
  };
  return <Drawer modal title="Import semester assignments" onClose={onClose}>
    <div className="fields semester-import" key={review?"review":"files"}>
      {!review ? <>
        <p>Choose either file or both. You’ll review the new Wing organization before adding it to the plan.</p>
        <div className="import-grid">
          <div className="import-upload">
            <FileText aria-hidden="true"/>
            {doc ? <h3>OPLAN</h3> : <Field label="OPLAN" type="file" accept=".docx,.png,.jpg,.jpeg" disabled={!!reading} onChange={e=>load(e,true)}/>}
            {doc ? <><strong>{doc.filename}</strong><p>{doc.term && doc.term+" · "}{doc.positions.length ? quantity(doc.positions.length,"position")+" in tables" : "Chart only"}</p>
              <button disabled={!!reading} onClick={()=>remove(true)}>Remove OPLAN</button></> :
              <p>In Google Docs, choose File → Download → Microsoft Word (.docx). You can also use a PNG or JPEG chart.</p>}
          </div>
          <div className="import-upload">
            <Sheet aria-hidden="true"/>
            {file ? <h3>Flight assignments</h3> : <Field label="Flight assignments" type="file" accept=".xlsx,.csv,.tsv" disabled={!!reading} onChange={e=>load(e,false)}/>}
            {file ? <><strong>{file.filename}</strong><p>{file.sheet && file.sheet+" · "}{quantity(file.data.length,"row")}</p>
              <button disabled={!!reading} onClick={()=>remove(false)}>Remove spreadsheet</button></> :
              <p>Use the first visible Excel sheet, CSV or TSV with Name and Flight columns, or one column per Flight.</p>}
          </div>
        </div>
        {doc?.image && <>
          <details><summary>View chart from OPLAN</summary><img src={doc.image} alt="Wing chart from the selected OPLAN"/>{doc.flightImage && <img src={doc.flightImage} alt="Flight diagram from the selected OPLAN"/>}</details>
          {meta.assistantAvailable ? <label className="import-check"><input type="checkbox" checked={useChart} disabled={!!reading || !doc.positions.length}
            onChange={e=>{setJobs([]);setUseChart(e.target.checked);}}/>Read the {doc.flightImage?"Wing and Flight diagrams":"Wing diagram"} with OpenAI. Preview sends only the chart {doc.flightImage?"images":"image"}, including names and ranks. The document and spreadsheet stay in your browser.</label> :
            <p>Chart reading is unavailable for this account. {doc.positions.length?"Review the positions table and duty descriptions.":"This OPLAN needs chart reading."}</p>}
        </>}
        {doc && !doc.image && <p>No diagram detected. Preview uses the positions table and duty descriptions.</p>}
        {file && <details><summary>Match spreadsheet columns</summary><div className="import-grid">{Object.keys(importFields).map(field=><Select key={field} label={labels[field]}
          disabled={!!reading} value={String(mapping[field])} options={[{value:"-1",label:"Skip column"},...file.headers.map((label,index)=>({value:String(index),label:label || "Column "+(index+1)}))]}
          onChange={value=>{setCorrections({});setMapping({...mapping,[field]:Number(value)});}}/>)}</div></details>}
        {error && <p className="error" role="alert">{error}</p>}
        {reading && <p role="status">{reading}</p>}
      </> : <>
        <h3>{doc?.term || target || "Semester"} review</h3>
        {doc?.term && target && doc.term!==target && <p className="error">The OPLAN says {doc.term}. Your plan is for {target}. Check the semester before continuing.</p>}
        {result.problem && <p role="alert" className="error">{result.problem}</p>}
        <p role="status">{doc && quantity(selected.length,"position")+" · "+quantity(count,"matched appointment")+" · "+vacant+" vacant · "}{file && quantity(rows.length,"spreadsheet row")+" · "}{result.errors.size ? result.errors.size+" to fix" : "Matches ready for review"}</p>
        {doc && <>
          {firstIssue && <button className="import-jump" type="button" onClick={()=>edit(firstIssue)}>Review {firstIssue.title || "position"} →</button>}
          <details ref={outline}><summary>Preview reporting lines</summary>
            <p>Choose an office to review its assignments. Unmatched names stay open for correction.</p>
            <ReportingLines jobs={selected} people={people} errors={result.errors} edit={edit}/>
          </details>
        </>}
        {!!rows.length && <details open={abbreviated || rows.some(r=>r.error)}><summary>Flight assignments and spreadsheet duties</summary>
          <p>Match unknown names here. For other errors, correct the spreadsheet or adjust the column mapping.</p>
          <Table headers={["Row","Source","Cadet","Squadron","Flight","Duty title","Review"]}>
            {rows.map(row=><tr key={row.number}>
              <td>{row.number}</td><td>{row.sourceName}</td>
              <td>{editingRow===row.number ? <Select label={"Match "+row.sourceName} value={row.personId||""}
                options={personOptions()} onChange={id=>correct(row,id)}/> :
                <button type="button" onClick={()=>setEditingRow(row.number)}>{row.personId ? row.cadet : "Choose a cadet"}</button>}</td>
              <td>{row.squadron || "—"}</td><td>{row.flight || "—"}</td><td>{row.role || "—"}</td>
              <td>{row.error || (row.abbreviated ? "Check short name" : "Ready")}</td>
            </tr>)}
          </Table>
        </details>}
        {abbreviated && !doc && <label className="import-check"><input type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/>I checked the matches for abbreviated names against the Flight roster.</label>}
        {!!result.missing.length && <details><summary>{quantity(result.missing.length,"cadet")} {result.missing.length===1?"keeps":"keep"} the current Flight</summary>
          <p>{result.missing.map(name).join(", ")}</p></details>}
        {doc && <>
          {doc.image && <details><summary>Check the source diagram</summary><img src={doc.image} alt="Wing chart from the selected OPLAN"/>{doc.flightImage && <img src={doc.flightImage} alt="Flight diagram from the selected OPLAN"/>}</details>}
          <p>Open a position to correct its assignments. {doc.positions.length>0 && useChart && "The positions table takes priority when the diagram differs. "}Check abbreviated names, ranks and reporting lines.</p>
          {useChart && <p className="import-note">The diagram was read with OpenAI. Check the source for missing names and transcription errors.</p>}
          <Select label="Show positions" value={filter} options={[{value:"all",label:"All positions"},{value:"issues",label:"Needs correction"},{value:"notes",label:"Source notes"}]} onChange={setFilter}/>
          {jobs.map((job,i)=>visible(job) && <Office key={i} officeRef={el=>{offices.current[i]=el;}} job={job} people={people} parents={parents} problem={result.errors.get(job)}
            change={patch=>{setVerified(false);setJobs(jobs.map(j=>j===job?{...j,...patch}:j));}}/>)}
          <button onClick={()=>{setFilter("all");setVerified(false);setJobs([...jobs,{id:"job:"+crypto.randomUUID(),title:"",code:"",source:"Manual",parentId:"wing",seats:[],notes:[]}]);}}>Add position</button>
          {!!result.outgoing.length && <>
            <details><summary>{quantity(result.outgoing.length,"cadet")} {result.outgoing.length===1?"has":"have"} no new appointment</summary>
              {result.outgoing.map(p=><p key={p.personId}>{name(p)} · {p.role}</p>)}</details>
            <label className="import-check"><input type="checkbox" checked={clearOld} onChange={e=>{setVerified(false);setClearOld(e.target.checked);}}/>Clear these previous duty titles at activation.</label>
          </>}
          <label className="import-check"><input type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/>I checked the assignments, vacancies and reporting lines. Replace the cadet staff chart when this semester activates.</label>
        </>}
      </>}
    </div>
    <footer className="actions">
      <button type="button" onClick={review?reset:onClose}>{review?"Back":"Cancel"}</button>
      {review ? <button className="primary" type="button" disabled={stop}
        onClick={()=>onApply(result,{file,doc,jobs,settings,mapping,chart,flightChart,useChart,clearOld,corrections})}>Add assignments to plan</button> :
        <button type="button" className="primary" disabled={!!reading || (!file&&!doc) || (doc && !doc.positions.length&&!useChart)} onClick={preview}>Preview assignments</button>}
    </footer>
  </Drawer>;
}
