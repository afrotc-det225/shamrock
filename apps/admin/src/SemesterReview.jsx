import React, {useState} from "react";
import {Drawer,SearchBox} from "./components";
import {cellStyle,yearColors} from "./roster-colors";
import {flightDutyTitle,semesterCatalog} from "./flight-plan.mjs";
import {trainingWeekRange} from "./schedule.mjs";
import {operationallyActive} from "../../../packages/domain/src/admin";
import "./semester-review.css";

const fields=[["asYear","AS year"],["flightPathStatus","Flight Path"],["flightId","Flight"],["rank","Rank"],["role","Duty title"]];
function meeting(slot) {
  const time=new Date(Date.UTC(2000,0,2+slot.weekday,slot.hour,slot.minute));
  return time.toLocaleString("en-US",{weekday:"short",hour:"numeric",minute:"2-digit",timeZone:"UTC"})+" ("+slot.durationMinutes+" min)";
}

export default function SemesterReview({plan,roster,summary,busy,preparing,error,close,cancel,apply}) {
  const [query,setQuery]=useState(""), [filter,setFilter]=useState(plan.people.length ? "Changes" : "All");
  const flights=new Map(roster.flights.map(f=>[f.flightId,f.label]));
  const edits=plan.flightPlan?.flights || [];
  const nextFlights=new Map(semesterCatalog(roster,plan.flightPlan).flights.map(f=>[f.flightId,f]));
  const changes=new Map(plan.people.map(p=>[p.personId,p]));
  const value=(p,key,next=false)=>{
    if(next && key==="role") return flightDutyTitle(p.role,nextFlights.get(p.flightId)) || "None";
    if(key!=="flightId") return p[key] || "None";
    if(!p.flightId) return next && plan.excludedPersonIds?.includes(p.personId) ? "Excluded" : "Unassigned";
    return (next && nextFlights.get(p.flightId)?.displayLabel) || flights.get(p.flightId) || "Unknown Flight";
  };
  const rows=roster.people.flatMap(person=>{
    const change=changes.get(person.personId);
    if(!change && !operationallyActive(person)) return [];
    const next=change || person;
    return [{person,next,change,unassigned:!next.flightId && operationallyActive(next)}];
  }).sort((a,b)=>a.person.lastName.localeCompare(b.person.lastName) || a.person.firstName.localeCompare(b.person.firstName));
  const missing=rows.filter(r=>r.unassigned).length;
  const invalid=rows.filter(r=>r.change).length!==changes.size || rows.some(({person,change})=>change &&
    (change.expectedVersion!==person.version || (change.flightId && !flights.has(change.flightId))));
  const filters={Changes:changes.size,Unassigned:missing,All:rows.length};
  const visible=rows.filter(({person,next,change,unassigned})=>{
    if(filter==="Changes" && !change || filter==="Unassigned" && !unassigned) return false;
    const text=[person.firstName,person.lastName,...fields.flatMap(([k])=>[value(person,k),value(next,k,true)])].join(" ").toLowerCase();
    return query.trim().toLowerCase().split(/[\s,]+/).every(word=>text.includes(word));
  });
  const schedule=plan.schedule;
  return <Drawer modal title={summary.target+" Review"} onClose={close}>
    <div className="semester-review">
      <div className="semester-summary">
        <strong>{trainingWeekRange(schedule)} starting {new Date(schedule.firstSunday+"T12:00:00").toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"})}</strong>
        <span>LLAB {meeting(schedule.llab)}</span><span>Mando {meeting(schedule.mando)}</span>
        {plan.organization && <strong>Replace Wing chart with {plan.organization.positions.length} positions</strong>}
        {edits.map(f=><span key={f.id}>{flights.get(f.id) || "Unknown"} Flight {f.omit ? "excluded" : "renamed to "+f.label}</span>)}
        {plan.flightPlan?.squadrons.map(s=><span key={s.id}>{roster.squadrons.find(x=>x.squadronId===s.id)?.label || "Unknown"} Squadron renamed to {s.label}</span>)}
      </div>
      <div className="semester-tools">
        <SearchBox type="search" value={query} onChange={setQuery} placeholder="Search cadets, Flights or duty titles"/>
        <div role="group" aria-label="Review filters">
          {Object.entries(filters).map(([key,count])=><button key={key} aria-pressed={key===filter} onClick={()=>setFilter(key)}>{key} <b>{count}</b></button>)}
        </div>
      </div>
      <div className="semester-roster" key={filter+query}>
        <table aria-label="Semester roster">
          <thead><tr><th>Cadet</th>{fields.map(([key,label])=><th key={key}>{label}</th>)}</tr></thead>
          <tbody>{visible.map(({person,next,unassigned})=><tr key={person.personId}>
            <th scope="row">{person.lastName}, {person.firstName}</th>
            {fields.map(([key,label])=>{
              const old=value(person,key), current=value(next,key,true), changed=old!==current;
              return <td key={key} data-label={label} data-changed={changed} data-warning={key==="flightId" && unassigned}>
                {changed && <del>{old}</del>}
                <span className={key==="asYear" ? "profile-tag" : undefined}
                  style={key==="asYear" ? cellStyle(yearColors(current)) : undefined}>{current}</span>
              </td>;
            })}
          </tr>)}</tbody>
        </table>
        {!visible.length && <p role="status">No matching cadets</p>}
      </div>
      {(error || invalid || !summary.canPrepare) && <div className="error" role="alert">{error || (invalid
        ? "The roster changed. Reopen the plan before preparing it." : "Only full administrators and authorized semester reviewers can prepare this plan.")}</div>}
      <footer>
        <button disabled={busy} onClick={error ? close : cancel}>Back</button>
        <div>{!!missing && <strong>{missing} without a Flight when the semester starts</strong>}{summary.needsArchiveSetup ? <strong>Ask a SHAMROCK maintainer to set up the backup check before starting the semester.</strong> : <span>The current semester stays active until you start the new one.</span>}</div>
        <button className="primary" disabled={busy || invalid || !summary.canPrepare} onClick={apply}>
          {busy ? preparing ? "Preparing part "+(preparing+1) : "Preparing…" : "Prepare semester"}
        </button>
      </footer>
    </div>
  </Drawer>;
}
