import React,{useState} from "react";
import {Check,Search} from "lucide-react";
import {Drawer,Field,Select} from "./components";
import {name} from "./api";

function CadetSearch({people,seat,select,vacancy=false}) {
  const [query,setQuery]=useState("");
  const normalize=s=>s.normalize("NFKD").replace(/\p{Mark}|[’'.,-]/gu,"").toLowerCase();
  const terms=normalize(query.trim()).split(/\s+/);
  const results=people.filter(p=>{
    const text=normalize([name(p),p.asYear,p.rank,p.university].filter(Boolean).join(" "));
    return terms.every(term=>text.includes(term));
  });
  const person=people.find(p=>p.personId===seat.personId);
  const candidate=!seat.personId && people.find(p=>p.personId===seat.candidateId);
  const label=p=>[p.asYear,p.rank,p.university].filter(Boolean).join(", ");
  function choice(p) {
    return <button type="button" key={p.personId} onClick={()=>select(p.personId)} aria-pressed={seat.personId===p.personId}>
      <strong>{name(p)}</strong><span>{label(p)}</span>{seat.personId===p.personId && <Check size={16}/>}
    </button>;
  }
  return <div className="cadet-search">
    <div className="cadet-current"><strong>{person ? name(person) : seat.personId===":vacant"?"Vacant":"No match selected"}</strong>
      {person && <span>{label(person)}</span>}
      {vacancy && seat.personId!==":vacant" && <button type="button" onClick={()=>select(":vacant")}>Leave vacant</button>}
    </div>
    {candidate && !query && <div className="cadet-suggestion">Same surname in the Directory. Confirm the identity before selecting.
      {choice(candidate)}</div>}
    <label className="search"><Search size={17}/><input type="search" aria-label="Search cadets" placeholder="Search by name, AS year or rank"
      value={query} onChange={e=>setQuery(e.target.value)}
      onKeyDown={e=>{if(e.key==="Enter" && query && results.length===1)select(results[0].personId);}}/></label>
    {query && <div className="cadet-results">{results.slice(0,20).map(choice)}
      {!results.length && <p>No active cadets match. Try a surname or AS year.</p>}
      {results.length>20 && <p>Showing 20 of {results.length}. Type more to narrow the list.</p>}</div>}
  </div>;
}

export function MatchRow({row,people,close,correct}) {
  return <Drawer modal title={"Match "+row.sourceName} onClose={close}>
    <div className="fields assignment-editor"><CadetSearch people={people} seat={row} select={correct}/></div>
    <footer className="actions"><button type="button" onClick={close}>Cancel</button></footer>
  </Drawer>;
}

export default function AssignmentEditor({job,problem,people,parents,close,save,adding}) {
  const [draft,setDraft]=useState(job);
  const change=patch=>setDraft({...draft,...patch});
  const updateSeat=(index,patch)=>change({seats:draft.seats.map((s,i)=>i===index?{...s,...patch}:s)});
  const addSeat=()=>change({seats:[...draft.seats,{name:"",personId:"",rank:""}]});
  return <Drawer modal title={adding?"Add position":job.title || "Edit position"} onClose={close}>
    <div className="fields assignment-editor">
      {problem && <p className="import-block">{problem}</p>}
      {job.notes.map((note,i)=><p className="import-note" key={i}>{note}</p>)}
      {draft.seats.map((seat,i)=><section key={i}>
        <h3>{seat.name?"OPLAN lists "+seat.name:"Appointment "+(i+1)}</h3>
        <CadetSearch key={seat.personId} seat={seat} people={people} select={personId=>updateSeat(i,{personId})} vacancy/>
        <Field label="Rank" placeholder="Keep current" value={seat.rank} maxLength={24} onChange={e=>updateSeat(i,{rank:e.target.value})}/>
      </section>)}
      {(!draft.fixed || !draft.seats.length) && <button type="button" onClick={addSeat}>Add cadet</button>}
      <div className="import-grid">
        {!job.fixed && <Field label="Duty title" value={draft.title} maxLength={120} onChange={e=>change({title:e.target.value})}/>}
        <Field label="Office symbol" value={draft.code} maxLength={64} onChange={e=>change({code:e.target.value})}/>
        {!job.fixed && <Select label="Reports to" options={[{label:"Choose an office",value:""},...parents.filter(p=>p.value!==job.id)]}
          value={parents.some(p=>p.value===draft.parentId)?draft.parentId:""} onChange={parentId=>change({parentId})}/>}
      </div>
      <p><strong>{job.source}</strong> {job.original || job.title} {job.group && "("+job.group+")"}</p>
      {job.chart && <p><strong>Diagram</strong> {job.chart.title} {job.chart.code} {job.chart.reportsTo && "reports to "+job.chart.reportsTo}</p>}
      {job.duty && <p>Duty description reports to {job.duty}.</p>}
    </div>
    <footer className="actions">
      {!adding && job.id!=="wing" && <button type="button" onClick={()=>save({...draft,skip:true})}>Skip position</button>}
      <button type="button" onClick={close}>Cancel</button>
      <button type="button" className="primary" disabled={!draft.title.trim()} onClick={()=>save({...draft,reviewed:true})}>Save position</button>
    </footer>
  </Drawer>;
}
