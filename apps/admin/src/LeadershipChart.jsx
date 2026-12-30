import React, {createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState} from "react";
import {buildWingOrganization, chartOffices, filterWingOrganization, reportColumns, wingJobs} from "./wing-organization";
import {api, name} from "./api";
import {SearchBox, Table} from "./components";
import {ArrowLeft, Settings2} from "lucide-react";
import {semesterCatalog} from "./flight-plan.mjs";
import ContactCard from "./ContactCard";
import "./leadership-chart.css";
import OrganizationEditor from "./OrganizationEditor";

const SelectContact=createContext(null);
const ReviewPosition=createContext(null);

function Occupants({people,position}) {
  const select=useContext(SelectContact);
  if (!select) return people.map(p=><span className="command-occupant" key={p.personId || p.contactId}>{name(p)}</span>);
  return people.map(p=><button type="button" className="command-occupant" key={p.personId || p.contactId}
    onClick={()=>select(p.personId || p.contactId,position)} aria-label={"Contact details for "+name(p)}>
    {p.rank && <span>{p.rank} </span>}{name(p)}
  </button>);
}

function Office({node,onFocus,focused=false}) {
  const deputy=node.deputy, review=useContext(ReviewPosition);
  const showContacts=useContext(SelectContact);
  const primaryEdit=review?.(node.id,node);
  const deputyId=deputy?.id || node.id+":deputy";
  const deputyEdit=deputy && review?.(deputyId,deputy);
  return <div className="command-office" data-tone={node.tone} data-office={node.id}>
    {primaryEdit || <div className="command-primary">
      {node.code && <small className="office-symbol">{node.code}</small>}
      {onFocus ? <button className="office-focus" onClick={onFocus} aria-label={"Focus on "+node.title}>
        {node.title}
      </button> : <strong>{node.title}</strong>}
      <Occupants people={node.assigned} position={node.id}/>
      {!node.assigned.length && !node.contextOnly && <span className="office-unassigned">Vacant</span>}
    </div>}
    {deputyEdit || (deputy && (deputy.assigned.length>0 || ((deputy.id || deputy.code) && !node.filtered)) && <div className="command-deputy" title={deputy.title || deputy.roles[0]}>
      <b>Deputy</b>
      {deputy.code && deputy.code!==node.code && <small className="office-symbol">{deputy.code}</small>}
      <Occupants people={deputy.assigned} position={deputyId}/>
      {!deputy.assigned.length && <span className="office-unassigned">Vacant</span>}
    </div>)}
    {!showContacts || (focused && node.flight) ? null : node.flight && node.team.length>0 && !node.filtered && onFocus ?
      <button type="button" className="flight-members" aria-label={"View "+node.title+" roster"} onClick={onFocus}>
        Flight roster <span>{node.team.length}</span>
      </button> : node.team.length>0 && <div className="command-team"><Occupants people={node.team}/></div>}
  </div>;
}

// The heads occupy the first row. Below them, consecutive leaf tracks are
// free: give edge space to the nearest fork and split interior gaps halfway.
function reportBands(lanes, counts) {
  let cursor=0;
  const tracks=lanes.map(width=>{
    const start=cursor;
    cursor+=width;
    return {start,end:cursor};
  });
  const forks=tracks.map((_,i)=>i).filter(i=>counts[i]>0);
  const styles=[];
  forks.forEach((i,k)=>{
    const {start,end}=tracks[i];
    const left=k ? (tracks[forks[k-1]].end+start)/2 : 0;
    const right=k+1<forks.length ? (end+tracks[forks[k+1]].start)/2 : cursor;
    const percent=ratio=>ratio*100+"%";
    styles[i]={
      "--reports-start":percent((left-start)/(end-start)),
      "--reports-width":percent((right-left)/(end-start)),
      "--reports-parent":percent(((start+end)/2-left)/(right-left)),
    };
  });
  return styles;
}

// A fork can use one column per office while each label has room. Larger
// sibling sets share reporting rails, with the same order and parentage.
function OfficeFork({depth, counts, sizes, children}) {
  const ref=useRef(null);
  const [capacity,setCapacity]=useState(children.length);
  useLayoutEffect(()=>{
    const list=ref.current;
    const measure=()=>{
      const rem=parseFloat(getComputedStyle(document.documentElement).fontSize);
      // On phones CSS already draws a single vertical reporting rail.
      const stacked=getComputedStyle(list).display==="block";
      const laneWidth=parseFloat(getComputedStyle(list).getPropertyValue("--lane-rem"))*rem;
      const available=list.clientWidth/laneWidth;
      setCapacity(stacked ? Infinity : Math.max(1,depth===1 ? Math.round(available) : Math.floor(available+.15)));
    };
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(list);
    return ()=>observer.disconnect();
  },[depth]);
  const columns=Math.min(capacity,children.length);
  const grouped=columns<children.length;
  const ends=grouped ? reportColumns(sizes,columns) : [];
  // Spend additional lanes on the tallest remaining reporting branches.
  const weights=counts.map(count=>depth===1 ? Math.max(1,count) : 1);
  const lanes=weights.map(()=>1);
  let spare=capacity-columns;
  while(spare>0) {
    const candidates=lanes.map((_,i)=>i).filter(i=>lanes[i]<weights[i]);
    if(!candidates.length) break;
    candidates.sort((a,b)=>sizes[b]/lanes[b]-sizes[a]/lanes[a]);
    lanes[candidates[0]]++;
    spare--;
  }
  const tracks=grouped ? `repeat(${columns},minmax(0,1fr))` :
    lanes.map(lane=>`minmax(0,${lane}fr)`).join(" ");
  const bands=depth===1 && !grouped ? reportBands(lanes,counts) : [];
  // A grouped column connects at the left edge of its rail. Individual
  // offices connect at the center of their track, including unequal tracks.
  const totalLanes=lanes.reduce((sum,lane)=>sum+lane,0);
  const firstAnchor=grouped ? ".3rem" : (50*lanes[0]/totalLanes)+"%";
  const lastAnchor=grouped ? `calc(${100*(columns-1)/columns}% + .3rem)` : (100-50*lanes.at(-1)/totalLanes)+"%";
  return <ul ref={ref} className="org-fork" data-tier={depth} style={{"--branches":tracks,
    "--first-anchor":firstAnchor,"--last-anchor":lastAnchor,
    "--ideal-fork-width":weights.reduce((a,b)=>a+b,0)*19+"rem"}}>
    {grouped ? ends.map((end,i)=>{
      const start=i ? ends[i-1] : 0;
      return <li key={children[start].key} className="org-column">
        <ul className="org-rail sibling-rail">{children.slice(start,end)}</ul>
      </li>;
    }) : children.map((child,i)=>bands[i] ? React.cloneElement(child,{style:bands[i]}) : child)}
  </ul>;
}

function reportingSize(node) {
  const rows=2+node.assigned.length+(node.deputy ? 1+node.deputy.assigned.length : 0);
  return (node.children || []).reduce((sum,n)=>sum+reportingSize(n),rows);
}

function Branches({nodes=[],depth=1,onFocus,flightRoster=[]}) {
  if(!nodes.length && !flightRoster.length) return null;
  const offices=nodes.map(n=><li key={n.id} data-branch={n.id}>
    <div className="org-post"><Office node={n} onFocus={onFocus(n)}/></div>
    <Branches nodes={n.children} depth={depth+1} onFocus={onFocus}/>
  </li>);
  if(flightRoster.length) offices.push(<li key=":roster" className="org-roster-branch">
    <div className="org-post">
      <div className="command-office">
        <div className="command-primary"><strong>Flight roster</strong></div>
        <div className="command-team"><Occupants people={flightRoster}/></div>
      </div>
    </div>
  </li>);
  if(depth>2) return <ul className="org-rail" data-tier={depth}>{offices}</ul>;
  const counts=nodes.map(n=>n.children?.length || 0);
  if(flightRoster.length) counts.push(0);
  const sizes=nodes.map(reportingSize);
  if(flightRoster.length) sizes.push(2+flightRoster.length);
  return <OfficeFork depth={depth} counts={counts} sizes={sizes}>{offices}</OfficeFork>;
}

function CadreReports({node,onFocus}) {
  return <div className="cadre-reports"><Branches nodes={node.children?.filter(n=>n.id!=="wing")} depth={3} onFocus={onFocus}/></div>;
}

function CadreCommand({commander,ops,hasWing,onFocus}) {
  const staff=commander.children?.filter(n=>n.id!=="cadre-operations") || [];
  const middle=Math.ceil(staff.length/2);
  function cadreOffice(node) {
    return <li key={node.id} className={node===ops && hasWing ? "cadre-main" : undefined}>
      <div className="org-post"><Office node={node} onFocus={onFocus(node)}/></div>
      <CadreReports node={node} onFocus={onFocus}/>
    </li>;
  }
  function staffColumn(nodes) {
    if(nodes.length===1) return cadreOffice(nodes[0]);
    if(!nodes.length) return <li className="cadre-spacer" aria-hidden="true"/>;
    return <li className="org-column"><ul className="org-rail sibling-rail">{nodes.map(cadreOffice)}</ul></li>;
  }
  return <>
    <div className="org-root"><Office node={commander}/></div>
    {(ops || staff.length>0) && <ul className="org-fork cadre-fork">
      {staff.length>0 && staffColumn(staff.slice(0,middle))}
      {ops && cadreOffice(ops)}
      {staff.length>0 && (ops || staff.length>1) && staffColumn(staff.slice(middle))}
    </ul>}
  </>;
}

function OrganizationTree({tree,selected,needle,onFocus,editing=false}) {
  const focusOps=selected?.id==="cadre-operations";
  const ops=focusOps ? tree : tree?.children?.find(n=>n.id==="cadre-operations");
  const wingTree=selected && !focusOps ? tree : ops?.children?.find(n=>n.id==="wing");
  return tree ? <div key={JSON.stringify([selected?.id,!!needle])} className="org-canvas" data-full={!editing && !selected && !needle}
      data-focus={selected && !needle ? (focusOps ? "operations-officer" : selected.id==="wing" ? "wing" : "branch") : undefined} aria-label={selected?.title || "Wing chain of command"}>
      {!selected && <CadreCommand commander={tree} ops={ops} hasWing={!!wingTree} onFocus={onFocus}/>}
      {focusOps && <><div className="org-root"><Office node={tree}/></div>
        <div className={wingTree ? "cadre-main focused-cadre" : "focused-cadre"}><CadreReports node={tree} onFocus={onFocus}/></div></>}
      {wingTree && <><div className="org-root"><Office node={wingTree} onFocus={onFocus(wingTree)} focused={selected?.id===wingTree.id}/></div>
        <Branches nodes={wingTree.children} onFocus={onFocus} flightRoster={selected?.flight ? wingTree.team : undefined}/></>}
    </div> : <p role="status">No matching people or offices.</p>;
}

function EditorChart({root,renderPosition}) {
  return <SelectContact.Provider value={null}><ReviewPosition.Provider value={renderPosition}>
    <OrganizationTree editing tree={root} onFocus={()=>undefined}/>
  </ReviewPosition.Provider></SelectContact.Provider>;
}

export default function LeadershipChart({roster,onAssignmentsSaved,query="",onQueryChange,contactAction,onEdit,hosted,draftPositions,reviewPosition}) {
  const [settings,setSettings]=useState(null), [settingsError,setSettingsError]=useState("");
  const [editing,setEditing]=useState(false), [view,setView]=useState("chart");
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    if (!hosted) return;
    const controller=new AbortController();
    api("/wing-organization",undefined,{signal:controller.signal}).then(result=>{
      setSettings(result);
      setSettingsError("");
    }).catch(error=>{
      if(!controller.signal.aborted) setSettingsError(error.message);
    });
    return ()=>controller.abort();
  },[hosted,attempt]);
  const plan=settings?.flightPlan || roster.flightPlan;
  const catalog=useMemo(()=>plan ? semesterCatalog(roster,plan) : roster,[roster,plan]);
  const {root,records}=useMemo(()=>buildWingOrganization(catalog,
    draftPositions ?? settings?.positions ?? roster.positions),[catalog,settings,draftPositions]);
  const jobs=useMemo(()=>wingJobs(root),[root]);
  const branches=useMemo(()=>{
    const index=new Map();
    function visit(node,parent) {
      if (node.flight || node.children?.length || node.deputy || node.team.length) {
        index.set(node.id,{node,parent});
        node.children?.forEach(child=>visit(child,node));
      }
    }
    visit(root,null);
    return index;
  },[root]);
  const [branch,setBranch]=useState(draftPositions?"wing":""), [selection,setSelection]=useState(null);
  const contact=records.get(selection?.key);
  const contactJobs=contact ? jobs.filter(job=>job.people.includes(contact)) : [];
  const selectedJob=contactJobs.find(job=>job.id===selection.pos);
  const symbols=[...new Set((selectedJob ? [selectedJob] : contactJobs).map(job=>job.code).filter(Boolean))];
  const selectContact=(key,pos)=>setSelection(key ? {key,pos} : null);
  const branchPicker=useRef(null);
  function focusBranch(id) {
    setBranch(id);
    branchPicker.current?.focus({preventScroll:true});
    branchPicker.current?.scrollIntoView({block:"nearest"});
  }
  const needle=query.trim().toLowerCase();
  const selected=branches.get(branch)?.node;
  const parent=branches.get(branch)?.parent;
  const onFocus=node=>node.id!==selected?.id && node.id!==root.id && branches.has(node.id) ? ()=>focusBranch(node.id) : undefined;
  const tree=needle ? filterWingOrganization(selected || root,needle) : chartOffices(selected || root);
  return <ReviewPosition.Provider value={reviewPosition}><SelectContact.Provider value={selectContact}><section className="wing-organization" aria-label="Cadet Wing organization">
    <header className="org-heading">
      <h2>Cadet Wing Organization</h2>
      <div className="org-search">
        <SearchBox placeholder="Find a person or office" value={query} onChange={onQueryChange}/>
        <button type="button" aria-label={view==="chart" ? "Job roster" : "Organization chart"}
          aria-pressed={view==="jobs"} onClick={()=>setView(view==="chart" ? "jobs" : "chart")}>
          {view==="chart" ? "Job roster" : "Org chart"}
        </button>
      </div>
      <div className="org-navigation">
        {view==="chart" && <>
          {parent && <button type="button" className="office-parent" onClick={()=>focusBranch(parent===root ? "" : parent.id)}
            aria-label={"Back to "+(parent===root ? "Entire Wing" : parent.title)}>
            <ArrowLeft size={17} aria-hidden="true"/><span>Back</span></button>}
          <select ref={branchPicker} aria-label="Organization branch" value={selected?.id || ""} onChange={e=>setBranch(e.target.value)}>
            <option value="">Entire Wing</option>
            {Array.from(branches.values(),({node,parent})=>parent && <option key={node.id} value={node.id}>{node.title}</option>)}
          </select>
        </>}
        {settings?.canEdit && <button type="button" className="org-action" onClick={()=>setEditing(true)}
          aria-label="Edit organization" title="Edit organization"><Settings2 size={17} aria-hidden="true"/><span>Edit organization</span></button>}
        {contactAction}
      </div>
    </header>
    {settingsError && <p role="status">Saved organization details are unavailable. <button onClick={()=>retry(n=>n+1)}>Retry</button></p>}
    {view==="jobs" ? <Table className="org-job-roster" headers={["Duty title","Office symbol","Assigned to"]}>
      {jobs.filter(job=>[job.title,job.code,...job.people.map(name)].some(value=>value.toLowerCase().includes(needle)))
        .map(job=><tr key={job.id}><td>{reviewPosition?.(job.id,job,true) || job.title}</td><td>{job.code || "—"}</td>
          <td>{job.people.length ? <Occupants people={job.people} position={job.id}/> : "Vacant"}</td></tr>)}
    </Table> : <OrganizationTree tree={tree} selected={selected} needle={needle} onFocus={onFocus}/>}
  </section>
    {editing && <OrganizationEditor Chart={EditorChart} initialView={view} roster={catalog} settings={settings} onClose={()=>setEditing(false)}
      onSave={(result,rolesChanged)=>{setSettings({...settings,...result});setEditing(false);if(rolesChanged)onAssignmentsSaved?.();}}/>}
    {contact && <ContactCard contact={contact} dutyTitle={selectedJob?.title} officeSymbol={symbols.join(", ")} flight={roster.flights.find(f=>f.flightId===contact.flightId)?.label}
      onClose={()=>selectContact(null)} onEdit={onEdit}/>}
  </SelectContact.Provider></ReviewPosition.Provider>;
}
