import React, {useState} from "react";
import {createPortal} from "react-dom";
import {Printer} from "lucide-react";
import {Drawer, SearchBox, Select} from "./components";
import {labLabel} from "./FeedbackFields";
import {objectiveDetails} from "../training-objectives.mjs";
import "./FeedbackWorksheet.css";

const perSheet=9;
function printPages(codes,cadets) {
  const pages=[], assigned=[...codes].sort();
  for (let row=0;row<Math.max(1,cadets.length);row+=perSheet) {
    const people=cadets.slice(row,row+perSheet);
    for (let i=0;i<assigned.length;i+=7) pages.push({people,group:assigned.slice(i,i+7)});
  }
  return pages;
}

function Printable({lab,pages}) {
  return createPortal(<div className="fb-print">{pages.map(({group,people},index)=>
    <section key={index}>
      <h2>{pages.length>1 && <small>Page {index+1} of {pages.length}</small>}LLAB feedback — {labLabel(lab)}</h2>
      <p>Evaluator ____________________________________   Date _______________</p>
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

function SheetPicker({lab,people,close}) {
  const [ids,setIds]=useState(()=>new Set());
  const [query,setQuery]=useState(""),[flight,setFlight]=useState("");
  const [review,setReview]=useState(false);
  const flights=[...new Map(people.map(p=>[p.flightId,p.flight]))]
    .map(([value,label])=>({value,label})).sort((a,b)=>a.label.localeCompare(b.label));
  const selected=people.filter(p=>ids.has(p.personId));
  const pages=printPages(lab.codes,selected);
  const words=query.toLowerCase().split(/[\s,]+/).filter(Boolean);
  const visible=review ? selected : people.filter(p=>(!flight || p.flightId===flight) &&
    words.every(word=>(p.firstName+" "+p.lastName).toLowerCase().includes(word)));
  const all=visible.length>0 && visible.every(p=>ids.has(p.personId));
  function choose(group,checked) {
    const next=new Set(ids);
    for (const p of group) {
      if (checked) next.add(p.personId);
      else next.delete(p.personId);
    }
    setIds(next);
    if (!next.size) setReview(false);
  }
  return <>
    <Drawer title="Evaluation sheets" modal onClose={close}>
      <div className="fb-picker">
        <h3>{labLabel(lab)}</h3>
        <p>Choose cadets to preprint names and Flights. Leave the list empty for a blank sheet.</p>
        {!review && <div className="fb-picker-filters">
          <SearchBox type="search" placeholder="Find a cadet" value={query} onChange={setQuery}/>
          <Select label="Flight" value={flight} onChange={setFlight} options={[
            {value:"",label:"All Flights"},...flights,
          ]}/>
        </div>}
        <div className="fb-picker-actions">
          {review ? <button type="button" onClick={()=>setReview(false)}>Back to roster</button>
            : <button type="button" disabled={!visible.length} onClick={()=>choose(visible,!all)}>
              {all ? "Deselect" : "Select"} all ({visible.length})
            </button>}
          <button type="button" disabled={!ids.size} onClick={()=>review ? choose(selected,false) : setReview(true)}>
            {review ? "Clear selection" : "Review selected ("+ids.size+")"}
          </button>
        </div>
        <div className="fb-pick-list" role="group" aria-label="Cadets to print">
          {!visible.length && <p>No matching cadets.</p>}
          {visible.map(p=><label key={p.personId}>
            <input type="checkbox" checked={ids.has(p.personId)} onChange={e=>choose([p],e.target.checked)}/>
            <span>{p.lastName}, {p.firstName}<small>{p.asYear}</small></span>
            <span>{p.flight} Flight</span>
          </label>)}
        </div>
      </div>
      <footer className="fb-picker-footer">
        <span role="status">{ids.size ? ids.size+" selected" : "Blank"} · {pages.length} {pages.length===1 ? "page" : "pages"}</span>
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
