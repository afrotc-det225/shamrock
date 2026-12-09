import React, {createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState} from "react";
import {buildWingOrganization, filterWingOrganization, wingJobs} from "./wing-organization";
import {api, name} from "./api";
import {Drawer, Table} from "./components";
import "./leadership-chart.css";
import OrganizationEditor from "./OrganizationEditor";

const SelectContact=createContext(null);

function Occupants({people,position}) {
  const select=useContext(SelectContact);
  return people.map(p=><button type="button" className="command-occupant" key={p.personId || p.contactId}
    onClick={()=>select(p.personId || p.contactId,position)} aria-label={"Contact details for "+name(p)}>
    {p.rank && <span>{p.rank} </span>}{name(p)}
  </button>);
}

function Office({node,onFocus,focused=false}) {
  const deputy=node.deputy;
  return <div className="command-office" data-tone={node.tone} data-office={node.id}>
    <div className="command-primary">
      {node.code && <small className="office-symbol">{node.code}</small>}
      {onFocus ? <button className="office-focus" onClick={onFocus} aria-label={"Focus on "+node.title}>
        {node.title}
      </button> : <strong>{node.title}</strong>}
      <Occupants people={node.assigned} position={node.id}/>
      {!node.assigned.length && !node.contextOnly && <span className="office-unassigned">No assignment recorded</span>}
    </div>
    {deputy && (deputy.assigned.length>0 || (deputy.code && !node.filtered)) && <div className="command-deputy">
      <b>Deputy</b> <Occupants people={deputy.assigned} position={node.id+":deputy"}/>
      {!deputy.assigned.length && <span className="office-unassigned">No assignment recorded</span>}
      {deputy.code && <small className="office-symbol">{deputy.code}</small>}
    </div>}
    {focused && node.flight ? null : node.flight && node.team.length>0 ? <details className="flight-members" key={!!node.filtered} open={node.filtered || undefined}>
      <summary>Cadets ({node.team.length})</summary><Occupants people={node.team}/>
    </details> : node.team.length>0 && <div className="command-team"><Occupants people={node.team}/></div>}
  </div>;
}

// A fork can use one column per office while each label has room. Larger
// sibling sets share reporting rails, with the same order and parentage.
function OfficeFork({depth, weights, priority, children}) {
  const ref=useRef(null);
  const [capacity,setCapacity]=useState(children.length);
  useLayoutEffect(()=>{
    const list=ref.current;
    const measure=()=>{
      const rem=parseFloat(getComputedStyle(document.documentElement).fontSize);
      // On phones CSS already draws a single vertical reporting rail.
      const stacked=getComputedStyle(list).display==="block";
      const laneWidth=parseFloat(getComputedStyle(list).getPropertyValue("--lane-rem"))*rem;
      setCapacity(stacked ? Infinity : Math.max(1,Math.round(list.clientWidth/laneWidth)));
    };
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(list);
    return ()=>observer.disconnect();
  },[]);
  const columns=Math.min(capacity,children.length);
  const grouped=columns<children.length;
  // Give each branch a second lane before a large staff gets its third.
  // This keeps sibling squadrons side by side whenever space permits.
  const lanes=weights.map(()=>1);
  let spare=capacity-columns;
  for(let tier=2;spare>0 && tier<=Math.max(...weights);tier++) {
    for(const i of priority) {
      if(weights[i]>=tier && spare>0) { lanes[i]++; spare--; }
    }
  }
  const tracks=grouped ? `repeat(${columns},minmax(0,1fr))` :
    lanes.map(lane=>`minmax(0,${lane}fr)`).join(" ");
  return <ul ref={ref} className="org-fork" data-tier={depth} style={{"--branches":tracks,
    "--ideal-fork-width":weights.reduce((a,b)=>a+b,0)*19+"rem"}}>
    {grouped ? Array.from({length:columns},(_,i)=>{
      const start=Math.floor(i*children.length/columns);
      const end=Math.floor((i+1)*children.length/columns);
      return <li key={children[start].key} className="org-column">
        <ul className="org-rail sibling-rail">{children.slice(start,end)}</ul>
      </li>;
    }) : children}
  </ul>;
}

function reportingDepth(node) {
  return 1+Math.max(0,...(node.children || []).map(reportingDepth));
}

function Branches({nodes=[],depth=1,onFocus,flightRoster=[]}) {
  if(!nodes.length && !flightRoster.length) return null;
  const offices=nodes.map(n=><li key={n.id} data-branch={n.id}>
    <div className="org-post"><Office node={n} onFocus={onFocus(n)}/></div>
    <Branches nodes={n.children} depth={depth+1} onFocus={onFocus}/>
  </li>);
  if(flightRoster.length) offices.push(<li key=":roster" className="org-roster-branch">
    <div className="command-office"><div className="command-primary"><strong>Flight roster</strong></div>
      <div className="command-team"><Occupants people={flightRoster}/></div>
    </div>
  </li>);
  if(depth>2) return <ul className="org-rail" data-tier={depth}>{offices}</ul>;
  const weights=nodes.map(n=>depth===1 ? Math.max(1,n.children?.length || 0) : 1);
  if(flightRoster.length) weights.push(1);
  // Break ties for a spare column in favor of branches with more levels below them.
  const heights=depth===1 ? nodes.map(reportingDepth) : [];
  const priority=weights.map((_,i)=>i).sort((a,b)=>(heights[b] || 0)-(heights[a] || 0));
  return <OfficeFork depth={depth} weights={weights} priority={priority}>{offices}</OfficeFork>;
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

export default function LeadershipChart({roster,query="",onEdit,hosted}) {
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
  const {root,records}=useMemo(()=>buildWingOrganization(roster,settings?.positions),[roster,settings]);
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
  const [branch,setBranch]=useState(""), [selection,setSelection]=useState(null);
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
  const tree=filterWingOrganization(selected || root,needle);
  const focusOps=selected?.id==="cadre-operations";
  const ops=focusOps ? tree : tree?.children?.find(n=>n.id==="cadre-operations");
  const wingTree=selected && !focusOps ? tree : ops?.children?.find(n=>n.id==="wing");
  const contactFields=contact && [
    ["Duty title",selectedJob?.title || contact.role],["Office symbol",symbols.join(" · ") || (selectedJob ? "—" : "")],["Flight",roster.flights.find(f=>f.flightId===contact.flightId)?.label],
    ["Email",contact.email,"mailto:"],["Cell phone",contact.personId ? contact.phone : contact.cellPhone,"tel:"],
    ["Office phone",contact.officePhone,"tel:"],["Office",contact.officeLocation],["Reports to",contact.reportsTo],
  ].filter(([,value])=>value);
  return <SelectContact.Provider value={selectContact}><section className="wing-organization" aria-label="Cadet Wing organization">
    <header className="org-heading">
      <div><small>Detachment 225</small><h2>Cadet Wing Organization</h2></div>
      <div className="org-navigation">
      <button type="button" aria-pressed={view==="jobs"} onClick={()=>setView(view==="chart" ? "jobs" : "chart")}>
        {view==="chart" ? "Job roster" : "Organization chart"}
      </button>
      {settings?.canEdit && <button type="button" onClick={()=>setEditing(true)}>Edit organization</button>}
      {view==="chart" && <>{parent && <button type="button" className="office-parent" onClick={()=>focusBranch(parent===root ? "" : parent.id)} aria-label={"Back to "+(parent===root ? "Entire Wing" : parent.title)}>← Back</button>}
      <select ref={branchPicker} aria-label="Organization branch" value={selected?.id || ""} onChange={e=>setBranch(e.target.value)}>
        <option value="">Entire Wing</option>
        {Array.from(branches.values(),({node,parent})=>parent && <option key={node.id} value={node.id}>{node.title}</option>)}
      </select></>}
      </div>
    </header>
    {settingsError && <p role="status">Saved organization details are unavailable. <button onClick={()=>retry(n=>n+1)}>Retry</button></p>}
    {view==="jobs" ? <Table headers={["Duty title","Office symbol","Assigned to"]}>
      {jobs.filter(job=>[job.title,job.code,...job.people.map(name)].some(value=>value.toLowerCase().includes(needle)))
        .map(job=><tr key={job.id}><td>{job.title}</td><td>{job.code || "—"}</td>
          <td>{job.people.length ? <Occupants people={job.people} position={job.id}/> : "Vacant"}</td></tr>)}
    </Table> : tree ? <div key={JSON.stringify([selected?.id,!!needle])} className="org-canvas" data-full={!selected && !needle}
      data-focus={selected && !needle ? (focusOps ? "operations-officer" : selected.id==="wing" ? "wing" : "branch") : undefined} aria-label={selected?.title || "Wing chain of command"}>
      {!selected && <CadreCommand commander={tree} ops={ops} hasWing={!!wingTree} onFocus={onFocus}/>}
      {focusOps && <><div className="org-root"><Office node={tree}/></div>
        <div className={wingTree ? "cadre-main focused-cadre" : "focused-cadre"}><CadreReports node={tree} onFocus={onFocus}/></div></>}
      {wingTree && <><div className="org-root"><Office node={wingTree} onFocus={onFocus(wingTree)} focused={selected?.id===wingTree.id}/></div>
        <Branches nodes={wingTree.children} onFocus={onFocus} flightRoster={selected?.flight ? wingTree.team : undefined}/></>}
    </div> : <p role="status">No matching people or offices.</p>}
  </section>
    {editing && <OrganizationEditor roster={roster} settings={settings} onClose={()=>setEditing(false)}
      onSave={result=>{setSettings(result);setEditing(false);}}/>}
    {contact && <Drawer title={name(contact)} onClose={()=>selectContact(null)}>
      <div className="fields">{(contact.rank || contact.asYear) && <p>{[contact.rank,contact.asYear].filter(Boolean).join(" · ")}</p>}
        <dl className="org-contact">{contactFields.map(([label,value,protocol])=><div key={label}><dt>{label}</dt>
          <dd>{protocol ? <a href={protocol+value}>{value}</a> : value}</dd></div>)}</dl>
      </div>
      {onEdit && <footer className="actions"><button onClick={()=>{selectContact(null);onEdit(contact);}}>
        {contact.contactId ? "Edit contact" : "Add contact details"}</button></footer>}
    </Drawer>}
  </SelectContact.Provider>;
}
