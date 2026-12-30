import React, {useEffect, useRef, useState} from "react";
import {LockKeyhole} from "lucide-react";
import {Drawer, Empty, SearchBox, Select} from "./components";
import {filterPeople,placement} from "./FeedbackPicker";
import {labKey, labLabel} from "./FeedbackFields";
import {FeedbackWeeks} from "./FeedbackWeeks";
import {move, pinWeekHeader} from "./feedback-matrix";
import {compareCadetsForDisplay} from "../../../packages/domain/src/cadet-display-order";
import "./FeedbackStaffing.css";

const fullName = p => [p.firstName, p.lastName].filter(Boolean).join(" ");
const standard = ["POCIC", "Assistant", "Walkthrough"];
const slots = lab => new Map([
  ...Object.entries(lab.roles),
  ...lab.evaluators.map(id=>[id,"Evaluator"]),
]);
const duty = role => role?.label ?? role;
const invalid = role => typeof role==="object" &&
  (!role.label.trim() || /[\x00-\x1f\x7f]/.test(role.label) || /^(pocic|eval(?:uator)?s?)$/i.test(role.label.trim()));

function StaffingEditor({board, lab, personId, people, save, close}) {
  // Keep the starting version and roster order fixed while the draft is open.
  const [original] = useState(()=>slots(lab));
  const [draft,setDraft] = useState(()=>new Map([...original].map(([id,label])=>
    [id,label==="Evaluator" || standard.includes(label) ? label : {label}])));
  const [search,setSearch] = useState("");
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const changed = original.size!==draft.size || [...draft].some(([id,r])=>duty(r)!==original.get(id));
  const pocic = [...draft].find(([,r])=>r==="POCIC")?.[0];
  const evaluators = [...draft].filter(([,r])=>r==="Evaluator").map(([id])=>id);
  const canEdit = role => board.matrixWritable && (role==="Evaluator" ? board.evaluations : !role || board.planner);
  const stale = [...draft].find(([id,r])=>canEdit(r) && !people.get(id)?.eligible);
  const invalidName = [...draft].find(([,r])=>canEdit(r) && invalid(r));
  const ready = board.matrixWritable && changed && !busy && !invalidName && !stale;
  const groupedCadets=new Set(lab.groups?.flatMap(g=>g.cadets));
  const affected=lab.groups?.filter(g=>g.evaluators.some(id=>!evaluators.includes(id))) || [];
  const activeEvaluators = evaluators.filter(id=>people.get(id)?.eligible).length;
  const selected=useRef(null);
  const shown = filterPeople([...people.values()],search).filter(p=>p.eligible || original.has(p.personId));
  useEffect(()=>{
    selected.current?.scrollIntoView({block:"center"});
  },[personId]);

  useEffect(()=>{
    if (!changed) return;
    const warn = e=>{e.preventDefault();e.returnValue="";};
    window.addEventListener("beforeunload",warn);
    return ()=>window.removeEventListener("beforeunload",warn);
  },[changed]);

  function cancel() {
    if (!busy && (!changed || window.confirm("Discard unsaved staffing changes?"))) close();
  }

  function change(id,role) {
    const next = new Map(draft);
    if (role==="POCIC" && pocic && id!==pocic) {
      if (!window.confirm("Replace "+fullName(people.get(pocic))+" with "+fullName(people.get(id))+
          " as POCIC? The previous POCIC will have no duty for this LLAB.")) return;
      next.delete(pocic);
    }
    if (role) next.set(id,role);
    else next.delete(id);
    setDraft(next);
    setError("");
  }

  async function submit() {
    if (!ready) return;
    const roles = Object.fromEntries([...draft].filter(([,r])=>r!=="Evaluator")
      .map(([id,role])=>[id,duty(role).trim()]));
    setBusy(true);
    try {
      await save({kind:"staffing",...labKey(lab),
        ...(board.evaluations ? {evaluators} : {}), ...(board.planner ? {roles} : {})});
      close();
    } catch(e) {
      setError(e.message);
      setBusy(false);
    }
  }

  return <Drawer title="LLAB staffing" modal onClose={cancel}>
    <div className="staff-editor">
      <div className="staff-intro">
        <h3>{labLabel(lab)}</h3>
        <p>{pocic && people.get(pocic)?.eligible ? fullName(people.get(pocic))+" is POCIC" : "No POCIC assigned"}. {activeEvaluators} evaluator{activeEvaluators===1 ? "" : "s"} assigned.</p>
        <SearchBox value={search} onChange={setSearch} type="search" placeholder="Search POC"/>
      </div>
      <div className="staff-list">
        {!shown.length && <Empty>No matching POC.</Empty>}
        {shown.map(p=>{
          const id = p.personId, role = draft.get(id), name = fullName(p);
          const locked = !canEdit(role);
          const custom = typeof role==="object";
          return <div className="staff-person" key={id} ref={id===personId ? selected : null} data-selected={id===personId}>
            <div><strong>{name}</strong>
              <small>{p.eligible ? placement(p) : "No longer eligible"}</small>
            </div>
            {locked ? <span className="staff-locked">
              <LockKeyhole size={13} aria-hidden/>{duty(role) || "Available"}
            </span> :
            <select aria-label={"Role for "+name} disabled={busy} value={custom ? "Other" : role || ""}
              onChange={e=>change(id,e.target.value==="Other" ? {label:""} : e.target.value)}>
              <option value="">Unassigned</option>
              {board.evaluations && <option value="Evaluator" disabled={!p.eligible || groupedCadets.has(id)}>
                {groupedCadets.has(id) ? "Evaluator (in cadet group)" : "Evaluator"}
              </option>}
              {board.planner && [...standard,"Other"].map(r=><option key={r} disabled={!p.eligible}>{r}</option>)}
            </select>}
            {!locked && custom && <input aria-label={"Other role for "+name} maxLength={48} disabled={busy || !p.eligible}
              placeholder="Role name" value={role.label} aria-invalid={invalid(role)}
              onChange={e=>change(id,{label:e.target.value})}/>}
          </div>;
        })}
      </div>
      <footer>
        {!!affected.length && <p role="status">Saving will also remove evaluators from {affected.map(g=>g.label).join(", ")}. Review those groups before printing.</p>}
        {stale && <p role="alert">Remove the assignment for {fullName(people.get(stale[0]))} before saving.</p>}
        {invalidName && <p role="alert">Enter a role name for {fullName(people.get(invalidName[0]))}. To assign a POCIC or evaluator, choose that role from the list.</p>}
        {error && <p role="alert" className="error">{error}</p>}
        <div className="actions">
          <button onClick={cancel} disabled={busy}>{board.matrixWritable ? "Cancel" : "Close"}</button>
          {board.matrixWritable && <button className="primary" disabled={!ready}
            onClick={submit}>{busy ? "Saving…" : "Save staffing"}</button>}
        </div>
      </footer>
    </div>
  </Drawer>;
}

export default function FeedbackStaffing({board,labs,save}) {
  const [editing,setEditing] = useState(null);
  const [query,setQuery] = useState("");
  const [filter,setFilter] = useState("");
  if (!labs.length) return <Empty>No active LLABs this semester.</Empty>;

  const roster = new Map(board.people.filter(p=>p.eligible).map(p=>[p.personId,p]));
  const directory = new Map(board.people.map(p=>[p.personId,p]));
  let former = 0;
  const columns = labs.map(lab=>{
    const booked = slots(lab);
    for (const id of booked.keys()) {
      if (!roster.has(id)) roster.set(id,directory.get(id) || {personId:id,firstName:"Former POC "+(++former),lastName:"",asYear:""});
    }
    const active = id=>roster.get(id)?.eligible;
    const pocic = [...booked].some(([id,role])=>role==="POCIC" && active(id));
    return {lab,booked,pocic,count:lab.evaluators.filter(active).length};
  });
  const gaps = [
    {key:"lead",label:"No POCIC",test:c=>!c.pocic},
    {key:"eval",label:"No evaluator",test:c=>!c.count},
  ];
  const visible = filter ? columns.filter(gaps.find(g=>g.key===filter).test) : columns;
  const ordered=[...roster.values()].sort(compareCadetsForDisplay);
  const rows=filterPeople(ordered,query);
  function edit(lab,personId) {
    setEditing({lab,personId,people:new Map(ordered.map(p=>[p.personId,p]))});
  }

  return <section className="fb-staffing">
    <div className="staff-tools">
      <SearchBox value={query} onChange={setQuery} placeholder="Search POC or Flight" type="search"/>
      <Select label="Staffing filter" value={filter} onChange={setFilter}
        options={[{value:"",label:"All LLABs"},...gaps.map(g=>({value:g.key,label:g.label+" ("+columns.filter(g.test).length+")"}))]}/>
    </div>
    {!board.matrixWritable && <p className="staff-locked"><LockKeyhole size={15}/>Read-only</p>}
    {!visible.length ? <Empty>Every LLAB has someone in this role. <button onClick={()=>setFilter("")}>Show all LLABs</button></Empty> :
    !rows.length ? <Empty>{query ? "No matching POC." : "No POC on the current roster."}</Empty> :
    <FeedbackWeeks className="staff-scroll">
      <table ref={pinWeekHeader} className="staff-table" aria-label="LLAB staffing">
        <thead><tr>
          <th scope="col">POC</th>
          {visible.map(({lab,pocic,count})=>{
            const coverage=(pocic ? "POCIC assigned" : "No POCIC")+", "+count+" evaluator"+(count===1 ? "" : "s");
            return <th key={lab.eventId} scope="col" data-gap={!pocic || !count}>
              <button title={labLabel(lab)+" ("+coverage+")"} aria-label={"Staff "+labLabel(lab)} aria-description={coverage}
                onClick={()=>edit(lab)}>{lab.week ? "TW-"+lab.week : lab.label}</button>
            </th>;
          })}
        </tr></thead>
        <tbody onKeyDown={move}>{rows.map((p,r)=>{
          const id=p.personId;
          const total=columns.filter(c=>c.booked.has(id)).length;
          const count=columns.filter(c=>c.booked.get(id)==="Evaluator").length;
          return <tr key={id} data-year-start={r>0 && rows[r-1].asYear!==p.asYear}>
            <th scope="row">{fullName(p)}
              <small>{p.eligible ? placement(p) : "No longer eligible"}</small>
              <small>{total} LLAB{total===1 ? "" : "s"}{count>0 && (count===total ? " as evaluator" : ", "+count+" as evaluator")}</small>
            </th>
            {visible.map(({lab,booked},c)=>{
              const role=booked.get(id);
              const label=[fullName(p),labLabel(lab),role || (p.eligible ? "Available" : "Ineligible")].join(", ");
              return <td key={lab.eventId} data-duty={role && (!p.eligible ? "inactive" : ["Evaluator",...standard].includes(role) ? role : "custom")}>
                <button title={label} aria-label={label} tabIndex={r || c ? -1 : 0}
                  onClick={()=>edit(lab,id)}>{role || ""}</button>
              </td>;
            })}
          </tr>;
        })}</tbody>
      </table>
    </FeedbackWeeks>}
    {editing && <StaffingEditor {...editing} board={board} save={save} close={()=>setEditing(null)}/>}
  </section>;
}
