import {flightLabel} from "./semester-import.mjs";
import {normalizePositionTitle as key} from "./wing-organization.js";

const tidy=value=>String(value??"").trim().replace(/\s+/g," ");
const lines=value=>value.split(/[\n;]+|,\s*(?=C\/)/).map(tidy).filter(Boolean);
const vacant=value=>/^(?:tbd|tba|vacant|unassigned|n\/a|[-–—]*)$/i.test(tidy(value));
const symbol=value=>tidy(value).toUpperCase().replace(/^225\s+/,"").replace(/\s+/g,"");
const stripRank=value=>tidy(value).replace(/^C\/(?:[1-4]C|Col|Lt Col|Maj|Capt|[12]\w* Lt)\s+/i,"");
const unique=items=>items.length===1 ? items[0] : null;

// Some semesters repeat headings at page breaks, others continue the same
// four columns in a succession of separate tables with a merged section row.
export function positionTables(tables) {
  let columns, group="";
  const positions=new Map();
  for (const rows of tables) {
    const header=rows[0]?.map(key)??[];
    const title=header.findIndex(v=>/^(office title|duty title|position|title)/.test(v));
    const code=header.findIndex(v=>/^(office )?symbol$/.test(v));
    const name=header.findIndex(v=>/^(cadet )?name(s)?$/.test(v));
    if (Math.min(title,code,name)>=0) columns={title,code,name,rank:header.indexOf("rank")};
    else if (!columns || rows[0]?.length!==1 || !rows.slice(1).some(r=>r.length===4 && /^(C\/|TBD)/i.test(tidy(r[columns.rank])))) {
      columns=null;
      continue;
    }
    for (const row of rows.slice(title>=0 ? 1 : 0)) {
      if (row.length===1) {group=tidy(row[0]);continue;}
      const title=tidy(row[columns.title]), code=tidy(row[columns.code]);
      if (!title && !code && !tidy(row[columns.name])) continue;
      const names=lines(row[columns.name]??""), ranks=lines(row[columns.rank]??"");
      const codes=code.split(/,\s*\/?/);
      const grouped=codes.length>1;
      if(grouped && (names.length!==codes.length || codes.length>12))
        throw Error("Check the number of names and symbols in the grouped Flight officer table.");
      for (const [i,part] of codes.entries()) {
        const letter=grouped && part.match(/^DO([A-H])/i)?.[1];
        const duty=letter ? flightLabel(letter)+" Flight "+title : title;
        const ambiguous=grouped && (!letter || codes.indexOf(part)!==codes.lastIndexOf(part));
        const id=key(duty)+"|"+symbol(part)+(ambiguous?"|"+i:"");
        const position=positions.get(id)??{title:duty,code:part,group,occupants:[],notes:[]};
        if (ambiguous) position.notes.push("Repeated or unclear Flight symbol. Check the Flight and duty title.");
        for(const [j,raw] of names.entries()) {
          if ((grouped && j!==i) || vacant(raw)) continue;
          const name=stripRank(raw), rank=raw!==name ? raw.split(" ")[0] : ranks[j]||ranks[0]||"";
          const found=position.occupants.find(o=>nameKey(o.name)===nameKey(name));
          if (!found) position.occupants.push({name,rank:vacant(rank)?"":rank});
          else if(found.rank!==rank) position.notes.push("Repeated entry has a different rank.");
        }
        positions.set(id,position);
      }
    }
  }
  if (positions.size>160) throw Error("The OPLAN exceeds 160 positions.");
  return [...positions.values()];
}

const nameKey=s=>tidy(s).normalize("NFKD").replace(/\p{Mark}/gu,"").toLowerCase()
  .replace(/['’.-]/g,"").replace(/,\s*/g,",").replace(/^([^,]+),(.+)$/,"$2 $1");
const sameName=(a,b)=>{
  const x=nameKey(a),y=nameKey(b);
  if (x===y) return true;
  const initial=(short,long)=>short[1]===" " && long.startsWith(short[0]) && long.endsWith(short.slice(1));
  return initial(x,y)||initial(y,x);
};
export function activePeople(snapshot) {
  return snapshot.people.filter(p=>p.active!==false && !["Inactive","Dropped","Commissioned"].includes(p.flightPathStatus));
}
export function identify(source,people) {
  const full=people.filter(p=>sameName(source,p.firstName+" "+p.lastName));
  return unique(full)?.personId || "";
}

// Keep the literal text alongside a suggested primary supervisor. A sentence
// may specify more than one functional reporting line.
export function dutyLines(paragraphs) {
  const result=[];
  for (const paragraph of paragraphs) {
    const match=tidy(paragraph).match(/^\d+(?:\.\d+){2}\.?\s+(.{1,120}?)\s*\(([^)]+)\)\.?\s+[^.]{0,220}?\breports? (?:directly )?to (?:the )?([^.]{1,180})\./i);
    if (match) result.push({title:match[1],codes:match[2].split(/,\s*(?:and )?|\s+and\s+/i).map(symbol),reports:match[3]});
  }
  return result;
}

function flightOf(title) {
  const match=title.match(/^([A-Za-z]+)\s+(?:Deputy\s+)?(?:Flight|Flt)\b/i);
  return match && !/^(deputy|cadet)$/i.test(match[1]) ? flightLabel(match[1]) : "";
}
const titlesBySymbol=new Map(Object.entries({
  "CW/CC":"Cadet Wing Commander","CW/CD":"Deputy Wing Commander","CW/SGA":"Senior GMC Advisor",
  "CW/DGA":"Deputy GMC Advisor","OG/CC":"Operations Group Commander","OG/CD":"Operations Group Deputy Commander",
}));
const slotsByTitle=new Map(Object.entries({
  "cadet wing commander":"wing","wing commander":"wing","deputy wing commander":"wing:deputy",
  "cadet wing deputy commander":"wing:deputy","operations group commander":"operations",
  "operations group deputy commander":"operations:deputy",
}));
function canonical(title,code) {
  const flight=flightOf(title);
  if (flight && /(?:commander|deputy)$/i.test(title)) return flight+(/deputy/i.test(title)?" Deputy Flight Commander":" Flight Commander");
  return titlesBySymbol.get(symbol(code)) || title;
}
const isDeputy=p=>/\bdeputy\b/i.test(p.title);
function matchOffice(row,table) {
  const same=table.filter(t=>isDeputy(t)===isDeputy(row));
  const named=unique(same.filter(t=>key(canonical(t.title,t.code))===key(canonical(row.title,row.code))));
  const coded=row.code && unique(same.filter(t=>symbol(t.code)===symbol(row.code)));
  if(named || coded) return named || coded;
  // When symbols disagree, reconcile only an unambiguous shared occupant.
  if(!row.code || /team members?$/i.test(row.title)) return null;
  return unique(same.filter(t=>t.occupants.some(o=>row.occupants.some(v=>sameName(v.name,o.name)))));
}

function reconcile(table,chart,flightChart) {
  const rows=table.map(p=>({...p,notes:[...p.notes],source:"Table"}));
  const remaining=new Set(rows);
  for (const p of chart) {
    const t=matchOffice(p,[...remaining]);
    if (!t) {
      rows.push({...p,chart:p,source:"Chart",notes:table.length ? ["Only in the diagram. Check this position."] : []});
      continue;
    }
    remaining.delete(t);
    t.chart=p;
    t.source="Table + chart";
    if(p.code && symbol(t.code)!==symbol(p.code)) t.notes.push("Chart symbol: "+p.code);
    const agrees=p.occupants.length===t.occupants.length && t.occupants.every(o=>
      p.occupants.some(v=>sameName(v.name,o.name) && (!v.rank || !o.rank || key(v.rank)===key(o.rank))));
    if(!agrees) t.notes.push("Chart shows "+(p.occupants.map(o=>[o.rank,o.name].join(" ")).join(", ")||"a vacancy")+". Check against the table.");
    t.occupants=t.occupants.map(o=>{
      const other=unique(p.occupants.filter(v=>sameName(v.name,o.name)));
      return other ? {...o,fullName:other.name} : o;
    });
  }
  // A separate Flight diagram can repeat the Wing chart's commanders and
  // disambiguate grouped officer rows whose printed symbols are duplicated.
  for (const p of flightChart) {
    const short=symbol(p.code).match(/DO[A-H](?:[A-Z]|\/CC)$/)?.[0];
    const exact=short && unique(rows.filter(t=>symbol(t.code).endsWith(short)));
    const surname=unique([...remaining].filter(t=>flightOf(t.title) &&
      t.occupants.some(o=>p.occupants.some(v=>nameKey(v.name).endsWith(" "+nameKey(o.name))))));
    const t=exact || surname || matchOffice(p,rows);
    if (!t) {
      rows.push({...p,chart:p,source:"Flight chart",notes:["Only in the Flight diagram. Check this position."]});
      continue;
    }
    if (!remaining.has(t)) continue;
    remaining.delete(t);
    t.source="Table + Flight chart";
    t.chart=p;
    if (short && !symbol(t.code).endsWith(short) && surname===t && t.notes.length) {
      t.notes.push("Table lists "+t.code+". Confirm the correction from the Flight diagram.");
      t.title=t.title.replace(/^\w+ Flight/,flightLabel(short[2])+" Flight");
      t.code=short;
    }
    if (t===surname && t.occupants.length===1 && p.occupants.length===1)
      t.occupants=[{...t.occupants[0],fullName:p.occupants[0].name}];
    else if (t!==surname) t.notes.push("Flight diagram shows "+p.occupants.map(o=>o.name).join(", ")+". Check the table.");
  }
  if(chart.length) for(const t of remaining) if(t.occupants.length) t.notes.push("Only in the table. Check this position.");
  return rows;
}

export function draftOffices(doc,chart,snapshot,flightChart=[]) {
  const people=activePeople(snapshot), duties=dutyLines(doc.paragraphs||[]);
  const rows=reconcile(doc.positions,chart,flightChart);
  if (!rows.length || rows.length>160) throw Error("Check the OPLAN. A Wing chart needs 1 to 160 positions.");
  const jobs=rows.map((p,i)=>{
    const title=canonical(p.title,p.code);
    const flight=flightOf(title);
    const f=flight && snapshot.flights.find(f=>key(f.label)===key(flight));
    const sq=snapshot.squadrons.find(s=>key(title)===key(s.label+" Squadron Commander"));
    const builtin=slotsByTitle.get(key(title)) || sq?.squadronId ||
      (f && /flight commander$/i.test(title) ? f.flightId+(isDeputy(p)?":deputy":"") : "");
    const notes=[...p.notes];
    const seats=p.occupants.map(o=>{
      const fromTable=identify(o.name,people), fromChart=o.fullName && identify(o.fullName,people);
      if (fromTable || fromChart)
        return {...o,personId:fromTable && fromChart && fromTable!==fromChart ? "" : fromChart || fromTable};
      // An abbreviated source never resolves two cadets with the same surname.
      // Surface the original spelling alongside any suggested match for review.
      const suggestion=unique(people.filter(person=>nameKey(person.lastName)===nameKey(o.fullName || o.name)));
      if (suggestion) {
        notes.push("Check surname-only match for "+o.name+".");
        return {...o,personId:suggestion.personId};
      }
      const initial=nameKey(o.name).match(/^(\S) (.+)$/);
      const candidate=initial && unique(people.filter(person=>nameKey(person.lastName)===initial[2]));
      if (candidate && !nameKey(candidate.firstName).startsWith(initial[1])) {
        notes.push("The first initial for "+o.name+" differs from the Directory. Verify the cadet before selecting a match.");
        return {...o,personId:"",candidateId:candidate.personId};
      }
      return {...o,personId:""};
    });
    return {...p,title,original:p.title,id:builtin||"job:oplan-"+i,fixed:!!builtin,flight,flightId:f?.flightId,
      seats,notes,parentId:"",skip:false};
  });
  const byCode=code=>unique(jobs.filter(j=>symbol(j.code)===symbol(code) && !isDeputy(j)));
  for (const j of jobs) {
    if (j.id==="wing") continue;
    const code=symbol(j.code);
    // The duty section abbreviates e.g. Blue Sq/DOAU to DOAU.
    const short=j.flight && code.match(/SQ\/(DO[A-H][A-Z])$/)?.[1];
    const duty=unique(duties.filter(d=>(d.codes.includes(code) || (short && d.codes.includes(short))) &&
      isDeputy(d)===isDeputy(j))) ||
      unique(duties.filter(d=>key(d.title)===key(j.original)));
    const diagram=unique(jobs.filter(p=>p.chart && key(p.chart.title)===key(j.chart?.reportsTo)));
    const written=duty && byCode(duty.reports);
    if (duty && !written) j.notes.push("Check the reporting line in the duty description.");
    const flight=snapshot.flights.find(f=>f.flightId===j.flightId);
    const parent=snapshot.squadrons.find(s=>s.squadronId===flight?.squadronId);
    const sq=j.code.match(/(?:^|\s)(\w+) Sq\//i)?.[1];
    if (j.flight && (!flight || (sq && key(parent?.label)!==key(sq))))
      j.notes.push("Check the Flight and Squadron against the catalog.");
    if (duty) j.duty=duty.reports;
    if (written && diagram && written!==diagram) j.notes.push("Diagram reports to "+diagram.title+".");
    const prefix=jobs.filter(k=>k!==j && !isDeputy(k) && symbol(k.code) && code.startsWith(symbol(k.code)))
      .sort((a,b)=>b.code.length-a.code.length)[0];
    const section=jobs.find(k=>k.group && k.group===j.group && k!==j && /(?:squadron commander|group commander)$/i.test(k.title));
    if (j.fixed && diagram && flight && !isDeputy(j) && diagram.id!==parent?.squadronId)
      j.notes.push("The catalog determines this Flight’s Squadron. Diagram reports to "+diagram.title+".");
    if (j.id.endsWith(":deputy")) j.parentId=j.id.slice(0,-7);
    else if(j.id==="operations") j.parentId="wing";
    else if(j.fixed) j.parentId=parent?.squadronId || "operations";
    else j.parentId=(written || diagram || (flight && jobs.find(k=>k.id===flight.flightId)) ||
      prefix || section)?.id || (code.startsWith("OG/")?"operations":"wing");
    if (!j.fixed && written && isDeputy(j) && !isDeputy(written) && diagram && written!==diagram) j.parentId=diagram.id;
    if (j.parentId.endsWith(":deputy")) {
      j.notes.push("Reports through a deputy. Confirm the primary office.");
      j.parentId=j.parentId.slice(0,-7);
    }
    if (!j.fixed && !written && !diagram && !flight && !duty) j.notes.push("Confirm the suggested reporting line.");
  }
  return jobs;
}

// Build one proposed change per cadet. Source files, diagram text and
// unresolved identities never enter the reviewed transition payload.
export function mergeAssignments(snapshot,rows,jobs,settings,clearOld=false) {
  const people=activePeople(snapshot);
  const changes=new Map(), errors=new Map(), positions=[];
  const active=jobs.filter(j=>!j.skip);
  const labels=new Set();
  const cadreTitles=new Set(["commander","detachment commander","operations officer","ops officer","detachment operations officer"]);
  const issue=(job,message)=>errors.set(job,errors.get(job)||message);
  const known=new Set(["wing","operations",...snapshot.flights.map(f=>f.flightId),...snapshot.squadrons.map(s=>s.squadronId)]);
  for(const job of active) if(!job.id.endsWith(":deputy")) known.add(job.id);
  for(const row of rows) {
    if (row.error) issue(row,row.error);
    else changes.set(row.personId,{...row.changes});
  }
  const old=settings?.positions??[];
  // Preserve stand-alone cadre offices and their saved symbols.
  const cadre=new Set(["detachment","cadre-operations"]);
  for (let i=0;i<old.length;i++) for(const p of old)
    if(cadre.has(p.parentId)) cadre.add(p.id);
  for(const p of old) if(cadre.has(p.id)) positions.push(p);
  const official=new Map(active.map(j=>[j.id,j]));
  const occupied=new Set();
  for(const job of active) {
    const title=job.title.trim(), code=job.code.trim();
    if(!key(title) || title.length>120 || title.includes(";") || code.length>64 || /[\x00-\x1f\x7f]/.test(title+code))
      issue(job,"Check the duty title and symbol.");
    if (cadreTitles.has(key(title))) issue(job,"Use a distinct cadet duty title. Cadre positions are managed separately.");
    if (labels.has(key(title)) || occupied.has(job.id)) issue(job,"Duplicate position. Correct the title or skip the duplicate.");
    labels.add(key(title));occupied.add(job.id);
    if(job.id!=="wing" && !known.has(job.parentId)) issue(job,"Choose a reporting office.");
    const seen=new Set([job.id]);
    let cursor=job;
    while(cursor?.parentId) {
      if(seen.has(cursor.parentId)) {issue(job,"Reporting lines cannot form a loop.");break;}
      seen.add(cursor.parentId);
      cursor=official.get(cursor.parentId);
    }
    positions.push({id:job.id,title:job.fixed?"":title,code,parentId:job.fixed?"":job.parentId,...(job.id==="wing"?{semester:true}:{})});
    const flightLabel=flightOf(title);
    const flight=flightLabel && snapshot.flights.find(f=>key(f.label)===key(flightLabel));
    if(flightLabel && !flight) issue(job,"Flight missing from the catalog.");
    if (job.fixed && job.seats.filter(s=>s.personId!==":vacant").length>1)
      issue(job,"A command position can have only one occupant. Check the names.");
    const seenPeople=new Set();
    for(const seat of job.seats) {
      if(seat.personId===":vacant") continue;
      const p=people.find(p=>p.personId===seat.personId);
      if(!p) {issue(job,"Match each name or mark the seat vacant.");continue;}
      if (seenPeople.has(p.personId)) issue(job,"This cadet appears twice in this position.");
      seenPeople.add(p.personId);
      const change=changes.get(p.personId)??{};
      const rank=seat.rank.trim();
      if(rank && (rank.length>24 || /[\x00-\x1f\x7f]/.test(rank))) issue(job,"Check the rank.");
      if(rank && change.rank && change.rank!==rank) issue(job,"Ranks disagree. Confirm one rank for this cadet.");
      if(rank) change.rank=rank;
      if(flight && change.flightId && change.flightId!==flight.flightId)
        issue(job,"The assignment and duty title specify different Flights.");
      if(flight) change.flightId=flight.flightId;
      const roles=(change.role||"").split(";").map(tidy).filter(Boolean);
      if(!roles.some(r=>key(r)===key(title))) roles.push(title);
      change.role=roles.join("; ");
      if(change.role.length>240) issue(job,"Combined duty titles exceed 240 characters.");
      changes.set(p.personId,change);
    }
  }
  const outgoing=jobs.length?people.filter(p=>p.role && !changes.get(p.personId)?.role):[];
  if(clearOld) for(const p of outgoing) changes.set(p.personId,{...changes.get(p.personId),role:""});
  // Make removals explicit, including for spreadsheet rows without a Flight.
  const missing=people.filter(p=>!changes.get(p.personId)?.flightId);
  for (const p of missing) if(p.flightId)
    changes.set(p.personId,{...changes.get(p.personId),flightId:null});
  const problem=jobs.length && !occupied.has("wing") ? "Include a Cadet Wing Commander position, even if vacant." :
    positions.length>160 ? "Use no more than 160 positions." :
    jobs.length && !settings?.canEdit ? "Wing organization edit access is required." : "";
  return {errors,problem,missing,outgoing,assignments:Object.fromEntries(changes),
    organization:jobs.length ? {expectedVersion:settings?.version,positions} : undefined};
}
