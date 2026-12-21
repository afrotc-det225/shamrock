import React,{useEffect,useRef,useState} from "react";
import {ArrowRightLeft,Check,GripVertical,LockKeyhole,Plus,RotateCcw,Scale,Undo2,UserMinus,X} from "lucide-react";
import {name} from "./api";
import {Drawer,Field,SearchBox} from "./components";
import {alphabetic,compareFlightLabels,textOrder} from "./RosterViews";
import {cellStyle,flightColors,yearColors} from "./roster-colors";
import {compareCadetsForDisplay,compareAsYearsForDisplay} from "../../../packages/domain/src/cadet-display-order";
import {balanceFlights,commandLabels,isAbroad,updatePlan} from "./flight-plan.mjs";

const dragType="application/x-shamrock-cadet";
const flightOrder=(a,b)=>compareFlightLabels(a.label,b.label);
const squadOrder=(a,b)=>textOrder(a.label,b.label);
const flightName=f=>f.displayLabel+" Flight";
const normalize=s=>s.normalize("NFKD").replace(/[\p{Mark}’'.,-]/gu,"").toLowerCase();
function matches(p,query) {
  const text=normalize(name(p)+" "+p.asYear);
  return normalize(query.trim()).split(/\s+/).every(term=>text.includes(term));
}
function Year({year}) {
  return <span className="plan-year" style={cellStyle(yearColors(year))}>{year}</span>;
}
function Identity({person:p}) {
  return <><span className="plan-name"><b>{p.lastName}</b>, {p.firstName}</span><Year year={p.asYear}/></>;
}
function composition(people) {
  const counts=new Map();
  for(const p of people)counts.set(p.asYear,(counts.get(p.asYear)||0)+1);
  return [...counts].sort(([a],[b])=>compareAsYearsForDisplay(a,b));
}

// Track the whole dialog during a cadet drag, including the fixed header and
// footer. Dragover events can be infrequent while the pointer stays still.
function useDragScroll(dragging) {
  const planner=useRef(null);
  useEffect(()=>{
    if(!dragging)return;
    const scroller=planner.current.closest(".semester-import");
    const dialog=scroller.closest("dialog");
    const bar=scroller.querySelector(".review-bar");
    const jumps=planner.current.querySelector(".flight-jumps");
    let frame=0,last=0,speed=0;
    function stop() {
      cancelAnimationFrame(frame);
      frame=0;
    }
    function scroll(now) {
      frame=0;
      const limit=scroller.scrollHeight-scroller.clientHeight;
      if(speed<0 ? scroller.scrollTop<1 : scroller.scrollTop>limit-1)return;
      scroller.scrollTop+=speed*Math.max(0,Math.min(now-last,32));
      last=now;
      frame=requestAnimationFrame(scroll);
    }
    function track({clientY}) {
      const bounds=scroller.getBoundingClientRect();
      const shortcuts=jumps?.getBoundingClientRect();
      const top=Math.max(bounds.top,bar.getBoundingClientRect().bottom,
        shortcuts && shortcuts.top<=bounds.top+1 ? shortcuts.bottom : 0);
      const edge=Math.min(96,(bounds.bottom-top)/5);
      const distance=Math.min(clientY-top,bounds.bottom-clientY);
      if(edge<=0 || distance>=edge)return stop();
      const depth=1-Math.max(0,distance)/edge;
      speed=(clientY<top+edge?-1:1)*(.12+.88*depth*depth);
      if(!frame) {
        last=performance.now();
        frame=requestAnimationFrame(scroll);
      }
    }
    function leave(e) {
      if(!dialog.contains(e.relatedTarget))stop();
    }
    // Capture before individual Flight and command seat drop handlers.
    dialog.addEventListener("dragenter",track,true);
    dialog.addEventListener("dragover",track,true);
    dialog.addEventListener("dragleave",leave,true);
    window.addEventListener("blur",stop);
    return ()=>{
      stop();
      dialog.removeEventListener("dragenter",track,true);
      dialog.removeEventListener("dragover",track,true);
      dialog.removeEventListener("dragleave",leave,true);
      window.removeEventListener("blur",stop);
    };
  },[dragging]);
  return planner;
}

export default function FlightPlanner({snapshot,projection,board,locked,commit,undo,canUndo,jobs,edit,overrides}) {
  const {roster,seats,leaders,blocked}=projection;
  const {plan,moves,commands={},exclusions={}}=board;
  const [query,setQuery]=useState(""),[year,setYear]=useState(""),[byName,setByName]=useState(false);
  const [settings,setSettings]=useState(false),[outside,setOutside]=useState(false);
  const [picker,setPicker]=useState(null),[dragging,setDragging]=useState(""),[over,setOver]=useState("");
  const planner=useDragScroll(dragging);
  const all=[...roster.people].sort(byName?alphabetic:compareCadetsForDisplay);
  const active=all.filter(p=>!blocked.has(p.personId));
  const excluded=all.filter(p=>blocked.has(p.personId));
  const available=p=>!locked.has(p.personId) && !leaders.has(p.personId);
  const remaining=active.filter(p=>!p.flightId && available(p));
  const flights=roster.flights.filter(f=>!isAbroad(f)).sort(flightOrder);
  const squadrons=roster.squadrons.filter(s=>flights.some(f=>f.squadronId===s.squadronId)).sort(squadOrder);
  const styles=f=>cellStyle(flightColors(f.label,squadrons.find(s=>s.squadronId===f.squadronId)?.label));
  const inFlight=id=>active.filter(p=>(p.flightId||null)===id);
  const visible=p=>(!year || p.asYear===year) && matches(p,query);
  const open=options=>setPicker({search:"",...options});
  const close=()=>setPicker(null);
  const change=(patch,nextJobs)=>{commit(patch,nextJobs);close();};
  const move=edits=>{
    const next={...commands};
    // A commander returned to the pool by an omitted Flight is a regular
    // member when reassigned, even if that Flight is later included again.
    for(const id of Object.keys(edits)) if(next[id]) next[id]=null;
    change({moves:{...moves,...edits},commands:next});
  };
  function exclude(personId,reason) {
    change({moves:{...moves,[personId]:null},exclusions:{...exclusions,[personId]:reason}});
    if(!reason)setOutside(false);
  }
  const jobFor=key=>jobs.find(j=>!j.skip && j.id===key);
  const eligible=(p,id,slot)=>available(p) && (slot ? !Object.hasOwn(overrides[p.personId]||{},"role") : (p.flightId||null)!==id);
  function assign(p,id,slot,job) {
    if(!eligible(p,id,slot))return;
    const patch={moves:{...moves,[p.personId]:id}};
    if(!slot) return move({[p.personId]:id});
    // A vacant OPLAN seat is edited at its source so the chart, board and
    // reopened draft agree. Other appointments use the catalog role title.
    if(job) return change(patch,jobs.map(j=>j===job?{...j,reviewed:true,
      seats:[{name:"",rank:"",...j.seats[0],personId:p.personId}]}:j));
    change({...patch,commands:{...commands,[p.personId]:{flightId:id,slot}}});
  }
  const dragged=active.find(p=>p.personId===dragging);
  function drop(id,slot,job) {
    const key=(id||"unassigned")+(slot||"");
    const allowed=dragged && eligible(dragged,id,slot);
    // A scrolling row can enter under a stationary pointer just as the
    // mouse is released, with no intervening dragover before the drop.
    const hover=e=>{
      e.stopPropagation();
      if(allowed){e.preventDefault();e.dataTransfer.dropEffect="move";setOver(key);}
      else setOver("");
    };
    return {
      "data-target":allowed && over===key || undefined,
      onDragEnter:hover,onDragOver:hover,
      onDragLeave:e=>{if(!e.currentTarget.contains(e.relatedTarget))setOver(t=>t===key?"":t);},
      onDrop:e=>{
        e.preventDefault();e.stopPropagation();setDragging("");setOver("");
        if(allowed && e.dataTransfer.getData(dragType)===dragging)assign(dragged,id,slot,job);
      },
    };
  }
  function member(p) {
    const fixed=!available(p);
    const duty=jobs.find(j=>j.flightId && !j.skip && j.seats.some(s=>s.personId===p.personId));
    return <button type="button" key={p.personId} className="plan-member" disabled={fixed && !duty}
      aria-label={name(p)+", "+p.asYear} title={fixed?(duty?.title||"Individual exception"):name(p)}
      draggable={!fixed} onDragStart={e=>{
        e.dataTransfer.setData(dragType,p.personId);e.dataTransfer.effectAllowed="move";setDragging(p.personId);
      }} onDragEnd={()=>{setDragging("");setOver("");}}
      onClick={()=>duty?edit(duty):open({person:p})}>
      {fixed?<LockKeyhole size={14}/>:<GripVertical size={15}/>}<Identity person={p}/>
    </button>;
  }
  const blockSeat=e=>{e.stopPropagation();setOver("");};
  const unavailableSeat={
    onDragEnter:blockSeat,onDragOver:blockSeat,
    onDrop:e=>{e.stopPropagation();e.preventDefault();},
  };
  function command(f,slot) {
    const key=f.flightId+(slot==="deputy"?":deputy":"");
    const occupants=seats.get(key),job=jobFor(key);
    const review=job?.seats.some(s=>s.personId!==":vacant");
    const label=commandLabels[slot],title=flightName(f)+" "+label;
    if(occupants) return occupants.map(person=>{
      const removable=!locked.has(person.personId) && !Object.hasOwn(overrides[person.personId]||{},"role");
      return <div className="command-seat" key={key+person.personId} data-muted={!visible(person)} data-conflict={occupants.length>1}
        {...unavailableSeat}>
        <button type="button" disabled={!job || removable} aria-label={title+", "+name(person)} onClick={()=>edit(job)}>
          <span className="plan-name"><small>{label}</small><b>{person.lastName}</b>, {person.firstName}</span>
          <Year year={person.asYear}/>{!removable && <LockKeyhole size={13}/>}
        </button>
        {removable && <button type="button" aria-label={"Remove "+title+(occupants.length>1?" from "+name(person):"")} title="Remove duty"
          onClick={()=>change({commands:{...commands,[person.personId]:null}})}><X size={15}/></button>}
      </div>;
    });
    return <button type="button" className="open-seat" key={slot} aria-label={(review?"Review ":"Assign ")+title}
      {...(review?unavailableSeat:drop(f.flightId,slot,job))} data-issue={!!review}
      onClick={()=>review?edit(job):open({flight:f,slot,job})}>
      {label}{review?<span>Review</span>:<Plus size={16}/>}
    </button>;
  }
  function group(f) {
    const id=f.flightId,label=flightName(f);
    const members=inFlight(id);
    const ordinary=members.filter(p=>!leaders.has(p.personId));
    const shown=ordinary.filter(visible);
    return <section key={id} id={"plan-"+id} tabIndex={-1} className="flight-pile" aria-label={label} {...drop(id)}>
      <header style={styles(f)}><h4>{label}</h4><b>{members.length}</b></header>
      <div className="flight-slots">{Object.keys(commandLabels).map(slot=>command(f,slot))}</div>
      <button type="button" className="member-add" aria-label={"Add cadet to "+label} onClick={()=>open({flight:f})}>
        {ordinary.length?"Members":"Add cadet"}<Plus size={16}/>
      </button>
      {!!members.length && <div className="flight-composition">{composition(members).map(([y,n])=>
        <span key={y} style={cellStyle(yearColors(y))}>{y} <b>{n}</b></span>)}</div>}
      <div className="flight-members-list">{shown.map(member)}
        {!!ordinary.length && !shown.length && <p>No matching members</p>}</div>
    </section>;
  }
  function rename(kind,row,id) {
    const edit=plan[kind].find(e=>e.id===id);
    const update=patch=>{commit({plan:updatePlan(plan,kind,id,patch)});};
    const members=active.filter(p=>p.flightId===id);
    const fixed=members.some(p=>overrides[p.personId]?.flightId===id);
    const count=jobs.filter(j=>!j.skip && (j.flightId===id || j.parentId===id)).length;
    return <div key={id} className="flight-rename">
      <Field label={row.label+(kind==="flights"?" Flight":" Squadron")} placeholder={row.label} maxLength={48}
        key={edit?.label || ""} defaultValue={edit?.label || ""}
        onBlur={e=>{const label=e.target.value.trim();if(label!==(edit?.label||""))update({label:label===row.label?"":label});}}
        onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur();}}/>
      {kind==="flights" && <label className="import-check"><input type="checkbox" checked={!edit?.omit} disabled={fixed}
        onChange={e=>update({omit:!e.target.checked})}/>{fixed?"Individual override":"Include this semester"}{count>0?" ("+count+" duties)":""}</label>}
    </div>;
  }
  function actions() {
    const {person,flight,slot,job,swap,search}=picker;
    const current=flight || flights.find(f=>f.flightId===person?.flightId);
    const title=person?name(person):flightName(flight)+(slot?" "+commandLabels[slot]:"");
    const choosing=flight || swap;
    const candidates=choosing ? active.filter(p=>matches(p,search) && (swap ?
      available(p) && p.flightId!==person.flightId : eligible(p,flight.flightId,slot))) : [];
    const priority=p=>p.flightId===flight?.flightId?0:!p.flightId?1:2;
    return <Drawer modal title={title} onClose={close}>
      <div className="fields flight-picker">
        {person && <div className="picker-current"><Year year={person.asYear}/>{current?flightName(current):"Unassigned"}</div>}
        {person && <div className="plan-options">
          <button type="button" aria-pressed={!swap} onClick={()=>open({person})}>Move</button>
          <button type="button" aria-pressed={!!swap} disabled={!active.some(p=>available(p) && p.flightId!==person.flightId)} onClick={()=>open({person,swap:true})}><ArrowRightLeft size={15}/>Swap</button>
        </div>}
        {choosing ? <>
          <SearchBox type="search" placeholder="Search cadets" value={search} onChange={search=>setPicker({...picker,search})}/>
          <div className="flight-choices">{candidates.sort((a,b)=>priority(a)-priority(b)).map(p=>{
            const assigned=flights.find(f=>f.flightId===p.flightId);
            return <button type="button" key={p.personId} aria-label={(swap?"Swap with ":"Assign ")+name(p)}
              onClick={()=>swap ? move({[p.personId]:person.flightId||null,[person.personId]:p.flightId||null}) : assign(p,flight.flightId,slot,job)}>
              <span className="plan-name"><b>{p.lastName}</b>, {p.firstName}<small>{assigned?flightName(assigned):"Unassigned"}</small></span>
              <Year year={p.asYear}/>
            </button>;
          })}{!candidates.length && <p>No available cadets</p>}</div>
        </> : <>
          <div className="flight-targets">
            {flights.filter(f=>f!==current).map(f=><button type="button" key={f.flightId} onClick={()=>move({[person.personId]:f.flightId})}>
              <i style={styles(f)}/>{flightName(f)}<b>{inFlight(f.flightId).length}</b>
            </button>)}
            {current && <button type="button" onClick={()=>move({[person.personId]:null})}><UserMinus size={15}/>Unassigned</button>}
          </div>
          <h3>Exclude this semester</h3>
          <div className="plan-reasons">{["Abroad","Inactive","Other"].map(reason=>
            <button type="button" key={reason} onClick={()=>exclude(person.personId,reason)}>{reason}</button>)}</div>
        </>}
      </div>
    </Drawer>;
  }
  const unassigned=inFlight(null);
  const pool=(outside?excluded:unassigned).filter(visible);
  function jump(id) {
    const el=document.getElementById("plan-"+id);
    el.focus({preventScroll:true});
    el.scrollIntoView({block:"start"});
  }
  const largest=Math.max(1,...flights.map(f=>inFlight(f.flightId).length));
  return <div ref={planner} className="flight-planner">
    <div className="planner-tools">
      <SearchBox type="search" placeholder="Find a cadet" value={query} onChange={setQuery}/>
      <div className="plan-options" role="group" aria-label="Sort cadets">
        <button type="button" aria-pressed={!byName} onClick={()=>setByName(false)}>AS year</button>
        <button type="button" aria-pressed={byName} onClick={()=>setByName(true)}>Last name</button>
      </div>
      <button type="button" aria-pressed={settings} onClick={()=>setSettings(!settings)}>
        {settings?<><Check size={16}/>Done editing</>:"Edit Flights and Squadrons"}</button>
      <button type="button" disabled={!canUndo} onClick={undo}><Undo2 size={16}/>Undo</button>
      <button className="primary" type="button" disabled={!remaining.length || !flights.length}
        onClick={()=>{move(balanceFlights({...roster,people:active,flights},locked));setQuery("");setYear("");}}>
        <Scale size={17}/>Balance unassigned ({remaining.length})</button>
    </div>
    {settings && <div className="flight-settings">
      <div className="squad-settings">{[...snapshot.squadrons].sort(squadOrder).map(s=><section key={s.squadronId}>
        {rename("squadrons",s,s.squadronId)}
        {snapshot.flights.filter(f=>f.squadronId===s.squadronId).sort(flightOrder).map(f=>rename("flights",f,f.flightId))}
      </section>)}</div>
    </div>}
    <div className="year-filter" role="group" aria-label="Filter by AS year">
      <button type="button" aria-pressed={!year} onClick={()=>setYear("")}>All years</button>
      {composition(outside ? excluded : active).map(([y,n])=>
        <button type="button" key={y} style={cellStyle(yearColors(y))} aria-pressed={year===y}
          onClick={()=>setYear(year===y?"":y)}>{y} <b>{n}</b></button>)}
      {(year || query) && <button type="button" onClick={()=>{setYear("");setQuery("");}}><X size={15}/>Clear</button>}
    </div>
    <div className="flight-board">
      {pool.length>8 && <nav className="flight-jumps" aria-label="Jump to roster">
        <button type="button" onClick={()=>jump("pool")}>{outside?"Excluded":"Unassigned"}</button>
        {squadrons.map(s=><button type="button" key={s.squadronId} onClick={()=>jump("sq-"+s.squadronId)}>{s.displayLabel}</button>)}
      </nav>}
      <section className="flight-pool" id="plan-pool" tabIndex={-1} aria-label={outside?"Excluded":"Unassigned"} {...(outside?{}:drop(null))}>
        <div className="pool-tabs">
          <button type="button" aria-pressed={!outside} onClick={()=>{setOutside(false);setYear("");}}>Unassigned <b>{unassigned.length}</b></button>
          <button type="button" aria-pressed={outside} onClick={()=>{setOutside(true);setYear("");}}>Excluded <b>{excluded.length}</b></button>
        </div>
        <div className="flight-members-list">{pool.map(p=>outside?
          <div className="excluded-cadet" key={p.personId}>
            <span className="plan-name"><b>{p.lastName}</b>, {p.firstName}<small>{blocked.get(p.personId)}</small></span>
            <Year year={p.asYear}/>
            {p.active && !locked.has(p.personId) ? <button type="button" aria-label={"Restore "+name(p)} title="Restore to Unassigned"
              onClick={()=>exclude(p.personId,null)}><RotateCcw size={16}/></button>:<LockKeyhole size={14}/>}
          </div>:member(p))}
          {!pool.length && (outside || unassigned.length>0) && <p>{year || query?"No matches":"No exclusions"}</p>}
          {!outside && !unassigned.length && <div className="flight-sizes">
            {flights.map(f=>{
              const members=inFlight(f.flightId).filter(visible);
              return <button type="button" key={f.flightId} aria-label={"Show "+flightName(f)+", "+members.length}
                onClick={()=>jump(f.flightId)}>
                <span>{f.displayLabel}</span>
                <span className="size-bars">{composition(members).map(([y,n])=>
                  <i key={y} title={y+", "+n} style={{width:n/largest*100+"%",...cellStyle(yearColors(y))}}/>)}</span>
                <b>{members.length}</b>
              </button>;
            })}
          </div>}
        </div>
      </section>
      <div className="squadron-list">{squadrons.map(s=>{
        const groupFlights=flights.filter(f=>f.squadronId===s.squadronId);
        const size=active.filter(p=>groupFlights.some(f=>f.flightId===p.flightId)).length;
        return <section key={s.squadronId} id={"plan-sq-"+s.squadronId} tabIndex={-1} className="plan-squadron" data-tone={s.label.toLowerCase()}>
          <h3>{s.displayLabel} Squadron <span>{size} {size===1?"cadet":"cadets"}</span></h3>
          <div>{groupFlights.map(group)}</div>
        </section>;
      })}</div>
    </div>
    {picker && actions()}
  </div>;
}
