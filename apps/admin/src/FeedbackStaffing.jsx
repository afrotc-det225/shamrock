import React, {useEffect, useState} from "react";
import {LockKeyhole} from "lucide-react";
import {Drawer, Empty, SearchBox} from "./components";
import {labKey, labLabel} from "./FeedbackFields";
import {move} from "./feedback-matrix";
import {eventZone} from "./time";
import "./FeedbackStaffing.css";

const date = new Intl.DateTimeFormat("en-US", {timeZone:eventZone, month:"short", day:"numeric"});
const fullName = p => [p.firstName, p.lastName].filter(Boolean).join(" ");
const matches = (p,query) => [fullName(p), p.lastName+", "+p.firstName, p.flight, p.asYear]
  .some(s=>s?.toLowerCase().includes(query.trim().toLowerCase()));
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
  const canEdit = role => board.writable && (role==="Evaluator" ? board.lead : !role || board.planner);
  const stale = [...draft].find(([id,r])=>canEdit(r) && !people.get(id)?.eligible);
  const invalidName = [...draft].find(([,r])=>canEdit(r) && invalid(r));
  const ready = board.writable && changed && !busy && !invalidName && !stale;
  const groupedCadets=new Set(lab.groups?.flatMap(g=>g.cadets));
  const affected=lab.groups?.filter(g=>g.evaluators.some(id=>!evaluators.includes(id))) || [];
  const activeEvaluators = evaluators.filter(id=>people.get(id)?.eligible).length;
  const priority = p => p.personId===personId ? 0 : original.has(p.personId) ? 1 : 2;
  const shown = [...people.values()].filter(p=>(p.eligible || original.has(p.personId)) && matches(p,search))
    .sort((a,b)=>priority(a)-priority(b));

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
      if (!window.confirm("Move POCIC from "+fullName(people.get(pocic))+" to "+fullName(people.get(id))+
          "? The previous POCIC will be unassigned.")) return;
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
        ...(board.lead ? {evaluators} : {}), ...(board.planner ? {roles} : {})});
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
          return <div className="staff-person" key={id} data-selected={id===personId}>
            <div><strong>{name}</strong>
              <small>{p.eligible ? p.flight+" Flight, "+p.asYear : "No longer eligible"}</small>
            </div>
            {locked ? <span className="staff-locked">
              <LockKeyhole size={13} aria-hidden/>{duty(role) || "Available"}
            </span> :
            <select aria-label={"Role for "+name} disabled={busy} value={custom ? "Other" : role || ""}
              onChange={e=>change(id,e.target.value==="Other" ? {label:""} : e.target.value)}>
              <option value="">Unassigned</option>
              {board.lead && <option value="Evaluator" disabled={!p.eligible || groupedCadets.has(id)}>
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
        {invalidName && <p role="alert">Enter a role name for {fullName(people.get(invalidName[0]))}. Use the menu for POCIC or evaluator assignments.</p>}
        {error && <p role="alert" className="error">{error}</p>}
        <div className="actions">
          <button onClick={cancel} disabled={busy}>{board.writable ? "Cancel" : "Close"}</button>
          {board.writable && <button className="primary" disabled={!ready}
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

  const people = new Map(board.people.filter(p=>p.eligible).map(p=>[p.personId,p]));
  const directory = new Map(board.people.map(p=>[p.personId,p]));
  let former = 0;
  const columns = labs.map(lab=>{
    const booked = slots(lab);
    for (const id of booked.keys()) {
      if (!people.has(id)) people.set(id,directory.get(id) || {personId:id,firstName:"Former POC "+(++former)});
    }
    const active = id=>people.get(id)?.eligible;
    const pocic = [...booked].some(([id,role])=>role==="POCIC" && active(id));
    return {lab,booked,pocic,count:lab.evaluators.filter(active).length};
  });
  const gaps = [
    {key:"lead",label:"No POCIC",test:c=>!c.pocic},
    {key:"eval",label:"No evaluator",test:c=>!c.count},
  ];
  const visible = filter ? columns.filter(gaps.find(g=>g.key===filter).test) : columns;
  const rows = [...people.values()].filter(p=>matches(p,query));

  return <section className="fb-staffing">
    <div className="staff-tools">
      <SearchBox value={query} onChange={setQuery} placeholder="Search POC or Flight" type="search"/>
      {gaps.map(g=><button key={g.key} aria-pressed={filter===g.key} onClick={()=>setFilter(filter===g.key ? "" : g.key)}>
        {g.label} <strong>{columns.filter(g.test).length}</strong>
      </button>)}
    </div>
    <p className="staff-hint">{board.writable ? "Select a week or cell to edit. " : "Staffing is read-only. "}
      OGV assigns evaluators. LLAB planners assign all other roles.</p>
    {!visible.length ? <Empty>All LLABs covered for this role. <button onClick={()=>setFilter("")}>Show all LLABs</button></Empty> :
    !rows.length ? <Empty>{query ? "No matching POC." : "No POC on the current roster."}</Empty> :
    <div className="matrix-scroll staff-scroll">
      <table className="staff-table" aria-label="LLAB staffing">
        <thead><tr>
          <th scope="col">POC <small>Semester totals</small></th>
          {visible.map(({lab,pocic,count})=><th key={lab.eventId} scope="col">
            <button title={labLabel(lab)} aria-label={"Staff "+labLabel(lab)} onClick={()=>setEditing({lab,people})}>
              <strong>{lab.week ? "TW-"+lab.week : lab.label}</strong>
              {lab.startAt && <time dateTime={lab.startAt}>{date.format(new Date(lab.startAt))}</time>}
              <span className={pocic ? "" : "staff-gap"}>{pocic ? "POCIC ✓" : "No POCIC"}</span>
              <span className={count ? "" : "staff-gap"}>{count} eval{count===1 ? "" : "s"}</span>
            </button>
          </th>)}
        </tr></thead>
        <tbody onKeyDown={move}>{rows.map((p,r)=>{
          const id=p.personId;
          const total=columns.filter(c=>c.booked.has(id)).length;
          const count=columns.filter(c=>c.booked.get(id)==="Evaluator").length;
          return <tr key={id}>
            <th scope="row">{fullName(p)}
              <small>{p.eligible ? p.flight+" Flight, "+p.asYear : "No longer eligible"}</small>
              <small>{total} LLAB{total===1 ? "" : "s"}, {count} eval{count===1 ? "" : "s"}</small>
            </th>
            {visible.map(({lab,booked},c)=>{
              const role=booked.get(id);
              const label=[fullName(p),labLabel(lab),role || (p.eligible ? "Available" : "Ineligible")].join(", ");
              return <td key={lab.eventId} data-duty={role && (!p.eligible ? "inactive" : ["Evaluator",...standard].includes(role) ? role : "custom")}>
                <button title={label} aria-label={label} tabIndex={r || c ? -1 : 0}
                  onClick={()=>setEditing({lab,people,personId:id})}>{role || ""}</button>
              </td>;
            })}
          </tr>;
        })}</tbody>
      </table>
    </div>}
    {editing && <StaffingEditor {...editing} board={board} save={save} close={()=>setEditing(null)}/>}
  </section>;
}
