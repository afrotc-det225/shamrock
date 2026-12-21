import React from "react";
import {Field, Select} from "./components";
import {objectives,observationProblem} from "../training-objectives.mjs";

export const cadetLabel=p=>p.lastName+", "+p.firstName+" · "+p.flight+" · "+p.asYear;
export const labLabel=lab=>lab.week && !/^TW[- ]?\d/i.test(lab.label) ? "TW-"+lab.week+" · "+lab.label : lab.label;
export const labKey=lab=>({eventId:lab.eventId,version:lab.version,eventVersion:lab.eventVersion});
export const labOptions=labs=>labs.map(lab=>({value:lab.eventId,label:labLabel(lab)}));
export const byCode=code=>code+" · "+objectives[code];
export function EntryEditor({row,people,codes,update}) {
  const issue=observationProblem(row.comment);
  return <>
    {row.name && <p className={row.uncertain || !row.personId ? "fb-check" : "fb-subtle"}>
      {row.uncertain || !row.personId ? "Check handwriting" : "Read from sheet"} · {row.name}
    </p>}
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
