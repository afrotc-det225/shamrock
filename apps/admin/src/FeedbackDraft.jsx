import React from "react";
import {Check} from "lucide-react";
import {Drawer} from "./components";
import {byCode,labLabel} from "./FeedbackFields";
import {observationProblem} from "../training-objectives.mjs";

export const started=row=>!!row.comment.trim() || !!row.objectives.length;
export const commentCount=n=>n+(n===1 ? " comment" : " comments");

export function AssignedCadets({lab,people,drafts,update,locked}) {
  const prefix=React.useId();
  return <section className="fb-assigned" aria-label="Assigned group">
    <header>
      <h3>{lab.myGroup.label} <span>{people.length} {people.length===1 ? "cadet" : "cadets"}</span></h3>
      <div className="fb-key" aria-label="Training objectives">
        {lab.codes.map(code=><span key={code}>{byCode(code)}</span>)}
      </div>
    </header>
    {people.map(({personId,firstName,lastName,flight})=>{
      const name=firstName+" "+lastName;
      const row=drafts.get(personId) || {personId,comment:"",objectives:[]};
      const issue=!started(row) ? "" : !row.comment.trim() ? "Add feedback" :
        observationProblem(row.comment) || (!row.objectives.length ? "Choose a TO" : "");
      const edit=fields=>update({...row,...fields});
      return <fieldset key={personId} className="fb-assignment" aria-label={name} disabled={locked} data-incomplete={!!issue}>
        <label htmlFor={prefix+personId}><b>{name}</b><span>{flight ? flight+" Flight" : "Unassigned"}</span></label>
        <div>
          <textarea id={prefix+personId} aria-label={"Feedback for "+name} value={row.comment} maxLength={1200}
            rows={2} placeholder="Feedback" onChange={e=>edit({comment:e.target.value})}/>
          <div className="fb-targets" role="group" aria-label={"Training objectives for "+name}>
            <span>TOs</span>
            {lab.codes.map(code=><label key={code} title={byCode(code)}>
              <input type="checkbox" aria-label={"TO "+byCode(code)} checked={row.objectives.includes(code)}
                onChange={e=>edit({objectives:e.target.checked ? [...row.objectives,code] : row.objectives.filter(t=>t!==code)})}/>
              {code}
            </label>)}
            {issue ? <strong role="status">{issue}</strong> : started(row) && <Check size={18} aria-label="Complete"/>}
          </div>
        </div>
      </fieldset>;
    })}
  </section>;
}

export function ReviewFeedback({demo,lab,people,rows,busy,error,publish,close}) {
  const roster=new Map(people.map(p=>[p.personId,p]));
  return <Drawer title={demo ? "Review demo feedback" : "Review feedback"} modal onClose={close}>
    <div className="fields fb-confirm">
      <h3>{labLabel(lab)}</h3>
      {rows.map(({personId,comment,objectives},i)=>{
        const person=roster.get(personId);
        return <article key={i}>
          <b>{person.firstName} {person.lastName}</b> <span>{person.flight ? person.flight+" Flight" : "Unassigned"}</span>
          <p>{comment.trim()}</p>
          <small>{objectives.map(code=>"TO "+byCode(code)).join(", ")}</small>
        </article>;
      })}
    </div>
    <footer className="fb-confirm-actions">
      {error ? <p className="error" role="alert">{error}</p> : <p>{demo ? "Only visible in this demo." : "Once you publish, each cadet and their Flight Commander can read that cadet’s comments."}</p>}
      <div className="actions">
        <button disabled={!!busy} onClick={close}>Back to edit</button>
        <button className="primary" disabled={!!busy} onClick={publish}>{busy || (demo ? "Publish in demo" : "Publish "+commentCount(rows.length))}</button>
      </div>
    </footer>
  </Drawer>;
}
