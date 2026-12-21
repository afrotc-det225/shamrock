import React from "react";
import {flightConflict,rosterCandidates} from "./feedback-photo";
import {ScanText} from "lucide-react";
import {Field} from "./components";
import {CadetField} from "./FeedbackPicker";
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
    {(row.name || row.flight) && <div className="fb-read" data-flagged={!!(conflict || review)}>
      <ScanText size={17} aria-label="From photo"/>
      {review && <b>Check handwriting</b>}
      <span>{row.name || "Name unclear"}{row.flight && " ("+row.flight+")"}</span>
      {conflict && <strong>Flight differs from the roster.</strong>}
    </div>}
    <CadetField people={people} value={row.personId} onChange={personId=>update({personId})}/>
    {candidates.length>0 && candidates.length<=4 && <div className="fb-candidates" role="group" aria-label="Possible roster matches">
      {candidates.map(p=><button type="button" key={p.personId} onClick={()=>update({personId:p.personId})}>
        {cadetLabel(p)}
      </button>)}
    </div>}
    <Field label="Feedback"><textarea value={row.comment} maxLength={1200} rows={3}
      onChange={e=>update({comment:e.target.value})}/></Field>
    {issue && <p className="fb-check" role="status">{issue}</p>}
    <fieldset className="fb-codes"><legend>Training objectives</legend>
      {codes.map(code=><label key={code}><input type="checkbox" checked={row.objectives.includes(code)}
        onChange={e=>update({objectives:e.target.checked ? [...row.objectives,code] : row.objectives.filter(t=>t!==code)})}/>
        {byCode(code)}</label>)}
    </fieldset>
  </>;
}
