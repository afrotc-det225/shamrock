// Semester names are display labels. Catalog identities still route attendance,
// permissions and excusals. Omitted Flights can be used again next semester.
export const emptyPlan={flights:[],squadrons:[]};
export const isAbroad=f=>f.label.trim().toLowerCase()==="abroad";

export function semesterCatalog(roster,plan=emptyPlan) {
  const display=(base,labels,key)=>base.flatMap(item=>{
    const edit=labels.find(e=>e.id===item[key]);
    return edit?.omit ? [] : [{...item,displayLabel:edit?.label || item.label}];
  });
  return {...roster,flights:display(roster.flights,plan.flights,"flightId"),
    squadrons:display(roster.squadrons,plan.squadrons,"squadronId")};
}

export function updatePlan(plan,kind,id,patch) {
  const list=plan[kind];
  const next={id,label:"",...(kind==="flights"?{omit:false}:{}),...list.find(e=>e.id===id),...patch};
  return {...plan,[kind]:[...list.filter(e=>e.id!==id),...(next.label||next.omit?[next]:[])]};
}

export function planProblem(roster,plan) {
  for(const [kind,key] of [["flights","flightId"],["squadrons","squadronId"]]) {
    const names=roster[kind].map(row=>(plan[kind].find(e=>e.id===row[key])?.label || row.label).toLowerCase());
    if(new Set(names).size!==names.length) return "Use a distinct name for each "+(kind==="flights"?"Flight.":"Squadron.");
  }
  if(!semesterCatalog(roster,plan).flights.some(f=>!isAbroad(f))) return "Keep at least one operational Flight.";
  return "";
}

// Fill the smallest Flight first, using the AS year counts to break ties.
// Existing assignments, including imported ones, never move during a fill.
export function balanceFlights(roster,locked=new Set()) {
  const buckets=roster.flights.filter(f=>!isAbroad(f)).map(f=>({id:f.flightId,size:0,years:new Map()}));
  const assign=(b,p)=>{b.size++;b.years.set(p.asYear,(b.years.get(p.asYear)||0)+1);};
  const remaining=[];
  for(const p of roster.people) {
    if(!p.active) continue;
    const bucket=buckets.find(b=>b.id===p.flightId);
    if(bucket) assign(bucket,p);
    else if(!p.flightId && !locked.has(p.personId)) remaining.push(p);
  }
  const result={};
  if(!buckets.length) return result;
  remaining.sort((a,b)=>a.asYear.localeCompare(b.asYear)||a.lastName.localeCompare(b.lastName));
  for(const p of remaining) {
    const count=b=>b.years.get(p.asYear)||0;
    const target=buckets.reduce((a,b)=>b.size<a.size || (b.size===a.size && count(b)<count(a)) ? b : a);
    result[p.personId]=target.id;
    assign(target,p);
  }
  return result;
}

export const commandLabels={commander:"Commander",deputy:"Deputy"};
const titles=role=>(role||"").split(";").map(t=>t.trim()).filter(Boolean);
const normalized=s=>s.toLowerCase().replace(/\s+/g," ").trim();

// Match only command appointments, never unrelated titles containing "Flight".
function commandTitle(title,flights) {
  const value=normalized(title).replace(/^cadet /,"");
  const flight=flights.find(f=>value.startsWith(normalized(f.label)+" "));
  const suffix=flight ? value.slice(normalized(flight.label).length+1) : value;
  const slot=suffix==="flight commander" ? "commander" :
    ["deputy flight commander","flight deputy commander"].includes(suffix) ? "deputy" : null;
  return slot && {slot,flightId:flight?.flightId};
}

export function withoutCommand(role,flights) {
  const parts=titles(role);
  const retained=parts.filter(title=>!commandTitle(title,flights));
  return retained.length===parts.length ? role : retained.join("; ");
}

// A semester nickname must not change the command title used for access.
// Only translate exact appointments in this cadet's Flight, in either direction.
export function flightDutyTitle(role,flight,toCatalog=false) {
  if(!role || !flight?.displayLabel || flight.displayLabel===flight.label) return role;
  const from=toCatalog ? flight.displayLabel : flight.label;
  const to=toCatalog ? flight.label : flight.displayLabel;
  return role.split(";").map(title=>title.replace(
    /^(\s*(?:Cadet\s+)?)(.+?)(\s+(?:Deputy\s+Flight|Flight(?:\s+Deputy)?)\s+Commander\s*)$/i,
    (original,prefix,label,suffix)=>normalized(label)===normalized(from) ? prefix+to+suffix : original
  )).join(";");
}

export function commandTitleFor(flight,slot) {
  return flight.label+(slot==="deputy"?" Deputy Flight Commander":" Flight Commander");
}

// A semester exclusion affects this working roster only. Never change Flight
// Path status or copy a previous Flight into the next term as a side effect.
export function projectBoard(snapshot,base,board,locked,overrides,project) {
  const {plan,moves,commands={},exclusions={}}=board;
  const assignments={...base};
  const catalog=semesterCatalog(snapshot,plan);
  const included=new Set(catalog.flights.map(f=>f.flightId));
  const abroad=snapshot.flights.find(isAbroad)?.flightId;
  const blocked=new Map();
  const prior=new Map(snapshot.people.map(p=>[p.personId,p]));
  const baseline=project({});
  for(const p of baseline.people) {
    const id=p.personId;
    if(!p.active) continue;
    const patch={...base[id]};
    const fixed=locked.has(id);
    if(!fixed && Object.hasOwn(moves,id)) patch.flightId=moves[id];
    const wasAbroad=abroad && prior.get(id)?.flightId===abroad;
    const auto=wasAbroad && !patch.flightId && !Object.hasOwn(moves,id) ? "Abroad" : "";
    const reason=Object.hasOwn(exclusions,id) ? exclusions[id] : auto;
    if(!fixed && reason) {
      blocked.set(id,reason);
      patch.flightId=null;
    }
    if(!fixed && patch.flightId && !included.has(patch.flightId)) patch.flightId=null;
    if(!Object.hasOwn(overrides[id]||{},"role")) {
      const commandEdit=commands[id];
      const edited=commandEdit!==undefined && !fixed;
      const original=patch.role ?? p.role;
      const parts=titles(original).filter(title=>{
        const command=commandTitle(title,snapshot.flights);
        return !command || (!edited && !blocked.has(id) && (!command.flightId || included.has(command.flightId)));
      });
      if(edited && commandEdit && commandEdit.flightId===patch.flightId && !blocked.has(id)) {
        const flight=catalog.flights.find(f=>f.flightId===patch.flightId && !isAbroad(f));
        if(flight) parts.push(commandTitleFor(flight,commandEdit.slot));
      }
      if(edited || parts.length!==titles(original).length) patch.role=parts.join("; ");
    }
    if(Object.keys(patch).length) assignments[id]=patch;
  }
  const roster=semesterCatalog(project(assignments),plan);
  for(const p of roster.people) {
    if(!p.active) blocked.set(p.personId,p.flightPathStatus);
    else if(abroad && p.flightId===abroad) blocked.set(p.personId,"Abroad");
    else if(!p.flightId && locked.has(p.personId)) blocked.set(p.personId,"Individual exception");
  }
  return {assignments,roster,blocked,...flightCommands(roster,snapshot.flights)};
}

// The board and final review check the same effective roles, including manual
// exceptions. An ambiguous command never silently wins by row order.
export function flightCommands(roster,flights) {
  const seats=new Map(),leaders=new Set();
  let problem="";
  for(const p of roster.people) {
    if(!p.active) continue;
    if(p.role?.length>240) problem="Shorten combined duty titles to 240 characters.";
    for(const title of titles(p.role)) {
      const command=commandTitle(title,flights);
      if(!command) continue;
      const id=command.flightId || p.flightId;
      const flight=roster.flights.find(f=>f.flightId===id && !isAbroad(f));
      if(!flight || id!==p.flightId) {
        problem="Check the Flight and command duty for "+p.firstName+" "+p.lastName+".";
        continue;
      }
      const key=id+(command.slot==="deputy"?":deputy":"");
      if(leaders.has(p.personId)) problem="Check duplicate command duties for "+p.firstName+" "+p.lastName+".";
      leaders.add(p.personId);
      if(seats.has(key)) problem="Check duplicate assignments for "+flightDutyTitle(commandTitleFor(flight,command.slot),flight)+".";
      const occupants=seats.get(key)||[];
      if(!occupants.includes(p)) seats.set(key,[...occupants,p]);
    }
  }
  return {seats,leaders,problem};
}
