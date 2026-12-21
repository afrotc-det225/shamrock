import {createPortal} from "react-dom";
import React, {useState} from "react";
import {Printer, X} from "lucide-react";
import {Select, Empty} from "./components";
import {byCode, cadetLabel, labLabel, labOptions, labKey} from "./FeedbackFields";
import {levels,objectives} from "../training-objectives.mjs";

export function Worksheet({lab}) {
  return <>
    <button type="button" onClick={()=>window.print()}><Printer size={16}/>Print blank sheet</button>
    {createPortal(<section className="fb-print">
      <h2>LLAB feedback · {labLabel(lab)}</h2>
      <p>Evaluator ____________________________________   Date _______________</p>
      <p>{lab.codes.map(byCode).join("  /  ")}</p>
      <p>One cadet per row. Give a specific example and a next step. Use TO numbers.</p>
      <table><thead><tr><th>Last, first · Flight</th><th>TOs</th><th>Observation and feedback</th></tr></thead>
        <tbody>{Array.from({length:9},(_,i)=><tr key={i}><td/><td/><td/></tr>)}</tbody></table>
    </section>, document.body)}
  </>;
}

function Plan({lab,board,save}) {
  const [plan,setPlan]=useState(lab.opportunities),[ids,setIds]=useState(lab.evaluators);
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const candidates=board.people.filter(p=>p.eligible);
  const codes=Object.keys(plan).sort();
  const labels=new Map(candidates.map(p=>[p.personId,cadetLabel(p)]));
  async function submit() {
    if (codes.some(code=>!Object.keys(plan[code]).length)) return setError("Choose a classification for each objective or remove it.");
    setBusy(true);
    try {await save({kind:"plan",...labKey(lab),opportunities:plan,evaluators:ids});}
    catch(e) {setError(e.message);}
    finally {setBusy(false);}
  }
  return <fieldset className="fb-plan" disabled={!board.writable || busy}>
    <h3>POC evaluators</h3>
    <p>Assign qualified evaluators for this LLAB. Check conflicts with XP before saving.</p>
    <Select label="Add evaluator" value="" onChange={id=>id && setIds([...ids,id])} options={[
      {value:"",label:"Select a POC cadet"},...candidates.filter(p=>!ids.includes(p.personId))
        .map(p=>({value:p.personId,label:cadetLabel(p)}))]}/>
    <div className="fb-actions">{ids.map(id=><button key={id} onClick={()=>setIds(ids.filter(i=>i!==id))}>
      {labels.get(id) || "Remove inactive evaluator"} <X size={15}/>
    </button>)}</div>
    <h3>Training opportunities</h3>
    <p>Choose Planned for each intended group. After LLAB, mark Yes or No for the opportunity to practice. Leave other groups blank.</p>
    {codes.map(code=><section key={code} className="fb-objective">
      <strong>TO {byCode(code)}</strong>
      <div>{levels.map(level=><Select key={level} label={level} aria-label={"TO "+code+" "+level}
        value={plan[code][level]||""} onChange={value=>{
          const cells={...plan[code]};
          if (value) cells[level]=value;
          else delete cells[level];
          setPlan({...plan,[code]:cells});
        }} options={[{value:"",label:"—"},{value:"planned",label:"Planned"},{value:"yes",label:"Yes"},{value:"no",label:"No"}]}/>)}</div>
      <button aria-label={"Remove TO "+code} onClick={()=>{const next={...plan};delete next[code];setPlan(next);}}><X size={16}/></button>
    </section>)}
    <Select label="Add objective" value="" onChange={code=>code && setPlan({...plan,[code]:{}})}
      options={[{value:"",label:"Choose a TO"},...Object.keys(objectives).filter(c=>!codes.includes(c)).map(c=>({value:c,label:byCode(c)}))]}/>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="fb-actions"><button className="primary" onClick={submit}>Save LLAB plan</button>
      {!!codes.length && <Worksheet lab={{...lab,codes}}/>}</div>
  </fieldset>;
}

export default function FeedbackPlans({board,labs,save}) {
  const [event,setEvent]=useState(labs[0]?.eventId);
  const lab=labs.find(l=>l.eventId===event) || labs[0];
  if (!lab) return <Empty>No active LLABs this semester.</Empty>;
  return <>
    <Select label="LLAB" options={labOptions(labs)} value={lab.eventId} onChange={setEvent}/>
    <Plan key={event+"-"+lab.version} lab={lab} board={board} save={save}/>
    <details className="fb-summary"><summary>Semester opportunities</summary>
      <p>LLABs with an opportunity out of all saved plans for each classification. Pending debriefs count only in the total.</p>
      <table><thead><tr><th>TO</th>{levels.map(level=><th key={level}>{level}</th>)}</tr></thead>
        <tbody>{Object.keys(objectives).filter(c=>labs.some(l=>l.version && l.opportunities[c])).map(code=>
          <tr key={code}><th>{code}</th>{levels.map(level=>{
            const values=labs.filter(l=>l.version).map(l=>l.opportunities[code]?.[level]).filter(Boolean);
            return <td key={level}>{values.length ? values.filter(v=>v==="yes").length+" / "+values.length : "—"}</td>;
          })}</tr>)}</tbody></table>
    </details>
  </>;
}
