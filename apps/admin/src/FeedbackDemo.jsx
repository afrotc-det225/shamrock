import React, {useState} from "react";
import {CirclePlay, RotateCcw, X} from "lucide-react";
import {entryFields, reviewedRows} from "../feedback-validation.mjs";
import {Select} from "./components";
import FeedbackSubmission from "./FeedbackSubmission";
import {commentCount} from "./FeedbackDraft";
import {byCode,labLabel} from "./FeedbackFields";

// No live board, API client, file upload or persistent draft key enters a demo.
const people=[
  ["Quinn","Brooks","Alpha","AS100"],["Logan","Chen","Bravo","AS200"],
  ["Morgan","Diaz","Alpha","AS100"],["Jamie","Reed","Bravo","AS200"],
  ["Skyler","Grant","Alpha","AS200"],["Avery","Doyle","Bravo","AS100"],
].map(([firstName,lastName,flight,asYear])=>({
  personId:"demo-"+lastName,firstName,lastName,flight,flightId:"demo-"+flight,asYear,
}));
const evaluator="Sam Sample";
const lab={
  eventId:"demo-llab",label:"Air Operations Center",week:22,startAt:"2027-02-16T13:00:00Z",
  eventVersion:1,version:1,canSubmit:true,codes:["3.1","3.5","4.4"],
  myGroup:{label:"Falcon",cadets:people.slice(0,4).map(p=>p.personId)},
};
const evaluatorBoard={people,me:"demo-evaluator",writable:true,scan:false,archive:false,demo:true};
const roles=["Evaluator","Cadet","Flight Commander","OGV records"];
const find=id=>people.find(p=>p.personId===id);
const name=p=>p.firstName+" "+p.lastName;

// The preview and its pre-read rows come from the same examples. The normal
// name matcher, sheet editor, photo viewer and review dialog handle the rest.
function sample() {
  const rows=[
    {name:"Brooks, Quinn",flight:"Alpha",objectives:["3.1"],comment:"Clear briefing. Confirm each team’s task before starting."},
    {name:"Chen, Logan",flight:"Bravo",objectives:["3.5"],comment:"You brought both teams into the discussion."},
  ];
  const canvas=document.createElement("canvas");
  canvas.width=1280;canvas.height=850;
  const c=canvas.getContext("2d");
  c.fillStyle="#fff";c.fillRect(0,0,canvas.width,canvas.height);
  c.fillStyle="#0c2340";c.font="bold 36px system-ui";
  c.fillText(labLabel(lab),48,74);
  c.font="26px system-ui";
  c.fillText(lab.myGroup.label+"     Evaluator: "+evaluator,48,124);
  lab.codes.forEach((code,i)=>c.fillText("TO "+byCode(code),48,190+i*38));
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
  return {preview:canvas.toDataURL(),rows};
}

function practiceSession() {
  let draft=null;
  const storage={
    async write(value) {draft=value;},
    async check() {},
  };
  return {sample,async openDraft(){return {...draft,storage};},clear(){draft=null;}};
}

export default function FeedbackDemo({Records,exit}) {
  const [demo,setDemo]=useState(practiceSession);
  const [role,setRole]=useState("Evaluator");
  const [person,setPerson]=useState(people[0]);
  const [entries,setEntries]=useState([]);
  const [message,setMessage]=useState("");
  function reset() {
    setDemo(practiceSession());
    setRole("Evaluator");setEntries([]);setPerson(people[0]);setMessage("");
  }
  function recipient(row) {
    const p=find(row.personId);
    if (!p || (row.fromGroup && !lab.myGroup.cadets.includes(row.personId))) throw Error("Select a demo cadet.");
    return {...row,recipient:p.lastName+", "+p.firstName};
  }
  async function save(body) {
    if (body.kind==="publish") {
      const {rows}=reviewedRows(body,{opportunities:Object.fromEntries(lab.codes.map(code=>[code,true]))});
      const published=rows.map(row=>({...recipient(row),entryId:crypto.randomUUID(),version:1,evaluator,
        label:lab.label,week:lab.week,startAt:lab.startAt,eventId:lab.eventId}));
      setEntries([...published,...entries]);
      demo.clear();
      setPerson(find(rows[0].personId));setRole("Cadet");
      setMessage("Published "+commentCount(rows.length)+" in demo.");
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
    throw Error("Unavailable in demo.");
  }
  const board={people,entries,me:person.personId,demo:true,writable:true,
    flight:{id:person.flightId,label:person.flight}};
  const mode=role==="Cadet" ? "Received" : role==="Flight Commander" ? "My Flight" : role;
  return <section className="feedback fb-demo" aria-label="Feedback demo">
    <header className="fb-demo-bar">
      <strong><CirclePlay size={19}/>Demo</strong><span>Only visible to you</span>
      <button onClick={reset} aria-label="Reset demo" title="Reset demo"><RotateCcw size={16}/>Reset</button>
      <button onClick={exit}><X size={17}/>Exit demo</button>
    </header>
    <nav className="fb-demo-roles" aria-label="Demo role">
      {roles.map(r=><button key={r} aria-pressed={r===role} onClick={()=>{setRole(r);setMessage("");}}>{r}</button>)}
    </nav>
    {message && <p className="fb-success" role="status">{message}</p>}
    {role==="Cadet" && <div className="fb-demo-person">
      <Select label="Cadet" value={person.personId} onChange={id=>setPerson(find(id))}
        options={people.map(p=>({value:p.personId,label:name(p)+" ("+p.flight+" Flight)"}))}/>
    </div>}
    {role==="Flight Commander" && <div className="fb-demo-person">
      <Select label="Flight" value={person.flight} onChange={flight=>setPerson(people.find(p=>p.flight===flight))}
        options={[...new Set(people.map(p=>p.flight))]}/>
    </div>}
    {role==="Evaluator"
      ? <FeedbackSubmission demo={demo} board={evaluatorBoard} labs={[lab]} saved={new Map()} remember={()=>{}} save={save}/>
      : <Records key={role+person.flightId} board={board} mode={mode} save={save}/>}
  </section>;
}
