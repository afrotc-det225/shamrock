// Semester names are display labels. Catalog identities still route attendance,
// permissions and excusals. Omitted Flights can be used again next semester.
export const emptyPlan={flights:[],squadrons:[]};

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
  if(!semesterCatalog(roster,plan).flights.some(f=>f.label.toLowerCase()!=="abroad")) return "Keep at least one operational Flight.";
  return "";
}

// Fill the smallest Flight first, using the AS year counts to break ties.
// Existing assignments, including imported ones, never move during a fill.
export function balanceFlights(roster,locked=new Set()) {
  const buckets=roster.flights.filter(f=>f.label.toLowerCase()!=="abroad").map(f=>({id:f.flightId,size:0,years:new Map()}));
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
