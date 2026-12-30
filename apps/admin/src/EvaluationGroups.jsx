import React, {useEffect, useRef, useState} from "react";
import {flushSync} from "react-dom";
import {Pencil, Plus, Printer, Trash2} from "lucide-react";
import {api} from "./api";
import {compareCadetsForDisplay} from "../../../packages/domain/src/cadet-display-order";
import {Drawer, Field, Select} from "./components";
import {labKey, labLabel} from "./FeedbackFields";
import {Printable, printPages, RosterPicker, sheetCount} from "./FeedbackWorksheet";
import "./EvaluationGroups.css";

const fullName=p=>p ? p.firstName+" "+p.lastName : "No longer on roster";
const directory=people=>new Map(people.map(p=>[p.personId,p]));
const count=(n,what)=>n+" "+what+(n===1 ? "" : "s");
function groupIssue(group,roster) {
  if (group.evaluators.some(id=>!roster.get(id)?.eligible) || group.cadets.some(id=>!roster.has(id)))
    return "Check roster";
  if (!group.evaluators.length) return "Needs an evaluator";
  if (!group.cadets.length) return "Needs cadets";
  return "";
}
function nextLabel(groups) {
  let n=1;
  while (groups.some(g=>g.label.toLowerCase()==="group "+n)) n++;
  return "Group "+n;
}

function GroupEditor({lab,index,people,save,close}) {
  const original=lab.groups[index];
  const [name,setName]=useState(()=>original?.label || nextLabel(lab.groups));
  const [cadets,setCadets]=useState(()=>new Set(original?.cadets));
  const [evaluators,setEvaluators]=useState(()=>new Set(original?.evaluators));
  const [staff,setStaff]=useState(false);
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const label=name.trim();
  const duplicate=lab.groups.some((g,i)=>index!==i && g.label.toLowerCase()===label.toLowerCase());
  const draft={label,evaluators:[...evaluators],cadets:[...cadets]};
  const changed=original ? JSON.stringify(draft)!==JSON.stringify(original) :
    cadets.size || evaluators.size || label!==nextLabel(lab.groups);

  // A person cannot be on two group sheets. Keep conflicts visible in search.
  const blocked=new Map();
  for (const [i,g] of lab.groups.entries()) {
    if (i!==index) for (const id of [...g.evaluators,...g.cadets]) blocked.set(id,"Assigned to "+g.label);
  }
  if (staff) {
    for (const id of cadets) blocked.set(id,"Cadet in this group");
    for (const [id,role] of Object.entries(lab.roles)) blocked.set(id,role);
  } else {
    for (const id of [...lab.evaluators,...evaluators]) blocked.set(id,"LLAB evaluator");
  }
  const choices=staff ? people.filter(p=>p.eligible).sort(compareCadetsForDisplay)
    : [...people].sort((a,b)=>Number(blocked.has(a.personId))-Number(blocked.has(b.personId)));
  useEffect(()=>{
    if (!changed) return;
    const warn=e=>{e.preventDefault();e.returnValue="";};
    window.addEventListener("beforeunload",warn);
    return ()=>window.removeEventListener("beforeunload",warn);
  },[changed]);
  function cancel() {
    if (!busy && (!changed || window.confirm("Discard unsaved group changes?"))) close();
  }
  async function submit(remove=false) {
    if (busy || (!remove && (!label || duplicate))) return;
    const groups=[...lab.groups];
    if (remove) {
      if (!window.confirm("Remove "+original.label+" from this LLAB? Evaluators keep submission access until removed in Staffing.")) return;
      groups.splice(index,1);
    } else groups[index]=draft;
    setBusy(true);
    try {await save(groups);close();}
    catch(e) {setError(e.message);setBusy(false);}
  }
  return <Drawer title={original ? "Edit group" : "New group"} modal onClose={cancel}>
    <div className="fb-picker group-editor">
      <h3>{labLabel(lab)}</h3>
      <Field label="Group name">
        <input value={name} maxLength={48} disabled={busy} onChange={e=>setName(e.target.value)} aria-invalid={duplicate}/>
      </Field>
      <div className="to-views" role="group" aria-label="Group assignments">
        <button aria-pressed={!staff} onClick={()=>setStaff(false)}>Cadets ({cadets.size})</button>
        <button aria-pressed={staff} onClick={()=>setStaff(true)}>Evaluators ({evaluators.size})</button>
      </div>
      {staff && [...evaluators].some(id=>!lab.evaluators.includes(id)) && <p role="status">Once you save, these evaluators can submit feedback for this LLAB.</p>}
      <RosterPicker key={String(staff)} people={choices} label={staff ? "Group evaluators" : "Group cadets"}
        ids={staff ? evaluators : cadets} onChange={staff ? setEvaluators : setCadets}
        disabled={busy} evaluators={staff} blocked={blocked}/>
    </div>
    <footer className="group-footer">
      {(duplicate || error) && <p className="error" role="alert">{duplicate ? "Choose a different group name." : error}</p>}
      <div className="actions">
        {original && <button className="group-remove" aria-label={"Remove "+original.label} title="Remove group"
          disabled={busy} onClick={()=>submit(true)}><Trash2 size={16}/><span>Remove group</span></button>}
        <button disabled={busy} onClick={cancel}>Cancel</button>
        <button className="primary" disabled={busy || !label || duplicate || (!changed && !!original)} onClick={()=>submit()}>
          {busy ? "Saving…" : "Save group"}
        </button>
      </div>
    </footer>
  </Drawer>;
}

export default function EvaluationGroups({board,labs,lab,select,save}) {
  const [index,setIndex]=useState(null),[busy,setBusy]=useState(""),[error,setError]=useState("");
  const [pages,setPages]=useState(null);
  const request=useRef();
  const {groups}=lab, roster=directory(board.people);
  const cadets=groups.flatMap(g=>g.cadets), evaluators=groups.flatMap(g=>g.evaluators);
  const ungrouped=lab.evaluators.filter(id=>!evaluators.includes(id) && roster.get(id)?.eligible);
  const issues=groups.map(g=>groupIssue(g,roster));
  const outdated=issues.includes("Check roster");
  const ready=groups.length>0 && lab.codes.length>0 && !issues.some(Boolean);
  const pageCount=groups.reduce((n,g)=>n+sheetCount(lab.codes,g.cadets)*g.evaluators.length,0);
  const options=labs.map(l=>({value:l.eventId,
    label:labLabel(l)+(l!==lab && l.groups.length ? " ("+count(l.groups.length,"group")+")" : "")}));
  useEffect(()=>{
    const reset=()=>setPages(null);
    window.addEventListener("afterprint",reset);
    return ()=>{request.current?.abort();window.removeEventListener("afterprint",reset);};
  },[]);

  const persist=next=>save({kind:"groups",...labKey(lab),groups:next});
  async function replace(next,prompt) {
    if (busy || !window.confirm(prompt)) return;
    setError("");setBusy("saving");
    try {await persist(next);}
    catch(e) {setError(e.message);}
    finally {setBusy("");}
  }
  async function printAll() {
    if (busy || !ready) return;
    setError("");setBusy("printing");
    const controller=new AbortController();
    request.current=controller;
    try {
      // Resolve names and Flights at print time and fail closed on plan changes.
      const latest=board.demo ? board : await api(board.administrator ? "/feedback/admin" : "/feedback",undefined,{signal:controller.signal});
      const current=latest.labs.find(l=>l.eventId===lab.eventId);
      const people=directory(latest.people);
      if (!latest.lead || latest.me!==board.me || latest.term.termId!==board.term.termId ||
          current?.version!==lab.version || current.eventVersion!==lab.eventVersion ||
          current.groups.some(g=>groupIssue(g,people))) throw Error("The LLAB or roster changed. Reopen feedback before printing.");
      const packet=current.groups.flatMap(g=>{
        const ids=new Set(g.cadets);
        const members=latest.people.filter(p=>ids.has(p.personId));
        return g.evaluators.flatMap(id=>printPages(Object.keys(current.opportunities),members,g.label,fullName(people.get(id))));
      });
      flushSync(()=>setPages(packet));
      window.print();
    } catch(e) {
      if (!controller.signal.aborted) {setPages(null);setError(e.message);}
    } finally {setBusy("");}
  }
  return <section className="eval-groups">
    <div className="to-bar to-lab">
      {labs.length===1 ? <strong>{labLabel(lab)}</strong> :
        <Select label="LLAB" value={lab.eventId} onChange={select} options={options} disabled={!!busy}/>}
      {board.matrixWritable && <button disabled={!!busy || outdated} onClick={()=>{setIndex(groups.length);setError("");}}>
        <Plus size={16}/>Add group
      </button>}
      <button className="primary" onClick={printAll} disabled={!!busy || !ready}>
        <Printer size={16}/>{busy==="printing" ? "Preparing sheets…" : "Print all sheets"}
      </button>
    </div>
    {error && <p role="alert" className="error">{error}</p>}
    {!groups.length ? <p className="fb-subtle">No groups yet.</p> : <>
      <div className="group-counts">
        <b>{count(groups.length,"group")}</b><span>{count(cadets.length,"cadet")}</span>
        <span>{count(evaluators.length,"evaluator")}</span>{ready && <span>{count(pageCount,"page")}</span>}
      </div>
      {outdated && <div className="fb-check">The roster changed. Clear unavailable assignments before editing or printing.
        {board.matrixWritable && <button disabled={!!busy} onClick={()=>replace(groups.map(g=>({...g,
          evaluators:g.evaluators.filter(id=>roster.get(id)?.eligible),cadets:g.cadets.filter(id=>roster.has(id))})),
          "Remove inactive cadets and ineligible evaluators from all groups for this LLAB?")}>Clear unavailable assignments</button>}
      </div>}
      <table className="group-list" aria-label="Evaluation groups">
        <thead><tr><th scope="col">Group</th><th scope="col">Evaluators</th><th scope="col">Cadets</th></tr></thead>
        <tbody>{groups.map((g,i)=><tr key={g.label}>
          <th scope="row">
            <div>{g.label}
              {board.matrixWritable && <button disabled={!!busy || outdated} title={"Edit "+g.label}
                aria-label={"Edit "+g.label} onClick={()=>{setIndex(i);setError("");}}><Pencil size={16}/></button>}
            </div>
            <span className="group-size">{count(g.cadets.length,"cadet")}</span>
            {issues[i] && <small>{issues[i]}</small>}
          </th>
          <td><span className="group-mobile-label">Evaluators</span>
            {g.evaluators.length ? g.evaluators.map(id=><div key={id}>{fullName(roster.get(id))}</div>) : "Unassigned"}</td>
          <td><span className="group-mobile-label">{count(g.cadets.length,"cadet")}</span>
            {g.cadets.length ? <ul>{g.cadets.map(id=>{
              const person=roster.get(id);
              return <li key={id}>{fullName(person)}{person && <small>{person.flight}</small>}</li>;
            })}</ul> : "Unassigned"}</td>
        </tr>)}</tbody>
      </table>
      {!lab.codes.length && <p className="fb-check">Add training objectives before printing.</p>}
    </>}
    {!!ungrouped.length && <p className="fb-subtle"><b>Awaiting group assignment</b><br/>{ungrouped.map(id=>fullName(roster.get(id))).join(", ")}</p>}
    {index!==null && <GroupEditor lab={lab} index={index} people={board.people} save={persist} close={()=>setIndex(null)}/>}
    {pages && <Printable lab={lab} pages={pages}/>}
  </section>;
}
