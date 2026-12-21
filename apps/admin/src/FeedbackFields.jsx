import React from "react";
import {flightConflict,rosterCandidates} from "./feedback-photo";
import {Field, Select} from "./components";
import {objectives,observationProblem} from "../training-objectives.mjs";

export const cadetLabel=p=>p.lastName+", "+p.firstName+" ("+p.flight+" Flight, "+p.asYear+")";
export const labLabel=lab=>lab.week && !/^TW[- ]?\d/i.test(lab.label) ? "TW-"+lab.week+" "+lab.label : lab.label;
export const labKey=lab=>({eventId:lab.eventId,version:lab.version,eventVersion:lab.eventVersion});
export const labOptions=labs=>labs.map(lab=>({value:lab.eventId,label:labLabel(lab)}));
export const byCode=code=>code+" "+objectives[code];
export function EntryEditor({row,people,codes,update}) {
  const issue=observationProblem(row.comment);
  const candidates=row.name && !row.personId ? rosterCandidates(people,row.name) : [];
  const recipient=row.personId ? people.find(p=>p.personId===row.personId) : candidates.length===1 && candidates[0];
  const conflict=flightConflict(recipient,row.flight);
  const review=row.uncertain || !row.personId;
  return <>
    {(row.name || row.flight) && <p className={conflict || review ? "fb-check" : "fb-subtle"}>
      <strong>{review ? "Check handwriting" : "Read from sheet"}</strong>
      <span className="fb-read-flight">{row.name || "Name unclear"}{row.flight && " ("+row.flight+")"}</span>
      {conflict && <strong>Flight differs from the roster. Verify this cadet.</strong>}
    </p>}
    {candidates.length>0 && <div className="fb-candidates" role="group" aria-label="Possible roster matches">
      {candidates.map(p=><button type="button" key={p.personId} onClick={()=>update({personId:p.personId})}>
        {cadetLabel(p)}
      </button>)}
    </div>}
    <Select label="Cadet" value={row.personId} onChange={personId=>update({personId})}
      options={[{label:"Choose a cadet",value:""},...people.map(p=>({value:p.personId,label:cadetLabel(p)}))]}/>
    <Field label="Feedback"><textarea value={row.comment} maxLength={1200} rows={3}
      placeholder="Describe what the cadet did, its effect and what to try next."
      onChange={e=>update({comment:e.target.value})}/></Field>
    {issue && <p className="fb-check" role="status">{issue}</p>}
    <fieldset className="fb-codes"><legend>Training objectives</legend>
      {codes.map(code=><label key={code}><input type="checkbox" checked={row.objectives.includes(code)}
        onChange={e=>update({objectives:e.target.checked ? [...row.objectives,code] : row.objectives.filter(t=>t!==code)})}/>
        {byCode(code)}</label>)}
    </fieldset>
  </>;
}
