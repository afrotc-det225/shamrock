import React, {useId, useRef, useState} from "react";
import {Check, Search} from "lucide-react";
import {SearchBox, Select} from "./components";
import {compareFlightLabels, textOrder} from "./RosterViews";
import {FeedbackModal} from "./FeedbackModal";

export const placement=p=>(p.flight ? p.flight+" Flight" : "Unassigned")+", "+p.asYear;
const normalized=value=>value.normalize("NFD").replace(/\p{M}|['’]/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
export function filterPeople(people,query,flight,year) {
  const terms=normalized(query).replace(/\bas +(\d+)/g,"as$1").split(" ").filter(t=>t && t!=="flight");
  return people.filter(p=>{
    if ((flight && p.flightId!==flight) || (year && p.asYear!==year)) return false;
    const name=normalized([p.firstName,p.lastName].join(" "));
    const flightName=normalized(p.flight || "Unassigned"),asYear=normalized(p.asYear || "");
    return terms.every(t=>name.includes(t) || (t.length>=3 && (flightName.startsWith(t) || asYear.includes(t))));
  });
}

export function RosterFilters({people,query,setQuery,flight,setFlight,year,setYear,placeholder}) {
  const flights=[...new Map(people.filter(p=>p.flightId).map(p=>[p.flightId,p.flight]))]
    .map(([value,label])=>({value,label})).sort((a,b)=>compareFlightLabels(a.label,b.label));
  const years=[...new Set(people.map(p=>p.asYear).filter(Boolean))].sort(textOrder);
  return <div className="fb-picker-filters">
    <SearchBox type="search" placeholder={placeholder} value={query} onChange={setQuery}/>
    {flights.length>1 && <Select label="Flight" value={flight} onChange={setFlight}
      options={[{value:"",label:"All Flights"},...flights]}/>}
    {years.length>1 && <Select label="AS year" value={year} onChange={setYear}
      options={[{value:"",label:"All AS years"},...years]}/>}
  </div>;
}

export function CadetSearch({people,value,select,close,counts,label="Cadet"}) {
  const [query,setQuery]=useState(""),[flight,setFlight]=useState(""),[year,setYear]=useState("");
  const list=useRef();
  const visible=filterPeople(people,query,flight,year);
  function move(e) {
    if (e.target.tagName==="SELECT") return;
    const rows=[...list.current.querySelectorAll("button")];
    if (e.key==="Enter" && e.target.tagName==="INPUT" && rows.length===1) {
      e.preventDefault();rows[0].click();return;
    }
    if (e.key!=="ArrowDown" && e.key!=="ArrowUp") return;
    e.preventDefault();
    const index=rows.indexOf(e.target);
    if (e.key==="ArrowDown") rows[index+1]?.focus();
    else if (index>0) rows[index-1].focus();
    else e.currentTarget.querySelector("input").focus();
  }
  return <FeedbackModal title={label==="Evaluator" ? "Choose evaluator" : "Find a cadet"} kind="fb-find" close={close}>
    <div className="fb-find-body" onKeyDown={move}>
      <RosterFilters {...{people,query,setQuery,flight,setFlight,year,setYear}} placeholder="Search name, Flight or AS year"/>
      <div className="fb-match-count" role="status">{visible.length===1 ? "1 cadet" : visible.length+" cadets"}</div>
      <div key={JSON.stringify([query,flight,year])} className="fb-results" ref={list}>
        {visible.map(p=><button type="button" key={p.personId} aria-pressed={p.personId===value} onClick={()=>select(p.personId)}>
          <span><b>{p.lastName}, {p.firstName}</b><small>{placement(p)}</small></span>
          {counts && <small>{counts.get(p.personId) || 0} {counts.get(p.personId)===1 ? "comment" : "comments"}</small>}
          {p.personId===value && <Check size={18}/>}
        </button>)}
        {!visible.length && <p>No matching cadets</p>}
      </div>
    </div>
  </FeedbackModal>;
}

export function CadetField({people,value,onChange,counts,placeholder="Find a cadet",label="Cadet"}) {
  const [open,setOpen]=useState(false),id=useId();
  const person=people.find(p=>p.personId===value);
  return <div className="field fb-cadet">
    <span>{label}</span>
    <button type="button" aria-label={label} aria-haspopup="dialog" aria-describedby={id} data-assigned={!!person} onClick={e=>{
      // Safari doesn't focus a tapped button. Give the dialog an explicit return target.
      e.currentTarget.focus({preventScroll:true});
      setOpen(true);
    }}>
      <Search size={17}/><span id={id}>{person ? <>{person.lastName}, {person.firstName} <small>{placement(person)}</small></> : placeholder}</span>
    </button>
    {open && <CadetSearch label={label} people={people} counts={counts} value={value} close={()=>setOpen(false)}
      select={id=>{onChange(id);setOpen(false);}}/>}
  </div>;
}
