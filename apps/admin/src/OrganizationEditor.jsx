import React, {useLayoutEffect,useMemo,useRef,useState} from "react";
import {Check,Download,FileUp,List,Network,Pencil,Plus,Trash2,Undo2} from "lucide-react";
import {api,name} from "./api";
import {downloadJson} from "./download-json";
import {cellStyle,yearColors} from "./roster-colors";
import {Drawer,Field,SearchBox} from "./components";
import {prepareJobImport} from "./organization-import.mjs";
import {buildWingOrganization,wingJobs,normalizePositionTitle as titleKey} from "./wing-organization";
import "./organization-editor.css";

const newId=()=>"job:"+crypto.randomUUID();
const deputy=id=>id.endsWith(":deputy");
const assigned=job=>job.people.map(name).join(", ") || "Vacant";
const same=(a,b)=>a?.title===b?.title && a?.parentId===b?.parentId && a?.code===b?.code;

function organization(roster,positions) {
  const {root,appointments,records}=buildWingOrganization(roster,positions);
  const renamed=new Map([...roster.flights,...roster.squadrons]
    .filter(item=>item.displayLabel && item.displayLabel!==item.label)
    .map(item=>[item.flightId || item.squadronId,item]));
  const jobs=wingJobs(root).filter(job=>job.editable).map(job=>{
    const office=renamed.get(job.id.replace(/:deputy$/,""));
    const display=office ? office.displayLabel+job.title.slice(office.label.length) : job.title;
    return {...job,display};
  });
  return {root,jobs,appointments,records,roster,byId:new Map(jobs.map(job=>[job.id,job]))};
}

function matches(job,query) {
  const text=[job.officeTitle,job.display,...job.aliases,job.code,...job.people.map(name)].join(" ").toLowerCase();
  return query.trim().toLowerCase().split(/\s+/).every(word=>text.includes(word));
}

function ParentField({model,id,value,onChange,caption="Reports to"}) {
  const [open,setOpen]=useState(false);
  const [search,setSearch]=useState("");
  // Jobs are in tree order, so each parent precedes its reports.
  const blocked=new Set(id ? [id] : []);
  const options=model.jobs.filter(job=>{
    if (blocked.has(job.parentId)) blocked.add(job.id);
    return !blocked.has(job.id) && !deputy(job.id) && matches(job,search);
  });
  const parent=model.byId.get(value);
  return <>
    <div className="wing-supervisor"><div><small>{caption}</small><strong>{parent?.display || "Choose a position"}</strong></div>
      <button type="button" aria-label="Change reporting position" onClick={()=>{setSearch("");setOpen(true);}}>Change</button>
    </div>
    {open && <Drawer modal title={caption} onClose={()=>setOpen(false)}>
      <div className="wing-panel wing-parents">
        <SearchBox type="search" placeholder="Find a reporting position" value={search} onChange={setSearch}/>
        <div className="wing-choices">
          {options.map(job=><button type="button" key={job.id} aria-pressed={job.id===value}
            onClick={()=>{onChange(job.id);setOpen(false);}}>
            <span>{job.display}{job.code && <small>{job.code}</small>}</span>
            {job.id===value && <Check size={18} aria-hidden="true"/>}
          </button>)}
          {!options.length && <p role="status">No matching positions</p>}
        </div>
      </div>
    </Drawer>}
  </>;
}

const occupants=job=>job?.people.map(p=>p.personId || p.contactId).sort().join("|");
const sameJob=(a,b)=>same(a,b) && occupants(a)===occupants(b);

function CadetPicker({model,id,selected,pick,close}) {
  const [search,setSearch]=useState("");
  const {flights,squadrons}=model.roster;
  const office=id.replace(/:deputy$/,"");
  const home=flights.find(f=>f.flightId===office);
  const squadron=squadrons.find(s=>s.squadronId===office);
  const options=[...model.records.values()].flatMap(p=>{
    if(!p.personId || selected.includes(p.personId)) return [];
    const flight=flights.find(f=>f.flightId===p.flightId);
    if(home && home!==flight || squadron && squadron.squadronId!==flight?.squadronId) return [];
    const label=flight ? (flight.displayLabel || flight.label)+" Flight" : "Unassigned";
    const text=[name(p),p.role,p.asYear,label].join(" ").toLowerCase();
    return search.toLowerCase().trim().split(/[\s,]+/).every(w=>text.includes(w)) ? [{p,label}] : [];
  }).sort((a,b)=>a.p.lastName.localeCompare(b.p.lastName,undefined,{numeric:true}) || a.p.firstName.localeCompare(b.p.firstName));
  return <Drawer modal title="Choose a cadet" onClose={close}>
    <div className="wing-panel wing-parents">
      <SearchBox type="search" value={search} onChange={setSearch} placeholder="Search by name, AS year or Flight"/>
      <div className="wing-choices">
        {options.map(({p,label})=><button type="button" key={p.personId} aria-label={"Choose "+name(p)} onClick={()=>pick(p.personId)}>
          <span><strong>{p.lastName},</strong> {p.firstName}<small>{label}</small>{p.role && <small>{p.role}</small>}</span>
          <span className="profile-tag" style={cellStyle(yearColors(p.asYear))}>{p.asYear}</span>
        </button>)}
        {!options.length && <p role="status">No matching cadets</p>}
      </div>
    </div>
  </Drawer>;
}

function PositionForm({model,positions,selection,apply,close,add}) {
  const {id,parentId}=selection;
  const job=model.byId.get(id);
  const custom=id.startsWith("job:");
  const initial=positions.find(p=>p.id===id) || {id,title:"",code:job?.code || "",parentId:parentId || ""};
  const [row,setRow]=useState(initial);
  const [error,setError]=useState("");
  const holders=job?.people.filter(p=>p.personId).map(p=>p.personId) || [];
  const [selected,setSelected]=useState(holders), [picking,setPicking]=useState(null);
  const canAssign=!["detachment","cadre-operations"].includes(id) && !job?.people.some(p=>!p.personId);
  const assignmentChanged=holders.length!==selected.length || holders.some(key=>!selected.includes(key));
  const metadataChanged=!same(initial,{...row,code:row.code.trim(),title:row.title.trim()});
  const changed=metadataChanged || assignmentChanged;
  const reports=model.jobs.some(item=>item.parentId===id);
  const losesMatch=job?.people.length>0 && custom && titleKey(row.title)!==titleKey(job.title);
  function update(patch) {
    setRow({...row,...patch});
    setError("");
  }
  function submit(event) {
    event.preventDefault();
    const next={...row,title:row.title.trim(),code:row.code.trim()};
    if (custom && (!titleKey(next.title) || next.title.includes(";"))) {
      setError("Enter a duty title without semicolons.");
      return;
    }
    const exists=positions.some(p=>p.id===id);
    const nextPositions=!metadataChanged ? positions : exists ? positions.map(p=>p.id===id ? next : p) : [...positions,next];
    const people=model.roster.people.map(person=>{
      const was=holders.includes(person.personId), now=selected.includes(person.personId);
      if(!assignmentChanged || (was===now && !(was && losesMatch))) return person;
      const parts=model.appointments.get(person.personId) || [];
      const other=parts.filter(part=>part.slot!==job?.people).map(part=>part.title);
      if(now) other.push(custom ? next.title : job.title);
      return {...person,role:other.join("; ")};
    });
    if(people.some(p=>p.role?.length>240)) return setError("Combined duty titles must fit within 240 characters.");
    apply(nextPositions,setError,false,people);
  }
  return <Drawer modal title={job ? "Edit position" : "Add position"} onClose={close}>
    <form className="wing-panel" onSubmit={submit}>
      {custom ? <Field label="Duty title" required maxLength={120} value={row.title}
        onChange={e=>update({title:e.target.value})}/> : <h3>{job.display}{job.title!==job.display && <small>{job.title}</small>}</h3>}
      {canAssign ? <div className="wing-people">
        <small>Assigned to</small>
        {selected.map((key,i)=><div className="wing-holder" key={key}>
          <strong>{name(model.records.get(key))}</strong>
          <button type="button" onClick={()=>setPicking(i)}>Replace</button>
          <button type="button" className="wing-remove" aria-label={"Remove "+name(model.records.get(key))}
            onClick={()=>setSelected(selected.filter(k=>k!==key))}><Trash2 size={16}/></button>
        </div>)}
        <button className="wing-add" type="button" onClick={()=>setPicking(selected.length)}>
          <Plus size={16}/>{selected.length ? "Add another cadet" : "Assign cadet"}
        </button>
      </div> : <div className="wing-people"><small>Contact</small>{assigned(job)}</div>}
      {picking!==null && <CadetPicker {...{model,id,selected}} close={()=>setPicking(null)}
        pick={key=>{const next=[...selected];next[picking]=key;setSelected(next);setPicking(null);}}/>}
      {losesMatch && !assignmentChanged && <p className="wing-warning">This title no longer matches the current assignment. Directory roles will stay the same.</p>}
      <Field label="Office symbol" maxLength={64} value={row.code} onChange={e=>update({code:e.target.value})}/>
      {custom ? <ParentField model={model} id={id} value={row.parentId} onChange={parentId=>update({parentId})}/> :
        job.parentId && <div><small>Reports to</small>{model.byId.get(job.parentId)?.display}</div>}
      {job && !deputy(id) && <div className="wing-related">
        <button type="button" disabled={changed} onClick={()=>add(id)}><Plus size={16}/>Add direct report</button>
        {custom && !reports && <button type="button" className="wing-remove" disabled={changed}
          onClick={()=>apply(positions.filter(p=>p.id!==id),setError)}><Trash2 size={16}/>Remove position</button>}
      </div>}
      {custom && reports && <small>Move direct reports before removing this position.</small>}
      {error && <div className="error" role="alert">{error}</div>}
      <footer>
        <button type="button" onClick={close}>Cancel</button>
        <button className="primary" disabled={!changed}>{job ? "Apply changes" : "Add position"}</button>
      </footer>
    </form>
  </Drawer>;
}

function ImportForm({model,positions,apply,close}) {
  const [parentId,setParentId]=useState("wing"), [error,setError]=useState("");
  const [file,setFile]=useState(null), [reading,setReading]=useState(false);
  async function submit(event) {
    event.preventDefault();
    setReading(true);
    try {
      if (!file || !/\.(csv|tsv)$/i.test(file.name) || file.size>128*1024)
        throw Error("Choose a CSV or TSV file under 128 KB.");
      const result=prepareJobImport(await file.text(),/\.tsv$/i.test(file.name),model.jobs,positions,parentId,newId);
      apply(result.positions,setError,true);
    } catch(e) {
      setError(e.message.startsWith("CSV_") ? "The file contains an invalid quoted cell." : e.message);
    } finally {
      setReading(false);
    }
  }
  return <Drawer modal title="Import positions" onClose={()=>{if(!reading) close();}}>
    <form className="wing-panel" onSubmit={submit}>
      <Field label="CSV or TSV file" type="file" accept=".csv,.tsv" required disabled={reading}
        onChange={e=>{setFile(e.target.files?.[0]);setError("");}}/>
      <a href="data:text/csv;charset=utf-8,Position%2COffice%20symbol%2CReports%20to%0D%0A" download="wing-positions.csv">
        <Download size={16}/>Download template</a>
      <ParentField caption="Default reporting position" model={model} value={parentId} onChange={setParentId}/>
      {error && <div className="error" role="alert">{error}</div>}
      <footer>
        <button type="button" disabled={reading} onClick={close}>Cancel</button>
        <button className="primary" disabled={!file || reading}>{reading ? "Reading…" : "Preview import"}</button>
      </footer>
    </form>
  </Drawer>;
}

function Changes({before,after,changed,close,assignments,saving,save,error,command}) {
  return <Drawer modal title="Organization changes" onClose={()=>{if(!saving)close();}}>
    <div className="wing-panel">
      {[...changed].map(id=>{
        const old=before.byId.get(id), next=after.byId.get(id);
        const parent=(org,job)=>org.byId.get(job?.parentId)?.display;
        return <div key={id} className="wing-diff">
          <small>{!old ? "Added" : !next ? "Removed" : "Updated"}</small>
          <strong>{old && next && old.title!==next.title && <del>{old.title}</del>}{(next || old).display}</strong>
          {old?.code!==next?.code && <div>Office symbol {old?.code && <del>{old.code}</del>}{next?.code || "None"}</div>}
          {old?.parentId!==next?.parentId && next && <div>Reports to {old && <del>{parent(before,old)}</del>}{parent(after,next)}</div>}
          {!assignments.length && old?.people.length>0 && (!next || assigned(old)!==assigned(next)) &&
            <p className="wing-warning">{assigned(old)} will no longer appear in this position. Directory roles will stay the same.</p>}
          {next?.people.length>0 && (!old || assigned(old)!==assigned(next)) && <div>Assigned to {assigned(next)}</div>}
        </div>;
      })}
      {assignments.length>0 && <h3>Directory changes</h3>}
      {assignments.map(({personId,role})=><div key={personId} className="wing-diff">
        <strong>{name(after.records.get(personId))}</strong>
        <div><del>{before.records.get(personId).role || "No duty title"}</del></div>
        <div>{role || "No duty title"}</div>
      </div>)}
      {error && <div className="error" role="alert">{error}</div>}
      {command && <div className="wing-warning">Access changes need Google verification by a permission manager.
        <button onClick={()=>downloadJson("wing-assignments.json",command)}><Download size={16}/>Download reviewed command</button>
      </div>}
      <footer><button disabled={saving} onClick={close}>Back to editor</button>
        {assignments.length>0 && <button className="primary" disabled={saving} onClick={save}>
          {saving ? "Saving…" : command ? "Check status" : "Save assignments"}</button>}
      </footer>
    </div>
  </Drawer>;
}

export default function OrganizationEditor({roster:liveRoster,settings:liveSettings,initialView,Chart,onClose,onSave}) {
  const [roster]=useState(liveRoster), [settings]=useState(liveSettings);
  const [command,setCommand]=useState(null);
  const [history,setHistory]=useState([]);
  const [view,setView]=useState(initialView), [search,setSearch]=useState("");
  const [panel,setPanel]=useState(null);
  const [error,setError]=useState(""), [saving,setSaving]=useState(false);
  const request=useRef(null), previewRef=useRef(null), reveal=useRef(null);
  const {positions,people}=history.at(-1) ?? {positions:settings.positions,people:roster.people};
  const assignments=people.flatMap((p,i)=>p.role===roster.people[i].role ? [] : [{personId:p.personId,version:p.version,role:p.role}]);
  useLayoutEffect(()=>{
    if (!reveal.current) return;
    const card=Array.from(previewRef.current.querySelectorAll("[data-position]")).find(el=>el.dataset.position===reveal.current);
    card?.scrollIntoView({block:"nearest"});
    card?.focus({preventScroll:true});
    reveal.current=null;
  },[positions,people]);
  const original=useMemo(()=>organization(roster,settings.positions),[roster,settings.positions]);
  const model=useMemo(()=>positions===settings.positions && people===roster.people ? original : organization({...roster,people},positions),
    [roster,positions,people,settings.positions,original]);
  const changed=new Set([...original.byId.keys(),...model.byId.keys()].filter(id=>!sameJob(original.byId.get(id),model.byId.get(id))));
  const vacant=model.jobs.filter(job=>!job.people.length);
  const mode=search.trim() && view==="chart" ? "jobs" : view;
  const results=(mode==="vacant" ? vacant : model.jobs).filter(job=>matches(job,search));
  const close=()=>{setPanel(null);setCommand(null);setError("");};
  const add=parentId=>setPanel({id:newId(),parentId});
  const edit=id=>setPanel({id});
  function apply(next,fail,imported=false,nextPeople=people) {
    if (next.length>160 || new TextEncoder().encode(JSON.stringify(next)).length>44000) {
      fail("The organization is too large. Reduce the number or length of positions.");
      return;
    }
    const aliases=new Set(model.jobs.filter(job=>!job.id.startsWith("job:")).flatMap(job=>[job.display,...job.aliases].map(titleKey)));
    const titles=new Set();
    for (const p of next.filter(p=>p.id.startsWith("job:"))) {
      const key=titleKey(p.title);
      if (titles.has(key) || (aliases.has(key) && titleKey(model.byId.get(p.id)?.title)!==key)) {
        fail("That duty title is already in use. Choose a distinct title.");
        return;
      }
      titles.add(key);
    }
    const preview=organization({...roster,people:nextPeople},next);
    if (preview.jobs.length===model.jobs.length && preview.jobs.every(job=>sameJob(job,model.byId.get(job.id)))) {
      fail("No changes to preview.");
      return;
    }
    setHistory([...history,{positions:next,people:nextPeople}]);
    setError("");
    const current=preview.byId.get(panel.id);
    const removedAssigned=original.byId.get(panel.id)?.people.length && !current;
    setPanel(imported || removedAssigned ? "review" : null);
    if (!imported && current) {
      if (view==="vacant" && current.people.length) setView("jobs");
      if (!matches(current,search)) setSearch("");
      reveal.current=panel.id;
    }
  }
  async function save() {
    const serial=JSON.stringify([positions,assignments]);
    if (request.current?.serial!==serial) request.current={serial,id:crypto.randomUUID()};
    setSaving(true);
    setError("");
    try {
      const result=await api("/wing-organization",{positions,termId:settings.termId,
        expectedVersion:settings.version,requestId:request.current.id,
        ...(assignments.length ? {assignments,versions:roster.people.map(p=>[p.personId,p.version])} : {})});
      if(result.providerReview) setCommand(result.providerReview);
      else onSave(result,assignments.length>0);
    } catch(e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }
  function renderPosition(id,node) {
    const job=model.byId.get(id);
    if (!job) return null;
    return <button className={"wing-office "+(deputy(id) ? "command-deputy" : "command-primary")}
      data-position={job.id} aria-label={"Edit "+job.display} data-changed={changed.has(id)} onClick={()=>edit(id)}>
      <Pencil size={13} aria-hidden="true"/>
      {job.code && <small className="office-symbol">{job.code}</small>}
      <strong>{node.title || "Deputy"}</strong>
      <span className={job.people.length ? "wing-assigned" : "office-unassigned"}>{assigned(job)}</span>
    </button>;
  }
  function exit() {
    if (saving) return;
    if (changed.size) setPanel("discard");
    else onClose();
  }
  return <Drawer modal title="Edit Wing organization" onClose={exit}>
    <fieldset className="wing-workspace" disabled={saving}>
      <div className="wing-tools">
        <div className="wing-views">
          <button aria-pressed={mode==="chart"} onClick={()=>{setView("chart");setSearch("");}}><Network size={16}/>Chart</button>
          <button aria-pressed={mode==="jobs"} onClick={()=>setView("jobs")}><List size={17}/>Positions <span>{model.jobs.length}</span></button>
          <button aria-pressed={mode==="vacant"} onClick={()=>setView("vacant")}>Vacant <span>{vacant.length}</span></button>
        </div>
        <SearchBox type="search" placeholder="Search positions" value={search} onChange={setSearch}/>
        <button aria-label="Import positions" title="Import positions" onClick={()=>setPanel("import")}><FileUp size={18}/><span>Import</span></button>
        <button className="primary" aria-label="Add position" title="Add position" onClick={()=>add("wing")}><Plus size={18}/><span>Add position</span></button>
      </div>
      <div className="wing-organization wing-preview" key={mode} ref={previewRef}>
        {mode==="chart" ? <Chart root={model.root} renderPosition={renderPosition}/> :
          <div className="wing-rows">
            <div className="wing-row wing-head"><span>Position</span><span>Assigned to</span><span>Reports to</span></div>
            {results.map(job=><button className="wing-row" key={job.id} data-position={job.id} aria-label={"Edit "+job.display}
              data-changed={changed.has(job.id)} onClick={()=>edit(job.id)}>
              <span><strong>{job.display}</strong>{job.code && <small className="office-symbol">{job.code}</small>}</span>
              <span className={job.people.length ? "" : "wing-vacant"}>{assigned(job)}</span>
              <span>{job.parentId && <><small>Reports to </small>{model.byId.get(job.parentId)?.display}</>}</span>
              <Pencil size={15} aria-hidden="true"/>
            </button>)}
            {!results.length && <p role="status">{search ? "No matching positions" : "No vacant positions"}</p>}
          </div>}
      </div>
      {error && panel!=="review" && <div className="error" role="alert">{error}</div>}
      <footer>
        <button disabled={!history.length} onClick={()=>{setHistory(history.slice(0,-1));setError("");}}><Undo2 size={17}/>Undo</button>
        {!!changed.size && <button className="wing-review" onClick={()=>setPanel("review")}>{changed.size} {changed.size===1 ? "change" : "changes"}</button>}
        <button className="primary" disabled={!changed.size} onClick={assignments.length ? ()=>setPanel("review") : save}>
          {saving ? "Saving…" : assignments.length ? "Review assignments" : "Save organization"}</button>
      </footer>
    </fieldset>
    {panel?.id && <PositionForm key={panel.id} {...{model,positions,apply,close,add}} selection={panel}/>}
    {panel==="import" && <ImportForm {...{model,positions,apply,close}}/>}
    {panel==="review" && <Changes before={original} after={model} {...{changed,close,assignments,save,saving,error,command}}/>}
    {panel==="discard" && <Drawer modal title="Discard changes?" onClose={close}>
      <div className="wing-panel"><footer>
        <button onClick={close}>Keep editing</button><button className="wing-remove" onClick={onClose}>Discard changes</button>
      </footer></div>
    </Drawer>}
  </Drawer>;
}
