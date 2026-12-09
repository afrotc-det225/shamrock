import {parseDelimited} from "../../../packages/domain/src/delimited-text.mjs";

const key = value => String(value ?? "").trim().toLowerCase().replace(/\s+/g," ");
const header = value => key(value).replace(/[^a-z0-9]/g,"");
export const importFields = {
  personId: ["personid","cadetid"],
  cadet: ["cadet","name","fullname","assignedto","assignee","person","cadetname"],
  firstName: ["firstname","givenname"],
  lastName: ["lastname","surname","familyname"],
  flight: ["flight","flightname","flightid","newflight","targetflight"],
  squadron: ["squadron","squadronname","squadronid","newsquadron"],
  role: ["role","job","position","title","appointment","duty","dutytitle"],
};

export function readSemesterFile(text, tsv = false) {
  const rows=parseDelimited(text,tsv ? "\t" : ",").filter(row=>row.some(cell=>cell.trim()));
  const [headers,...data]=rows;
  if (!headers || headers.length<2 || !data.length || data.length>2000)
    throw Error("Use a CSV or TSV with a header and up to 2,000 assignment rows.");
  if(data.some(row=>row.length!==headers.length))
    throw Error("One or more rows has a different number of cells than the header.");
  const mapping=Object.fromEntries(Object.entries(importFields).map(([field,aliases])=>
    [field,headers.findIndex(h=>aliases.includes(header(h)))]));
  return {headers,data,mapping};
}

export function previewSemesterRows(file, mapping, {people,flights,squadrons=[]}) {
  const get=(row,field)=>row[mapping[field]]?.trim() || "";
  const byLabel=(label,value,id,echelon)=>[value[id],value.label,echelon ? value.label+" "+echelon : ""]
    .some(option=>option && key(option)===key(label));
  const names=person=>[person.firstName+" "+person.lastName,person.lastName+", "+person.firstName];
  const rows=file.data.map((row,i)=>{
    const personId=get(row,"personId"), first=get(row,"firstName"), last=get(row,"lastName");
    const cadet=get(row,"cadet") || [first,last].filter(Boolean).join(" ");
    const label=get(row,"flight"), squadron=get(row,"squadron"), role=get(row,"role");
    const matches=people.filter(p=>!["Inactive","Dropped","Commissioned"].includes(p.flightPathStatus) &&
      (personId ? p.personId===personId : names(p).some(n=>key(n)===key(cadet))));
    const person=matches.length===1 ? matches[0] : null;
    const parent=squadrons.find(s=>byLabel(squadron,s,"squadronId","Squadron"));
    const candidateFlights=flights.filter(f=>(!label || byLabel(label,f,"flightId","Flight")) && (!squadron || f.squadronId===parent?.squadronId));
    const flight=(label || squadron) && candidateFlights.length===1 ? candidateFlights[0] : null;
    const error=!person ? (matches.length ? "Ambiguous cadet name" : "Active cadet not found")
      : squadron && !parent ? "Squadron not found"
      : (label || squadron) && !flight ? (candidateFlights.length ? "Choose a specific Flight" : "Flight not found in the specified Squadron")
      : role.length>240 ? "Appointment exceeds 240 characters"
      : !flight && !role ? "No assignment in this row" : "";
    return {number:i+1,cadet:person ? names(person)[0] : cadet || personId,personId:person?.personId,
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
