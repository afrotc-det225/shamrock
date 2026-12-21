import React, {useState} from "react";
import {createPortal} from "react-dom";
import {Printer} from "lucide-react";
import {Drawer, SearchBox, Select} from "./components";
import {labLabel} from "./FeedbackFields";
import {eventZone} from "./time";
import {objectiveDetails} from "../training-objectives.mjs";
import "./FeedbackWorksheet.css";

const perSheet=9;
const objectivesPerPage=7;
export const sheetCount=(codes,cadets)=>Math.ceil(cadets.length/perSheet)*Math.ceil(codes.length/objectivesPerPage);
const printDate=new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:eventZone});
export function printPages(codes,cadets,label,evaluator) {
  const pages=[], assigned=[...codes].sort();
  for (let row=0;row<Math.max(1,cadets.length);row+=perSheet) {
    const people=cadets.slice(row,row+perSheet);
    for (let i=0;i<assigned.length;i+=objectivesPerPage)
      pages.push({people,label,evaluator,group:assigned.slice(i,i+objectivesPerPage)});
  }
  return pages;
}

export function Printable({lab,pages}) {
  return createPortal(<div className="fb-print">{pages.map(({group,people,label,evaluator},index)=>
    <section key={index}>
      <h2>{pages.length>1 && <small>Page {index+1} of {pages.length}</small>}{labLabel(lab)}</h2>
      <p>{label && <span>{/^group\b/i.test(label) ? <b>{label}</b> : <><b>Group</b> {label}</>}</span>}
        <span><b>Evaluator</b> {evaluator || "________________________________"}</span>
        <span><b>Date</b> {label && lab.startAt ? printDate.format(new Date(lab.startAt)) : "_______________"}</span>
      </p>
      <dl>{group.map(code=><React.Fragment key={code}>
        <dt>TO {code}</dt><dd>{objectiveDetails[code]}</dd>
      </React.Fragment>)}</dl>
      <table>
        <thead><tr><th>Last, first</th><th>Flight</th><th>TOs</th><th>Observation and feedback</th></tr></thead>
        <tbody>{Array.from({length:perSheet},(_,i)=>{
          const person=people[i];
          return <tr key={i}>
            <td>{person && person.lastName+", "+person.firstName}</td><td>{person?.flight}</td><td/><td/>
          </tr>;
        })}</tbody>
      </table>
    </section>)}</div>,document.body);
}

export function RosterPicker({people,ids,onChange,label,blocked,disabled=false,evaluators=false}) {
  const [query,setQuery]=useState(""),[flight,setFlight]=useState("");
  const [review,setReview]=useState(false);
  const flights=[...new Map(people.filter(p=>p.flightId).map(p=>[p.flightId,p.flight]))]
    .map(([value,label])=>({value,label})).sort((a,b)=>a.label.localeCompare(b.label));
  const words=query.toLowerCase().split(/[\s,]+/).filter(Boolean);
  const visible=people.filter(p=>review ? ids.has(p.personId) : (!flight || p.flightId===flight) &&
    words.every(word=>(p.firstName+" "+p.lastName).toLowerCase().includes(word)));
  const available=visible.filter(p=>!blocked?.has(p.personId));
  const all=available.length>0 && available.every(p=>ids.has(p.personId));
  function choose(group,checked) {
    const next=new Set(ids);
    for (const p of group) {
      if (checked) next.add(p.personId);
      else next.delete(p.personId);
    }
    onChange(next);
    if (!next.size) setReview(false);
  }
  return <>
    {!review && <div className="fb-picker-filters">
      <SearchBox type="search" placeholder={evaluators ? "Find POC" : "Find a cadet"} value={query} onChange={setQuery}/>
      <Select label="Flight" value={flight} onChange={setFlight} options={[
        {value:"",label:"All Flights"},...flights,
      ]}/>
    </div>}
    <div className="fb-picker-actions">
      {review ? <button type="button" onClick={()=>setReview(false)}>Back to roster</button>
        : evaluators ? <span>{available.length} eligible</span>
        : <button type="button" disabled={disabled || !available.length} onClick={()=>choose(available,!all)}>
          {all ? "Deselect" : "Select"} all ({available.length})
        </button>}
      <button type="button" disabled={disabled || !ids.size} onClick={()=>review ? choose(visible,false) : setReview(true)}>
        {review ? "Clear selection" : "Review selected ("+ids.size+")"}
      </button>
    </div>
    <div className="fb-pick-list" role="group" aria-label={label}>
      {!visible.length && <p>No matches.</p>}
      {visible.map(p=>{
        const reason=blocked?.get(p.personId), checked=ids.has(p.personId);
        return <label key={p.personId}>
          <input type="checkbox" checked={checked} disabled={disabled || (!!reason && !checked)}
            onChange={e=>choose([p],e.target.checked)}/>
          <span>{p.lastName}, {p.firstName}<small>{reason || p.asYear}</small></span>
          <span>{p.flight} Flight</span>
        </label>;
      })}
    </div>
  </>;
}

function SheetPicker({lab,people,close}) {
  const [ids,setIds]=useState(()=>new Set());
  const pages=printPages(lab.codes,people.filter(p=>ids.has(p.personId)));
  return <>
    <Drawer title="Evaluation sheets" modal onClose={close}>
      <div className="fb-picker">
        <h3>{labLabel(lab)}</h3>
        <p>Choose cadets to preprint names and Flights. Leave the list empty for a blank sheet.</p>
        <RosterPicker label="Cadets to print" people={people} ids={ids} onChange={setIds}/>
      </div>
      <footer className="fb-picker-footer">
        <span role="status">{ids.size ? ids.size+" selected" : "Blank"} ({pages.length} {pages.length===1 ? "page" : "pages"})</span>
        <button type="button" className="primary" onClick={()=>window.print()}><Printer size={16}/>
          {ids.size ? "Print selected" : "Print blank sheet"}
        </button>
      </footer>
    </Drawer>
    <Printable lab={lab} pages={pages}/>
  </>;
}

export function Worksheet({lab,people}) {
  const [open,setOpen]=useState(false);
  return <>
    <button type="button" onClick={()=>setOpen(true)}><Printer size={16}/>Print sheets</button>
    {open ? <SheetPicker lab={lab} people={people} close={()=>setOpen(false)}/>
      : <Printable lab={lab} pages={printPages(lab.codes,[])}/>}
  </>;
}
