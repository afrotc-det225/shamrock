import React,{useState} from "react";
import {ArrowRightLeft,Check,GripVertical,LockKeyhole,Scale,Undo2} from "lucide-react";
import {name} from "./api";
import {Field,SearchBox,Select} from "./components";
import {balanceFlights,updatePlan} from "./flight-plan.mjs";

export default function FlightPlanner({snapshot,roster,plan,moves,locked,commit,undo,canUndo,duties,overrides}) {
  const [selected,setSelected]=useState(""),[query,setQuery]=useState("");
  const [settings,setSettings]=useState(false),[notice,setNotice]=useState("");
  const active=roster.people.filter(p=>p.active).sort((a,b)=>a.lastName.localeCompare(b.lastName));
  const remaining=active.filter(p=>!p.flightId && !locked.has(p.personId));
  const current=active.find(p=>p.personId===selected);
  const choices=[{value:"",label:"Unassigned"},...roster.flights.map(f=>({value:f.flightId,label:f.displayLabel+" Flight"}))];
  const flightName=id=>choices.find(o=>o.value===(id||""))?.label;
  const move=(edits,message)=>{
    commit({plan,moves:{...moves,...edits}});
    setSelected("");
    setNotice(message);
  };
  function transfer(id,target) {
    const p=active.find(p=>p.personId===id);
    if(!p || locked.has(id) || p.flightId===target || !choices.some(c=>c.value===(target||""))) return;
    move({[id]:target},name(p)+" → "+flightName(target));
  }
  function pick(p) {
    if(current && current.flightId!==p.flightId) {
      move({[current.personId]:p.flightId,[p.personId]:current.flightId},"Swapped "+name(current)+" and "+name(p)+".");
    } else setSelected(selected===p.personId?"":p.personId);
  }
  function group(id,label) {
    const members=active.filter(p=>(p.flightId||null)===id);
    const counts=new Map();
    for(const p of members)counts.set(p.asYear,(counts.get(p.asYear)||0)+1);
    const visible=members.filter(p=>(name(p)+" "+p.asYear).toLowerCase().includes(query.toLowerCase().trim()));
    return <section key={id || "none"} className="flight-pile" aria-label={label} data-empty={!id}
      onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();transfer(e.dataTransfer.getData("application/x-shamrock-cadet"),id);}}>
      <header><h4>{label}</h4><b>{members.length}</b></header>
      {!!members.length && <div className="flight-composition">{[...counts].sort(([a],[b])=>a.localeCompare(b)).map(([year,count])=>
        <span key={year}>{year} · <b>{count}</b></span>)}</div>}
      {current && current.flightId!==id && <button type="button" className="move-here" onClick={()=>transfer(selected,id)}>Move here</button>}
      <div className="flight-members-list">{visible.map(p=>{
        const fixed=locked.has(p.personId);
        return <button key={p.personId} type="button" aria-pressed={selected===p.personId} disabled={fixed}
          title={fixed?"Set by a duty or an individual exception":current && current.flightId!==id?"Swap with "+name(current):"Move "+name(p)}
          draggable={!fixed} onDragStart={e=>{e.dataTransfer.setData("application/x-shamrock-cadet",p.personId);e.dataTransfer.effectAllowed="move";}}
          onClick={()=>pick(p)}>
          {fixed?<LockKeyhole size={14}/>:current && current.flightId!==id?<ArrowRightLeft size={15}/>:<GripVertical size={15}/>}
          <span>{name(p)}</span><small>{p.asYear}</small>
        </button>;
      })}{!visible.length && <p>{members.length?"No matches":id?"No cadets":"Everyone assigned"}</p>}</div>
    </section>;
  }
  function rename(kind,row,id) {
    const edit=plan[kind].find(e=>e.id===id);
    const update=patch=>{commit({moves,plan:updatePlan(plan,kind,id,patch)});setNotice("");};
    const members=active.filter(p=>p.flightId===id);
    const fixed=members.some(p=>overrides[p.personId]?.flightId===id);
    const count=duties.filter(j=>j.flightId===id || j.parentId===id).length;
    return <div key={id} className="flight-rename">
      <Field label={row.label+(kind==="flights"?" Flight":" Squadron")} placeholder={row.label} maxLength={48}
        key={edit?.label || ""} defaultValue={edit?.label || ""}
        onBlur={e=>{const label=e.target.value.trim();if(label!==(edit?.label||""))update({label:label===row.label?"":label});}}
        onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur();}}/>
      {kind==="flights" && <label className="import-check"><input type="checkbox" checked={!edit?.omit} disabled={fixed}
        onChange={e=>update({omit:!e.target.checked})}/>{fixed?"Individual override":"Include this semester"}{count>0?" ("+count+" duties)":""}</label>}
    </div>;
  }
  return <div className="flight-planner">
    <div className="planner-tools">
      <SearchBox placeholder="Find a cadet or AS year" value={query} onChange={setQuery}/>
      <button type="button" aria-pressed={settings} onClick={()=>{setSettings(!settings);setSelected("");}}>
        {settings?<><Check size={16}/>Done editing</>:"Edit Flights and Squadrons"}</button>
      <button type="button" disabled={!canUndo} onClick={()=>{undo();setNotice("Undid the last change.");setSelected("");}}><Undo2 size={16}/>Undo</button>
      <button className="primary" type="button" disabled={!remaining.length || !roster.flights.some(f=>f.label.toLowerCase()!=="abroad")}
        onClick={()=>{const fill=balanceFlights(roster,locked);move(fill,"Assigned "+Object.keys(fill).length+" remaining cadets. Existing assignments stayed in place.");setQuery("");}}>
        <Scale size={17}/>Balance unassigned ({remaining.length})</button>
    </div>
    {settings && <div className="flight-settings">
      <h3>Semester names and participation</h3>
      <p>These names appear in Leadership. Rosters and excusal queues use the permanent catalog names shown above each field.
        Excluding a Flight also removes its OPLAN positions from this plan and returns its cadets to Unassigned. Reinclude it to restore those positions. Individual exceptions take priority.</p>
      <div className="squad-settings">{snapshot.squadrons.map(s=><section key={s.squadronId}>
        {rename("squadrons",s,s.squadronId)}
        {snapshot.flights.filter(f=>f.squadronId===s.squadronId).map(f=>rename("flights",f,f.flightId))}
      </section>)}</div>
    </div>}
    {current ? <div className="transfer-bar">
      <strong>{name(current)}</strong>
      <Select label="Move to" value={current.flightId||""} options={choices} onChange={id=>transfer(selected,id||null)}/>
      <span>Or select a cadet in another Flight to swap.</span>
      <button type="button" onClick={()=>setSelected("")}>Cancel move</button>
    </div> : <p className="planner-help">Select a cadet to move or swap.<span className="wide-label"> You can also drag between Flights. Balance fills the smallest Flights first and spreads AS years across them. Locked assignments follow duties and individual exceptions.</span></p>}
    {notice && <p role="status">{notice}</p>}
    <div className="flight-board">
      {group(null,"Unassigned")}
      <div>{roster.squadrons.map(s=>{
        const flights=roster.flights.filter(f=>f.squadronId===s.squadronId);
        const size=active.filter(p=>flights.some(f=>f.flightId===p.flightId)).length;
        return <section key={s.squadronId} className="plan-squadron" data-tone={s.label.toLowerCase()}>
          <h3>{s.displayLabel} Squadron <span>{size} cadets</span></h3>
          <div>{flights.map(f=>group(f.flightId,f.displayLabel+" Flight"))}</div>
          {!flights.length && <p>No Flights included this semester.</p>}
        </section>;
      })}</div>
    </div>
  </div>;
}
