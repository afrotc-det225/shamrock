// The Det 225 chart defines offices and reporting lines. Occupants come from the
// authorized Directory/Leadership read. These display mappings confer no permissions.
const office = (id,title,roles,code="",options={}) => ({id,title,roles,code,...options});
const deputy = (roles,code="") => ({roles,code});
export const normalizePositionTitle = value => String(value ?? "").toLowerCase().replaceAll("&"," and ").replace(/[^a-z0-9]+/g," ").trim();

const normalize = normalizePositionTitle;

export const evaluationOffices={
  chief:{title:"Chief, Operations Group Evaluations",code:"225 OG/OGV"},
  deputy:{title:"Deputy, Operations Group Evaluations",code:"225 OG/OGVD"},
};

// Match the detachment's published duty titles and common roster variants.
const cadreOfficeSuffixes = new Map([
  ["recruiting and education officer", "REO"],
  ["officer accessions instructor", "OAI"],
  ["ncoic admin management", "AM"],
  ["ncoic administrative management", "AM"],
  ["staff assistant aerospace studies", "SA"],
  ["staff assistant", "SA"],
]);

function offices(roster) {
  function flightOffice(f,sq) {
    const letter={alpha:"A",bravo:"B",charlie:"C",delta:"D",echo:"E",foxtrot:"F"}[normalize(f.label)];
    const symbol=sq && letter ? sq.label+" Sq/DO"+letter : "";
    return office(f.flightId,(f.displayLabel || f.label)+" Flight",[f.label+" Flight Commander"],symbol,{
      flight:true,deputy:deputy([f.label+" Deputy Flight Commander",f.label+" Flight Deputy Commander"],symbol),
    });
  }
  const sortedFlights=[...roster.flights].sort((a,b)=>a.label.localeCompare(b.label));
  const operations=roster.squadrons.map(sq=>office(sq.squadronId,(sq.displayLabel || sq.label)+" Squadron",
    [sq.label+" Squadron Commander"],sq.label+" Sq/CC",{
      tone:normalize(sq.label),deputy:deputy([sq.label+" Deputy Squadron Commander",sq.label+" Squadron Deputy Commander"]),
      children:sortedFlights.filter(f=>f.squadronId===sq.squadronId).map(f=>flightOffice(f,sq)),
    }));
  for(const flight of sortedFlights) {
    if(!roster.squadrons.some(sq=>sq.squadronId===flight.squadronId)) operations.push(flightOffice(flight));
  }
  const support = [
    office("pa","Public Affairs & Outreach",["Chief, Public Affairs & Outreach"],"225 MSS/PA",{children:[
      office("social","Social Media",["PA/PO - Social Media"],"225 MSS/PAM"),
      office("publications","Publications",["PA/PO - Publications"],"225 MSS/PAP"),
    ]}),
    office("logistics","Logistics",["Chief, Logistics"],"225 MSS/LR",{children:[
      office("supply","Supply",["Logistics - Supply"],"225 MSS/LRS"),
      office("uniform","Uniform",["Logistics - Uniform"],"225 MSS/LRU"),
      office("trainers","Trainers / Simulators",["Logistics - Trainers/Simulators"],"225 MSS/LRT"),
    ]}),
    office("tri","Tri-Military",["Chief, Tri-Military Operations"],"225 MSS/TM",{children:[
      office("guard","Color Guard",["Tri-Military - Color Guard"],"225 MSS/TMC"),
    ]}),
    office("mwr","MWR",["Chief, Morale, Welfare, & Recreation"],"225 MSS/MW",{children:[
      office("fiit","FIIT Task Force",["FIIT Task Force Commander"],"FIIT TF/CC",{members:["FIIT Task Force"]}),
      office("ball","Air Force Ball Task Force",["Air Force Ball Task Force Commander"],"AFB TF/CC",{members:["Air Force Ball Task Force"]}),
    ]}),
    office("liaison","Crosstown Liaison TF",["Crosstown Liaison Task Force Commander"],"CTL TF/CC",{members:["Crosstown Liaison Task Force"]}),
  ];
  return office("wing","Wing Commander",["Cadet Wing Commander","Wing Commander"],"225 CW/CC",{
    deputy:deputy(["Deputy Wing Commander","Cadet Wing Deputy Commander"],"225 CW/CD"),
    children:[
      office("gmc","Senior GMC Advisor",["Senior GMC Advisor"],"225 CW/SGA",{deputy:deputy(["Deputy GMC Advisor"],"225 CW/DGA")}),
      office("mss","Mission Support Squadron",["Mission Support Squadron Commander"],"225 MSS/CC",{
        deputy:deputy(["Mission Support Squadron Deputy Commander","Deputy Mission Support Squadron Commander"],"225 MSS/CD"),children:support}),
      office("evaluations","Evaluations",[evaluationOffices.chief.title],evaluationOffices.chief.code,{
        deputy:deputy([evaluationOffices.deputy.title],evaluationOffices.deputy.code)}),
      office("operations","Operations Group",["Operations Group Commander"],"225 OG/CC",{
        deputy:deputy(["Operations Group Deputy Commander","Deputy Operations Group Commander"],"225 OG/CD"),children:operations}),
      office("plans","Plans & Exercises",["Chief, Wing Plans & Exercises"],"225 CW/XP",{children:[
        office("llab","LLAB Operations",["LLAB Operations"],"225 CW/XPL"),
        office("fitness","Fitness Operations",["Fitness Operations"],"225 CW/XPF",{children:[
          office("ptl","Physical Training Leaders",["Physical Training Leaders","Physical Training Leader"],"225 CW/XPFL"),
        ]}),
      ]}),
    ],
  });
}

// Prefer a whole title (many office names contain "&"), then recover distinct
// appointments on either side of an ampersand when one is a known office.
function splitTitles(title, roles) {
  const whole = title.trim();
  if (!whole || roles.has(normalize(whole))) return whole ? [whole] : [];
  const parts = whole.split(/\s+&\s+/);
  for (let i=1;i<parts.length;i++) {
    const left=parts.slice(0,i).join(" & "), right=parts.slice(i).join(" & ");
    if (roles.has(normalize(left)) || roles.has(normalize(right)) || /^(?:\w+ (?:flight|flt) |mss - )/i.test(right)) {
      return [...splitTitles(left,roles),...splitTitles(right,roles)];
    }
  }
  return [whole];
}

export function buildWingOrganization(roster, positions = []) {
  const wing=offices(roster);
  // Semester imports replace the previous cadet staff. Operational Flights
  // and Squadrons still come from the authorized catalog, including vacancies.
  if (positions.some(p=>p.id==="wing" && p.semester)) {
    wing.children=wing.children.filter(n=>n.id==="operations");
    const keep=new Set(positions.map(p=>p.id));
    if (!keep.has("operations:deputy")) delete wing.children[0].deputy;
    if (!keep.has("wing:deputy")) delete wing.deputy;
  }
  const ops=office("cadre-operations","Operations Officer",["Operations Officer","Ops Officer","Detachment Operations Officer"],"AFROTC NER Det 225/DO",{children:[wing]});
  const root=office("detachment","Detachment Commander",["Commander","Detachment Commander"],"AFROTC NER Det 225/CC",{children:[ops]});
  const nodes=new Map();
  function index(node) {
    nodes.set(node.id,node);
    node.children?.forEach(index);
  }
  index(root);
  for (const position of positions) {
    if (position.id.startsWith("job:")) {
      nodes.set(position.id,office(position.id,position.title,[position.title],position.code));
      continue;
    }
    const deputy=position.id.endsWith(":deputy");
    const node=nodes.get(deputy ? position.id.slice(0,-7) : position.id);
    const slot=deputy ? node?.deputy : node;
    if (slot) slot.code=position.code;
  }
  for (const position of positions.filter(p=>p.id.startsWith("job:"))) {
    const parent=nodes.get(position.parentId) || wing;
    (parent.children ??= []).push(nodes.get(position.id));
  }
  const roles=new Map(), flights=new Map(), records=new Map();
  function register(node) {
    node.assigned=[];node.team=[];
    for(const title of node.roles) roles.set(normalize(title),node.assigned);
    if(node.deputy) {
      node.deputy.assigned=[];
      for(const title of node.deputy.roles) roles.set(normalize(title),node.deputy.assigned);
    }
    for(const title of node.members || []) roles.set(normalize(title),node.team);
    if(node.flight) flights.set(node.id,node);
    node.children?.forEach(register);
  }
  register(root);
  function child(parent,title) {
    const id=parent.id+"/"+normalize(title);
    parent.children ??= [];
    let node=parent.children.find(n=>n.id===id);
    if(!node) {node={id,title,assigned:[],team:[]};parent.children.push(node);}
    return node;
  }
  for(const person of roster.people) {
    if(person.active!==false && !["Inactive","Dropped","Commissioned"].includes(person.flightPathStatus)) records.set(person.personId,person);
  }
  // The semester profile has the Directory and catalog, without Leadership contacts.
  for(const contact of roster.leadership ?? []) {
    if(contact.active===false || contact.active===0) continue;
    const person=records.get(contact.personId);
    if(contact.personId && !person) continue;
    // Cadet identity, personal contact details and appointments belong to the Directory.
    // The linked contact supplies only office details and its edit version.
    records.set(contact.personId || contact.contactId, person ? {
      ...person, contactId:contact.contactId, contactVersion:contact.contactVersion ?? contact.version,
      officePhone:contact.officePhone, officeLocation:contact.officeLocation, reportsTo:contact.reportsTo,
    } : contact);
  }
  for (const node of nodes.values()) {
    if (node.id.startsWith("job:")) roles.set(normalize(node.title),node.assigned);
  }
  const staff=[];
  const operations=wing.children.find(n=>n.id==="operations"), support=wing.children.find(n=>n.id==="mss");
  const prefixes=[];
  for(const f of roster.flights) {
    const node=flights.get(f.flightId);
    if(!node) continue;
    prefixes.push([normalize(f.label+" Flight")+" ",node]);
    const letter={alpha:"a",bravo:"b",charlie:"c",delta:"d",echo:"e",foxtrot:"f"}[normalize(f.label)];
    if(letter) prefixes.push([letter+" flt ",node]);
  }
  const appointments=new Map();
  const ordered=[...records.values()].sort((a,b)=>(a.lastName || "").localeCompare(b.lastName || "") || (a.firstName || "").localeCompare(b.firstName || ""));
  for(const person of ordered) {
    const slots=new Set();
    const raw=person.role || "";
    const titles=raw.split(";").flatMap(t=>splitTitles(t,roles));
    const flight=flights.get(person.flightId);
    const homeFlight=()=>flight || child(operations,"Flight unassigned");
    const parts=[];
    if(person.personId) appointments.set(person.personId,parts);
    for(const title of titles) {
      function assign(slot) {
        slots.add(slot);
        parts.push({title,slot});
      }
      const normalized=normalize(title);
      const known=flight?.roles.some(r=>normalize(r)===normalized) ? flight.assigned :
        flight?.deputy.roles.some(r=>normalize(r)===normalized) ? flight.deputy.assigned : roles.get(normalized);
      if(known) {assign(known);continue;}
      if(!person.personId) {staff.push(person);break;}
      if(flight && ["flight commander","deputy flight commander","flight deputy commander"].includes(normalized)) {
        assign(normalized==="flight commander" ? flight.assigned : flight.deputy.assigned);
        continue;
      }
      if(normalized==="squadron commander" && flight) {
        const squadron=operations.children.find(n=>n.children?.includes(flight));
        if(squadron) {assign(squadron.assigned);continue;}
      }
      const matches=prefixes.filter(([prefix])=>normalized.startsWith(prefix));
      const entry=matches.find(([,node])=>node===flight) || matches[0];
      if(entry) {
        const duty=title.replace(/^.*?\b(?:flight|flt)\s+/i,"");
        assign(child(entry[1],duty).assigned);
      } else if(/^MSS\s*-\s*/i.test(title)) {
        assign(child(support || wing,title.replace(/^MSS\s*-\s*/i,"")).assigned);
      } else assign(child(homeFlight(),title).assigned);
    }
    if(!titles.length) {
      if(person.personId && flight) slots.add(flight.team);
      else if(!person.personId) staff.push(person);
    }
    for(const slot of slots) slot.push(person);
  }
  // Standalone cadre contacts identify their supervisor by office title.
  const officesByTitle=new Map([...root.roles.map(t=>[normalize(t),root]),...ops.roles.map(t=>[normalize(t),ops])]);
  const staffOffices=new Map();
  for(const person of staff) {
    const title=person.role || "Cadre contact", id=normalize(title);
    if(!staffOffices.has(id)) {
      const suffix=title.split(";").map(role=>cadreOfficeSuffixes.get(normalize(role))).find(Boolean);
      const code=suffix ? "AFROTC NER Det 225/"+suffix : "";
      staffOffices.set(id,{id:"cadre/"+id,title,code,assigned:[],team:[],children:[]});
    }
    const node=staffOffices.get(id);
    node.assigned.push(person);
    officesByTitle.set(id,node);
  }
  const parents=new Map();
  for(const node of staffOffices.values()) {
    const supervisors=new Set(node.assigned.map(p=>officesByTitle.get(normalize(p.reportsTo))).filter(Boolean));
    parents.set(node,supervisors.size===1 ? [...supervisors][0] : root);
  }
  for(const [node,parent] of parents) {
    const seen=new Set([node]);
    let ancestor=parent;
    while(ancestor && !seen.has(ancestor)) {seen.add(ancestor);ancestor=parents.get(ancestor);}
    (ancestor ? root : parent).children.push(node);
  }
  return {root,wing,records,appointments};
}

// Imported staff deputies can be separate jobs. Pair only a single matching
// direct report in the display tree. Editing and search keep the saved jobs.
export function chartOffices(node) {
  if (!node?.children?.length) return node;
  const officeName = title => normalize(title)
    .replace(/\b(?:chief|senior|deputy|of)\b/g," ").replace(/\s+/g," ").trim();
  const reports=node.children.map(chartOffices);
  const deputies=node.deputy ? [] : reports.filter(child=>
    child.id.startsWith("job:") && /\bdeputy\b/i.test(child.title) &&
    !child.children?.length && !child.deputy && !child.team.length &&
    officeName(child.title) && officeName(child.title)===officeName(node.title));
  if (deputies.length!==1) return {...node,children:reports};
  return {...node,deputy:deputies[0],children:reports.filter(child=>child!==deputies[0])};
}

// Keep contiguous reporting lines in order while minimizing the tallest column.
export function reportColumns(sizes,columns) {
  const ranges=limit=>{
    const ends=[];
    let height=0;
    for(let i=0;i<sizes.length;i++) {
      if(height+sizes[i]>limit || (height && sizes.length-i===columns-ends.length-1)) {
        ends.push(i);
        height=0;
      }
      height+=sizes[i];
    }
    return [...ends,sizes.length];
  };
  let low=Math.max(...sizes), high=sizes.reduce((sum,size)=>sum+size,0);
  while(low<high) {
    const mid=Math.floor((low+high)/2);
    if(ranges(mid).length>columns) low=mid+1;
    else high=mid;
  }
  return ranges(low);
}

// Each row represents a position; a person can appear in more than one row.
export function wingJobs(root) {
  const jobs=[];
  function visit(node,parentId="",depth=0) {
    jobs.push({id:node.id,officeTitle:node.title,title:node.roles?.[0] || node.title,code:node.code || "",
      people:node.assigned,aliases:node.roles,parentId,depth,editable:!!node.roles});
    if(node.deputy) jobs.push({id:node.id+":deputy",officeTitle:node.title+" Deputy",title:node.deputy.roles[0],code:node.deputy.code || "",
      people:node.deputy.assigned,aliases:node.deputy.roles,parentId:node.id,depth:depth+1,editable:true});
    node.children?.forEach(child=>visit(child,node.id,depth+1));
  }
  visit(root);
  return jobs;
}

export function filterWingOrganization(node,query) {
  const match=text=>String(text ?? "").toLowerCase().includes(query);
  const matchesPerson=p=>[p.firstName+" "+p.lastName,p.email,p.role,p.rank].some(match);
  if(!query || match(node.title) || (node.code && match(node.code)) || (node.deputy?.code && match(node.deputy.code))) return node;
  const assigned=node.assigned.filter(matchesPerson);
  const deputy=node.deputy && {...node.deputy,assigned:node.deputy.assigned.filter(matchesPerson)};
  const team=node.team.filter(matchesPerson);
  const children=node.children?.map(child=>filterWingOrganization(child,query)).filter(Boolean);
  return assigned.length || deputy?.assigned.length || team.length || children?.length
    ? {...node,assigned,deputy,team,children,filtered:true,contextOnly:!assigned.length}
    : null;
}
