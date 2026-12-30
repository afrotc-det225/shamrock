import React, {useRef, useState} from "react";
import {CirclePlay, RotateCcw, X} from "lucide-react";
import {entryFields, reviewedPlan, reviewedRows} from "../feedback-validation.mjs";
import {Select} from "./components";
import {CadetField} from "./FeedbackPicker";
import {commentCount} from "./FeedbackDraft";
import {restoreFeedback} from "./feedback-storage";
import {byCode} from "./FeedbackFields";
import {practiceBoard,samplePeople,samplePlan} from "./feedback-demo";

const roles=["Evaluator","Cadet","Flight Commander","OGV"];
const landing={"Evaluator":"Submit feedback","Cadet":"Received","Flight Commander":"My Flight","OGV":"OGV records"};

// Produce a real image. Even the example goes through preparePhoto and
// the same transcription service as a picture selected from the camera roll.
function sample(codes) {
  const sampleCodes=codes.slice(0,3);
  const rows=[
    {name:"Brooks, Quinn",flight:"Alpha",objectives:[sampleCodes[0]],comment:"Clear briefing. Confirm each team’s task before starting."},
    {name:"Chen, Logan",flight:"Bravo",objectives:[sampleCodes[1] || sampleCodes[0]],comment:"You brought both teams into the discussion."},
  ];
  const canvas=document.createElement("canvas");
  canvas.width=1280;canvas.height=850;
  const c=canvas.getContext("2d");
  c.fillStyle="#fff";c.fillRect(0,0,canvas.width,canvas.height);
  c.fillStyle="#0c2340";c.font="bold 36px system-ui";
  c.fillText("Practice LLAB",48,74);
  c.font="26px system-ui";
  c.fillText("Falcon     Evaluator: Sam Sample",48,124);
  sampleCodes.forEach((code,i)=>c.fillText("TO "+byCode(code),48,190+i*38));
  c.strokeStyle="#566479";c.lineWidth=2;
  const columns=[48,318,475,580,1232];
  for (const x of columns) c.strokeRect(x,320,0,466);
  for (const y of [320,386,586,786]) c.strokeRect(48,y,1184,0);
  c.font="bold 25px system-ui";
  ["Last, first","Flight","TO","Feedback"].forEach((label,i)=>c.fillText(label,columns[i]+16,362));
  rows.forEach((row,i)=>{
    const y=464+i*200;
    c.font="26px system-ui";c.fillStyle="#192e46";
    c.fillText(row.name,64,y);c.fillText(row.flight,334,y);
    c.font="italic 31px Georgia, serif";c.fillStyle="#194382";
    c.fillText(row.objectives[0],493,y);
    const lines=row.comment.match(/.{1,39}(?:\s|$)/g);
    lines.forEach((line,j)=>c.fillText(line,596,y+j*48,620));
  });
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob
    ? resolve(new File([blob],"Practice sheet.png",{type:"image/png"}))
    : reject(Error("Couldn’t prepare the sample sheet.")),"image/png"));
}

// A separate writer per evaluator and LLAB mirrors the live draft boundary.
// Retain the selected LLAB across role changes without sharing drafts.
function practiceEditor(scan,tools,sample,people) {
  const drafts=new Map();
  return {sample,tools,scan,
    async openDraft(lab) {
      const id=lab?.eventId, value=drafts.get(id);
      const storage={
        async write(next) {if (next) drafts.set(id,next); else drafts.delete(id);},
        async check() {},
      };
      if (!value) return {storage};
      return {...restoreFeedback([...value.drafts.values()],value.sheets,lab,people),storage};
    },
    clear(id){drafts.delete(id);},
  };
}

export default function FeedbackDemo(props) {
  const [generation,reset]=useState(0);
  return <Session key={generation} {...props} reset={()=>reset(n=>n+1)}/>;
}

function Session({Workspace,people:directory,labs:weeks,me,planner,scan,reset,exit}) {
  const tools=useRef(null),selector=useRef(null);
  React.useEffect(()=>{selector.current?.focus({preventScroll:true});},[]);
  const [scenario,setScenario]=useState(()=>practiceBoard(directory,weeks,me));
  const {labs,operator}=scenario;
  const [examples]=useState(()=>samplePeople(scenario.people).filter(p=>!scenario.people.some(c=>c.personId===p.personId)));
  const [includeExamples,setIncludeExamples]=useState(false);
  const people=includeExamples ? [...scenario.people,...examples] : scenario.people;
  const [evaluator,setEvaluator]=useState(scenario.evaluator);
  // A closed-over session holds only these copies, never the live board.
  const [editors]=useState(()=>{
    const roster=[...scenario.people,...examples];
    const loadSample=codes=>{setIncludeExamples(true);return sample(codes);};
    const addObjectives=id=>setScenario(previous=>({...previous,labs:previous.labs.map(lab=>
      lab.eventId===id && !Object.keys(lab.opportunities).length ? {...lab,opportunities:samplePlan()} : lab)}));
    return new Map(scenario.people.filter(p=>p.eligible || p.personId===operator).map(({personId})=>{
      const event=personId===scenario.evaluator ? scenario.event :
        labs.find(l=>l.groups.some(g=>g.evaluators.includes(personId)))?.eventId;
      return [personId,{...practiceEditor(scan,tools,loadSample,roster),event,roster:scenario.people,samplePeople:examples,addObjectives}];
    }));
  });
  const [role,setRole]=useState("Evaluator");
  const [mode,setMode]=useState(landing.Evaluator);
  const [person,setPerson]=useState(()=>{
    const group=labs.find(l=>l.eventId===scenario.event)?.groups.find(g=>g.evaluators.includes(evaluator));
    return people.find(p=>group?.cadets.includes(p.personId)) || people[0];
  });
  const [entries,setEntries]=useState([]);
  const [message,setMessage]=useState("");
  const [saved,setSaved]=useState(()=>new Map());
  const find=id=>people.find(p=>p.personId===id);
  const flights=new Map(people.map(p=>[p.flightId || "",p.flight || "Unassigned"]));
  const flightId=person.flightId || "";
  const ogv=role==="OGV", commander=role==="Flight Commander";
  const assigned=people.filter(p=>p.personId===operator || (p.eligible && labs.some(l=>l.evaluators.includes(p.personId))));
  const actor=ogv ? operator : evaluator;
  const assignment=lab=>lab.groups.find(group=>group.evaluators.includes(actor));
  const canSubmit=lab=>ogv || (role==="Evaluator" && (actor===operator || lab.evaluators.includes(actor)));
  const demo=editors.get(actor);
  const actorDrafts=saved.get(actor) || new Map();
  const counts=new Map();
  for(const entry of entries) counts.set(entry.personId,(counts.get(entry.personId)||0)+1);
  function navigate(tab) {setMode(tab);setMessage("");}
  function preview(next) {
    if(next==="Evaluator" && !assigned.some(p=>p.personId===evaluator)) setEvaluator(operator);
    setRole(next);
    navigate(landing[next]);
  }
  function remember(event,dirty) {
    setSaved(previous=>{
      const next=new Map(previous.get(actor));
      if (dirty) next.set(event,Date.now());else next.delete(event);
      return new Map(previous).set(actor,next);
    });
  }
  function recipient(row,lab) {
    const p=find(row.personId);
    if (!p || (row.fromGroup && !assignment(lab)?.cadets.includes(row.personId))) throw Error("Select a demo cadet.");
    return {...row,recipient:p.lastName+", "+p.firstName};
  }
  async function save(body) {
    const lab=labs.find(l=>l.eventId===body.eventId);
    if (body.kind==="publish") {
      if(!lab || !canSubmit(lab)) throw Error("Select an assigned evaluator.");
      const {rows}=reviewedRows(body,lab);
      const author=find(actor);
      const evaluator=author.firstName+" "+author.lastName;
      const published=rows.map(row=>({...recipient(row,lab),entryId:crypto.randomUUID(),version:1,evaluator,
        label:lab.label,week:lab.week,startAt:lab.startAt,eventId:lab.eventId}));
      setEntries([...published,...entries]);
      demo.clear(lab.eventId);remember(lab.eventId,false);
      setPerson(find(rows[0].personId));preview("Cadet");
      setMessage("Published "+commentCount(rows.length)+" in demo.");
      return;
    }
    if (!ogv) throw Error("You can’t do this in the demo.");
    if (["plan","staffing","groups"].includes(body.kind)) {
      const {opportunities,evaluators,roles,groups}=reviewedPlan(lab,body);
      const updated={...lab,opportunities,evaluators,roles,groups,version:lab.version+1,
        confirmed:body.kind==="plan" || lab.confirmed};
      setScenario({...scenario,labs:labs.map(l=>l===lab ? updated : l)});
      const newMember=body.kind==="groups" ? groups.find(g=>!lab.groups.some(old=>
        old.label===g.label && JSON.stringify(old.evaluators)===JSON.stringify(g.evaluators) &&
        JSON.stringify(old.cadets)===JSON.stringify(g.cadets))) : undefined;
      const next=newMember?.evaluators.find(id=>editors.has(id)) ||
        evaluators.find(id=>!lab.evaluators.includes(id) && editors.has(id)) ||
        groups.flatMap(g=>g.evaluators).find(id=>editors.has(id)) || evaluators.find(id=>editors.has(id));
      if(next) {
        setEvaluator(next);
        editors.get(next).event=lab.eventId;
      }
      setMessage("Saved in demo.");
      return;
    }
    if (body.kind==="withdraw") {
      setEntries(entries.filter(entry=>entry.entryId!==body.entryId));
      setMessage("Demo comment withdrawn.");
      return;
    }
    if (body.kind==="correct") {
      const next=recipient(entryFields(body));
      setEntries(entries.map(e=>e.entryId===body.entryId ? {...e,...next,version:e.version+1} : e));
      setPerson(find(next.personId));
      setMessage("Demo correction saved.");
      return;
    }
    throw Error("You can’t do this in the demo.");
  }
  const board={people,entries,demo:true,writable:true,scan:!!scan,archive:false,term:{termId:"demo"},
    me:role==="Cadet" ? person.personId : commander ? "demo-commander" : actor,
    lead:ogv,evaluations:ogv,planner:ogv && planner,matrixWritable:ogv,
    flight:commander ? {id:person.flightId,label:flights.get(flightId)} : null,
    labs:labs.map(l=>({...l,canSubmit:canSubmit(l),myGroup:assignment(l)}))};
  return <div className="fb-demo-layer">
    <header className="fb-demo-bar" aria-label="Feedback demo">
      <strong><CirclePlay size={19}/>Demo</strong>
      <select ref={selector} aria-label="Demo role" value={role} onChange={e=>preview(e.target.value)}>
        {roles.map(r=><option key={r}>{r}</option>)}
      </select>
      {role==="Evaluator" && assigned.length===1 && <span className="fb-demo-actor">{assigned[0].firstName} {assigned[0].lastName}</span>}
      {role==="Evaluator" && assigned.length>1 && <CadetField label="Evaluator" people={assigned} value={evaluator}
        onChange={id=>{setEvaluator(id);navigate(landing.Evaluator);}}/>}
      {role==="Cadet" && <CadetField counts={counts} people={[...people].sort((a,b)=>Number(counts.has(b.personId))-Number(counts.has(a.personId)))} value={person.personId} onChange={id=>setPerson(find(id))}/>}
      {commander && <Select label="Flight" value={flightId} onChange={id=>setPerson(people.find(p=>(p.flightId || "")===id))}
        options={Array.from(flights,([value,label])=>({value,label}))}/>}
      {!scan && mode==="Submit feedback" && <span role="status">Scanning unavailable</span>}
      <div className="fb-demo-actions">
        <div ref={tools}/>
        <button onClick={reset} aria-label="Reset demo" title="Reset demo"><RotateCcw size={16}/></button>
        <button onClick={exit} aria-label="Exit demo"><X size={17}/><span>Exit demo</span></button>
      </div>
    </header>
    <Workspace key={role+"/"+actor+"/"+(commander ? flightId : "")} {...{board,mode,navigate,message,save,remember,demo}} saved={actorDrafts} records={board}/>
  </div>;
}
