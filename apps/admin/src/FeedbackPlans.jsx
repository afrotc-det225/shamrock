import React, {useEffect, useRef, useState} from "react";
import EvaluationGroups from "./EvaluationGroups";
import {Worksheet} from "./FeedbackWorksheet";
import {X} from "lucide-react";
import {Drawer, Empty, SearchBox, Select} from "./components";
import {byCode, labLabel, labKey} from "./FeedbackFields";
import {ToolbarFilters} from "./ToolbarFilters";
import {levels, objectives, objectiveDetails, objectiveGroups, proficiency} from "../training-objectives.mjs";
import {FeedbackWeeks} from "./FeedbackWeeks";
import {move, pinWeekHeader} from "./feedback-matrix";
import "./FeedbackPlans.css";

const codes=Object.keys(objectives);
const week=lab=>lab.week ? "TW-"+lab.week : lab.label;
const marks={planned:"□",yes:"✓",no:"×"};
const statuses={planned:"Planned",yes:"Yes",no:"No"};
const views=["LLAB matrix","Semester coverage","AFROTCI table","Evaluation groups"];
const shortViews=["Matrix","Coverage","AFROTCI","Groups"];
const definitions={
  Ka:"Recall facts", Kb:"Explain and draw conclusions", P1:"Perform with some help",
  P2:"Perform with a spot check", P3:"Perform accurately and teach others",
};

function PlanEditor({lab,people,code,level,writable,save,close}) {
  const [plan,setPlan]=useState(()=>code && !lab.opportunities[code] && writable
    ? {...lab.opportunities,[code]:{}} : lab.opportunities);
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const selected=useRef(null);
  const assigned=Object.keys(plan).sort();
  const printable=assigned.filter(c=>Object.keys(plan[c]).length);
  const changed=JSON.stringify(plan)!==JSON.stringify(lab.opportunities);
  useEffect(()=>{
    if (code) selected.current?.querySelector("select")?.focus();
  },[code]);
  useEffect(()=>{
    if (!changed) return;
    const warn=e=>{e.preventDefault();e.returnValue="";};
    window.addEventListener("beforeunload",warn);
    return ()=>window.removeEventListener("beforeunload",warn);
  },[changed]);

  function cancel() {
    if (!busy && (!changed || window.confirm("Discard unsaved changes to this LLAB?"))) close();
  }
  function change(c,key,value) {
    const row={...plan[c]};
    if (value) row[key]=value;
    else delete row[key];
    setError("");
    setPlan({...plan,[c]:row});
  }
  async function submit() {
    if (assigned.length!==printable.length) return setError("Choose a classification for each TO or remove its row.");
    setBusy(true);
    try {
      await save({kind:"plan",...labKey(lab),opportunities:plan});
      close();
    } catch(e) {
      setError(e.message);
      setBusy(false);
    }
  }

  return <Drawer title="Training opportunities" modal onClose={cancel}>
    <div className="to-editor">
      <h3>{labLabel(lab)}</h3>
      <fieldset disabled={busy || !writable}>
        {assigned.length>0 && <table aria-label="Opportunities by classification">
          <thead><tr><th>Training objective</th>{levels.map(key=><th key={key}>{key}</th>)}<th/></tr></thead>
          <tbody>{assigned.map(c=><tr key={c} data-selected={code===c}>
            <th scope="row"><b>{byCode(c)}</b><div>{objectiveDetails[c]}</div></th>
            {levels.map(key=><td key={key} ref={c===code && key===(level || levels[0]) ? selected : null}>
              <label><span>{key}</span>
                <select aria-label={"TO "+c+" "+key} value={plan[c][key] || ""} data-status={plan[c][key]}
                  onChange={e=>change(c,key,e.target.value)}>
                  <option value="">None</option>
                  {Object.entries(statuses).map(([value,label])=><option key={value} value={value}>{label}</option>)}
                </select>
              </label>
            </td>)}
            <td><button aria-label={"Remove TO "+c} onClick={()=>{
              const next={...plan}; delete next[c]; setPlan(next); setError("");
            }}><X size={16}/></button></td>
          </tr>)}</tbody>
        </table>}
        {assigned.length<codes.length && <Select label="Add objective" value="" onChange={c=>{
          if (c) {setPlan({...plan,[c]:{}}); setError("");}
        }} options={[{value:"",label:"Choose a TO"},...codes.filter(c=>!plan[c]).map(c=>({value:c,label:byCode(c)}))]}/>}
      </fieldset>
    </div>
    <footer>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="actions">
        {!!printable.length && <Worksheet lab={{...lab,codes:printable}} people={people}/>}
        <button disabled={busy} onClick={cancel}>{writable ? "Cancel" : "Close"}</button>
        {writable && <button className="primary" disabled={busy} onClick={submit}>
          {busy ? "Saving…" : "Save LLAB plan"}
        </button>}
      </div>
    </footer>
  </Drawer>;
}

function Matrix({labs,active,rows,level,edit}) {
  const column=useRef(null);
  useEffect(()=>{
    const cell=column.current;
    if (!cell) return;
    const scroller=cell.closest(".matrix-scroll");
    const offset=cell.getBoundingClientRect().left-scroller.getBoundingClientRect().left;
    const frozen=cell.parentElement.cells[0].offsetWidth;
    if (offset<frozen || offset+cell.offsetWidth>scroller.clientWidth)
      scroller.scrollLeft+=offset-frozen;
  },[active,level,rows.length]);

  return <FeedbackWeeks className="to-scroll">
    <table ref={pinWeekHeader} className="to-table to-matrix" aria-label="Semester training opportunities">
      <thead><tr>
        <th scope="col">Training objective</th>
        {labs.map(lab=><th key={lab.eventId} scope="col" data-selected={lab===active}
          ref={lab===active ? column : null}>
          <button title={labLabel(lab)} aria-label={"Edit "+week(lab)} onClick={()=>edit(lab)}>
            {week(lab)}
          </button>
        </th>)}
      </tr></thead>
      <tbody onKeyDown={move}>{rows.map((code,r)=><tr key={code}>
        <th scope="row" title={objectiveDetails[code]}>{byCode(code)}</th>
        {labs.map((lab,c)=>{
          const cells=lab.opportunities[code] || {};
          const targets=level ? [level] : levels.filter(key=>cells[key]);
          const description=targets.map(key=>key+" "+(statuses[cells[key]] || "unassigned")).join(", ");
          const unconfirmed=!lab.confirmed && !!(level ? cells[level] : targets.length);
          const label=labLabel(lab)+", TO "+code+", "+(description || "Unassigned")+(unconfirmed ? ", unconfirmed" : "");
          return <td key={lab.eventId} data-status={level ? cells[level] : undefined} data-unconfirmed={unconfirmed}>
            <button title={label} aria-label={label} tabIndex={r || c ? -1 : 0} onClick={()=>edit(lab,code)}>
              {level ? statuses[cells[level]] || "" : targets.length ? <span className="to-targets">
                {levels.map(key=><span key={key} data-status={cells[key]}>
                  {cells[key] && marks[cells[key]]+" "+key}
                </span>)}
              </span> : ""}
            </button>
          </td>;
        })}
      </tr>)}</tbody>
    </table>
  </FeedbackWeeks>;
}

function Coverage({labs,rows}) {
  const saved=labs.filter(lab=>lab.confirmed);
  return <div className="matrix-scroll to-scroll">
    <table className="to-table to-coverage" aria-label="Semester opportunities">
      <thead><tr><th scope="col">Training objective</th>{levels.map(key=><th scope="col" key={key}>{key}</th>)}</tr></thead>
      <tbody>{rows.map(code=><tr key={code}>
        <th scope="row">{byCode(code)}</th>
        {levels.map(level=>{
          const marks=saved.map(lab=>lab.opportunities[code]?.[level]).filter(Boolean);
          const count=marks.length,yes=marks.filter(m=>m==="yes").length;
          const pending=marks.filter(m=>m==="planned").length;
          const missing=!count && !!proficiency[code][level];
          const detail=count ? yes+" of "+count+" provided, "+pending+" pending" : undefined;
          return <td key={level} title={detail} aria-label={detail}
            data-status={missing ? "gap" : count ? yes ? "yes" : pending ? "planned" : "no" : undefined}>
            {count ? <>{yes} / {count}{!!pending && <small>{pending} planned</small>}</> : missing ? "No plan" : ""}
          </td>;
        })}
      </tr>)}</tbody>
    </table>
  </div>;
}

function Reference({rows}) {
  return <>
    <div className="matrix-scroll to-scroll">
      <table className="to-table to-reference" aria-label="AFROTCI training objectives">
        <thead><tr><th scope="col">TO</th><th scope="col">Training objective</th>
          {levels.map(key=><th scope="col" key={key}>{key}</th>)}</tr></thead>
        <tbody>{rows.map((code,i)=><React.Fragment key={code}>
          {code[0]!==rows[i-1]?.[0] && <tr><th className="to-group" colSpan={6}>{objectiveGroups[code[0]]}</th></tr>}
          <tr><th scope="row">{code}</th><td>{objectiveDetails[code]}</td>
            {levels.map(key=><td key={key} title={definitions[proficiency[code][key]]}>
              {proficiency[code][key] && <><span aria-hidden="true">{key} </span>{proficiency[code][key]}</>}
            </td>)}
          </tr>
        </React.Fragment>)}</tbody>
      </table>
    </div>
    <dl className="to-key">{Object.entries(definitions).map(([key,text])=>
      <div key={key}><dt>{key}</dt><dd>{text}</dd></div>)}</dl>
    <p className="fb-subtle">AFROTCI 36-2011, Volume 1, AY 2026–27, Tables 1 and 2</p>
  </>;
}

export default function FeedbackPlans({board,labs,save}) {
  const [view,setView]=useState(labs.length ? views[0] : views[2]);
  const [query,setQuery]=useState(""),[event,setEvent]=useState(""),[level,setLevel]=useState("");
  const [editing,setEditing]=useState(null),[assignedOnly,setAssignedOnly]=useState(false);
  const lab=labs.find(l=>l.eventId===event) || labs[0];
  const rows=codes.filter(code=>[byCode(code),objectiveDetails[code],objectiveGroups[code[0]]]
    .some(text=>text.toLowerCase().includes(query.trim().toLowerCase())));
  const assigned=assignedOnly ? rows.filter(code=>labs.some(l=>level
    ? l.opportunities[code]?.[level] : l.opportunities[code])) : rows;
  function edit(lab,code) {
    setEvent(lab.eventId);
    setEditing({lab,code});
  }
  return <section className="to-plans">
    <div className="to-bar">
      <div className="to-views" role="group" aria-label="Training opportunities">
        {views.map((name,i)=>(i!==3 || board.evaluations) && <button key={name} aria-label={name} aria-pressed={view===name}
          onClick={()=>{setView(name);setQuery("");}}>
          <span>{name}</span><span>{shortViews[i]}</span>
        </button>)}
      </div>
      {view!==views[3] && <div className="toolbar to-tools">
        <SearchBox type="search" placeholder="Find a TO" value={query} onChange={setQuery}/>
        {view===views[0] && <ToolbarFilters compact active={!!level || assignedOnly}>
          <Select label="Classification" value={level} onChange={setLevel}
            options={[{value:"",label:"All"},...levels]}/>
          <label><input type="checkbox" checked={assignedOnly} onChange={e=>setAssignedOnly(e.target.checked)}/>Assigned TOs only</label>
        </ToolbarFilters>}
      </div>}
    </div>
    {!rows.length ? <Empty>No matching objectives.</Empty>
      : view===views[2] ? <Reference rows={rows}/>
      : !lab ? <Empty>No active LLABs this semester.</Empty>
      : view===views[3] && board.evaluations ? <EvaluationGroups key={lab.eventId} board={board} labs={labs} lab={lab} select={setEvent} save={save}/>
      : view===views[1] ? <Coverage rows={rows} labs={labs}/>
      : <>
        {(level || assignedOnly) && <button className="to-reset" onClick={()=>{setLevel("");setAssignedOnly(false);}}>
          {level} {assignedOnly && "Assigned TOs only"}<X size={15} aria-label="Clear filters"/>
        </button>}
        {assigned.length ? <>
          <div className="to-legend">
            {!level && Object.entries(statuses).map(([key,label])=>
              <span key={key}><b data-status={key}>{marks[key]}</b>{label}</span>)}
            {labs.some(l=>!l.confirmed && l.codes.length>0) && <span><b className="to-unconfirmed"/>OGV suggestions</span>}
          </div>
          <Matrix labs={labs} active={lab} rows={assigned} level={level} edit={edit}/>
        </> : <Empty>No assigned objectives match these filters.</Empty>}
      </>}
    {editing && <PlanEditor {...editing} people={board.people} writable={board.matrixWritable && board.evaluations} level={level} save={save} close={()=>setEditing(null)}/>}
  </section>;
}
