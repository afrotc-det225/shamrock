import {parseDelimited} from "../../../packages/domain/src/delimited-text.mjs";

const key = value => String(value ?? "").trim().toLowerCase().replace(/\s+/g," ");
const header = value => key(value).replace(/[^a-z0-9]/g,"");
export const importFields = {
  personId: ["personid","cadetid"],
  cadet: ["cadet","name","fullname","assignedto","assignee","person","cadetname"],
  firstName: ["firstname","givenname"],
  lastName: ["lastname","surname","familyname"],
  flight: ["flight","flightname","flightid","newflight","targetflight","flt","flightassignment","assignedflight"],
  squadron: ["squadron","squadronname","squadronid","newsquadron","sq","sqdn"],
  role: ["role","job","position","title","appointment","duty","dutytitle"],
};

export function readSemesterFile(text, tsv = false) {
  const rows=parseDelimited(text,tsv ? "\t" : ",").filter(row=>row.some(cell=>cell.trim()));
  return semesterTable(rows);
}

export function semesterTable(rows) {
  const [headers,...data]=rows;
  if (!headers || headers.length<2 || !data.length || data.length>2000)
    throw Error("Use a spreadsheet with a header and up to 2,000 assignment rows.");
  if(data.some(row=>row.length!==headers.length))
    throw Error("One or more rows has a different number of cells than the header.");
  // Rosters also arrive as one column per Flight instead of one row per cadet.
  const flightColumn=h=>/^(?:alpha|bravo|charlie|delta|echo|foxtrot|golf|hotel|[a-h])(?: (?:flight|flt))?$/i.test(h.trim());
  const columns=headers.flatMap((h,i)=>flightColumn(h)?[i]:[]);
  if (columns.length>=2) {
    // The Det 225 roster may have row labels on the left and an AS year color key on the right.
    const first=columns[0],last=columns.at(-1);
    const labels=first===0 || (first===1 && !headers[0].trim() &&
      data.every(row=>/^(?:flt\/cc|flight (?:commander|members)|deputy(?: flight commander)?|flt\/cd)?$/i.test(row[0].trim())));
    const legend=last===headers.length-1 || (last===headers.length-2 && /^(key|legend):?$/i.test(headers[last+1].trim()));
    if (labels && legend && last-first+1===columns.length) {
      const entries=data.flatMap(row=>{
        const label=first===1 ? row[0].trim() : "";
        const role=/^(flt\/cc|flight commander)$/i.test(label) ? "Flight Commander" :
          /^(flt\/cd|deputy(?: flight commander)?)$/i.test(label) ? "Deputy Flight Commander" : "";
        return columns.flatMap(i=>row[i].trim()?[[row[i],headers[i],role]]:[]);
      });
      return semesterTable([["Name","Flight","Duty title"],...entries]);
    }
  }
  const mapping=Object.fromEntries(Object.entries(importFields).map(([field,aliases])=>
    [field,headers.findIndex(h=>aliases.includes(header(h)))]));
  return {headers,data,mapping};
}

const alphabet=["Alpha","Bravo","Charlie","Delta","Echo","Foxtrot","Golf","Hotel"];
export function flightLabel(value) {
  const letter=/^([a-h])(?: (?:flight|flt))?$/i.exec(value);
  return letter ? alphabet[letter[1].toUpperCase().charCodeAt(0)-65] : value.replace(/ (?:flight|flt)$/i,"");
}

export function previewSemesterRows(file, mapping, {people,flights,squadrons=[]}, corrections={}) {
  const get=(row,field)=>row[mapping[field]]?.trim() || "";
  const byLabel=(label,value,id,echelon)=>[value[id],value.label,echelon ? value.label+" "+echelon : ""]
    .some(option=>option && key(option)===key(label));
  const names=person=>[person.firstName+" "+person.lastName,person.lastName+", "+person.firstName];
  const shortName=value=>key(value).normalize("NFKD").replace(/\p{Mark}/gu,"")
    .replace(/^([a-z])\.\s*/,"$1 ").replace(/['’.-]/g,"");
  const active=people.filter(p=>p.active!==false && !["Inactive","Dropped","Commissioned"].includes(p.flightPathStatus));
  const rows=file.data.map((row,i)=>{
    const personId=corrections[i+1] || get(row,"personId"), first=get(row,"firstName"), last=get(row,"lastName");
    const cadet=get(row,"cadet") || [first,last].filter(Boolean).join(" ");
    const label=get(row,"flight"), squadron=get(row,"squadron");
    const exact=active.filter(p=>personId ? p.personId===personId : names(p).some(n=>key(n)===key(cadet)));
    const abbreviated=!personId && !!cadet && !exact.length;
    const matches=abbreviated ? active.filter(p=>[p.lastName,p.firstName.slice(0,1)+" "+p.lastName]
      .some(n=>shortName(n)===shortName(cadet))) : exact;
    const person=matches.length===1 ? matches[0] : null;
    const parent=squadrons.find(s=>byLabel(squadron,s,"squadronId","Squadron"));
    const expanded=flightLabel(label);
    const candidateFlights=flights.filter(f=>(!label || byLabel(expanded,f,"flightId","Flight")) && (!squadron || f.squadronId===parent?.squadronId));
    const flight=(label || squadron) && candidateFlights.length===1 ? candidateFlights[0] : null;
    const role=get(row,"role").split(";").map(t=>{
      const duty=t.trim();
      if(!flight) return duty;
      if(/^(flight commander|flt\/cc)$/i.test(duty)) return flight.label+" Flight Commander";
      if(/^(deputy flight commander|flight deputy commander|flt\/cd)$/i.test(duty)) return flight.label+" Deputy Flight Commander";
      return duty;
    }).join("; ");
    const error=!person ? (matches.length ? "Ambiguous cadet name" : "Active cadet not found")
      : personId && cadet && !corrections[i+1] && !names(person).some(n=>key(n)===key(cadet)) ? "ID and name disagree"
      : squadron && !parent ? "Squadron not found"
      : (label || squadron) && !flight ? (candidateFlights.length ? "Choose a specific Flight" : "Flight not found in the specified Squadron")
      : /[\x00-\x1f\x7f]/.test(role) ? "Remove line breaks from the duty title"
      : role.length>240 ? "Appointment exceeds 240 characters"
      : !flight && !role ? "No assignment in this row" : "";
    return {number:i+1,abbreviated:abbreviated && !!person,sourceName:cadet||personId,cadet:person ? names(person)[0] : cadet || personId,personId:person?.personId,
      flight:flight?.label || label,squadron:squadron || squadrons.find(s=>s.squadronId===flight?.squadronId)?.label,role,error,
      changes:{...(flight ? {flightId:flight.flightId} : {}),...(role ? {role} : {})}};
  });
  const groups=new Map();
  for (const row of rows) {
    if (!row.personId) continue;
    if (!groups.has(row.personId)) groups.set(row.personId,[]);
    groups.get(row.personId).push(row);
  }
  for (const group of groups.values()) {
    const flightIds=[...new Set(group.map(row=>row.changes.flightId).filter(Boolean))];
    const roles=[...new Set(group.flatMap(row=>row.role.split(";").map(title=>title.trim()).filter(Boolean)))].join("; ");
    const conflict=flightIds.length>1 ? "Conflicting Flights for this cadet"
      : roles.length>240 ? "Combined appointments exceed 240 characters" : "";
    for (const row of group) {
      row.error ||= conflict;
      row.changes={...(flightIds.length===1 ? {flightId:flightIds[0]} : {}),...(roles ? {role:roles} : {})};
    }
  }
  return rows;
}
