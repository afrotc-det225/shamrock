import {flightLabel} from "./semester-import.mjs";
import {evaluationOffices,normalizePositionTitle as key} from "./wing-organization.js";

const tidy=value=>String(value??"").trim().replace(/\s+/g," ");
const lines=value=>value.split(/[\n;]+|,\s*(?=C\/)/).map(tidy).filter(Boolean);
const vacant=value=>/^(?:tbd|tba|vacant|unassigned|n\/a|[-–—]*)$/i.test(tidy(value));
const symbol=value=>tidy(value).toUpperCase().replace(/^225\s*/,"").replace(/\s+/g,"");
const stripRank=value=>tidy(value).replace(/^C\/(?:[1-4]C|Col|Lt Col|Maj|Capt|[12]\w* Lt)\s+/i,"");
const unique=items=>items.length===1 ? items[0] : null;
const titleKey=title=>key(title).replace(/^(chief|deputy) of /,"$1 ")
  .replace(/^deputy chief (?:of )?(?=(?:operations group|og) evaluat)/,"deputy ")
  .replace(/^(chief|deputy) (?:operations group|og) evaluat(?:ors?|ions?)$/,"$1 operations group evaluations")
  .replace(/\b(?:pt|physical training) operations\b/,"fitness operations")
  .replace(/\btf\b/g,"task force")
  .replace(/^field (?:evaluation )?training task force(?: commander)?$/,"field evaluation training task force");
const flightSymbol=code=>symbol(code).match(/^(?:[A-Z]+SQ\/)?(DO[A-H](?:[A-Z]|\/C[CD])?)$/)?.[1];
const sameSymbol=(a,b)=>symbol(a)===symbol(b) || flightSymbol(a)===symbol(b) || flightSymbol(b)===symbol(a);
const embeddedSymbol=/\s*\(((?:225\s*)?(?:(?:CW|OG|OGV|MSS|\w+ (?:Sq|TF))\s*\/\s*\w+|OGVD?|DO[A-H][A-Z]?))\)\.?$/i;
const isDeputy=p=>/\bdeputy\b/i.test(p.title);

// Compare offices independently of where "Deputy" appears in a title.
// Only use this key to pair positions, never to combine their occupants.
function officeKey(title) {
  return titleKey(title).replace(/\b(?:deputy|commander|chief|senior|cadet)\b/g," ")
    .replace(/\s+/g," ").trim().replace(/^of /,"")
    .replace(/^(?:(?:operations(?: group)?|og) )?evaluat(?:ors?|ions?)$/,"operations group evaluations");
}

function principalOf(deputy,rows) {
  const offices=rows.filter(p=>!isDeputy(p));
  const name=officeKey(deputy.title);
  const byName=name && unique(offices.filter(p=>officeKey(p.title)===name));
  return byName || (deputy.code && unique(offices.filter(p=>sameSymbol(p.code,deputy.code))));
}

function evaluationOffice(title,code) {
  const name=titleKey(title);
  const named=Object.values(evaluationOffices).find(slot=>titleKey(slot.title)===name);
  if(named) return named;
  if(!/^(?:OG\/)?OGVD?$/.test(symbol(code))) return null;
  if(/^(?:deputy|deputy evaluator|ogv deputy|ogvd)$/.test(name)) return evaluationOffices.deputy;
  if(/^(?:chief|ogv chief|ogv)$/.test(name)) return evaluationOffices.chief;
  return null;
}

// Charts sometimes put the symbol in the title. Only split recognizable
// office symbols, leaving ordinary parenthetical text in the duty title.
function officeFields(row) {
  const notes=[...(row.notes||[])];
  let title=tidy(row.title), code=tidy(row.code);
  const inline=title.match(embeddedSymbol);
  if(inline) {
    title=title.slice(0,inline.index).trim();
    if(!code) code=inline[1];
    else if(!sameSymbol(code,inline[1])) notes.push("Duty title lists "+inline[1]+".");
  }
  // Some tables reuse the chief's symbol for both seats. Distinguish
  // them before de-duplicating repeated sections or matching a diagram.
  const evaluation=evaluationOffice(title,code);
  if(evaluation) {
    title=evaluation.title;
    if(!code || /^(?:OG\/)?OGVD?$/.test(symbol(code))) {
      if(code && symbol(code)!==symbol(evaluation.code)) notes.push("Source lists "+code+". Check "+evaluation.code+".");
      code=evaluation.code;
    }
  }
  if(/^deputy(?: commander)?$/i.test(title) && row.reportsTo) {
    const principal=tidy(row.reportsTo);
    title=/\b(?:flight|flt)$/i.test(principal) ? principal+" Deputy" : "Deputy "+principal;
  }
  title=title.replace(/^Deputy (\w+) (Flight|Flt) Commander$/i,"$1 Deputy Flight Commander");
  const short=flightSymbol(code), named=flightOf(title), coded=short && flightLabel(short[2]);
  if(named && coded && key(named)!==key(coded)) notes.push("Office symbol indicates "+coded+" Flight. Check the Flight.");
  const supervisor=/^(?:Flight|Flt)\b/i.test(title) && flightOf(row.reportsTo||"");
  const flight=named || coded || supervisor;
  if(flight) {
    const duty=named ? title.replace(/^\w+\s+(?=(?:Deputy\s+)?(?:Flight|Flt)\b)/i,"") : title;
    const expanded=duty.replace(/\bFlt\b/i,"Flight");
    title=flight+(/^(?:Deputy )?Flight\b/i.test(expanded)?" ":" Flight ")+expanded;
    if(/^Flight$/i.test(expanded)) title+=" Commander";
  }
  return {...row,title,code,notes:[...new Set(notes)],original:row.original??row.title};
}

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
    if (Math.min(title,name)>=0 && (code>=0 || rows.slice(1).some(r=>embeddedSymbol.test(tidy(r[title])))))
      columns={title,code,name,rank:header.indexOf("rank")};
    else if (!columns || rows[0]?.length!==1 || !rows.slice(1).some(r=>r.length===4 && /^(C\/|TBD)/i.test(tidy(r[columns.rank])))) {
      columns=null;
      continue;
    }
    for (const row of rows.slice(title>=0 ? 1 : 0)) {
      if (row.length===1) {group=tidy(row[0]);continue;}
      const title=tidy(row[columns.title]), code=tidy(row[columns.code]);
      if (!title && !code && !tidy(row[columns.name])) continue;
      const names=lines(row[columns.name]??""), ranks=lines(row[columns.rank]??"");
      const codes=code.split(/,\s*(?:and\s+)?\/?|\s+and\s+(?=DO[A-H])/i);
      const grouped=codes.length>1;
      if(grouped && (names.length!==codes.length || codes.length>12))
        throw Error("Check the number of names and symbols in the grouped Flight officer table.");
      for (const [i,part] of codes.entries()) {
        const fields=officeFields({title,code:part});
        const ambiguous=grouped && (!flightSymbol(part) || codes.indexOf(part)!==codes.lastIndexOf(part));
        const id=titleKey(fields.title)+"|"+symbol(fields.code)+(ambiguous?"|"+i:"");
        const position=positions.get(id)??{...fields,group,occupants:[]};
        if(positions.has(id)) for(const note of fields.notes) if(!position.notes.includes(note)) position.notes.push(note);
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
    const match=tidy(paragraph).match(/^\d+(?:\.\d+){2}\.?\s+(.{1,120}?)\s*\(([^)]+)\)\.?\s+([^.]{0,220}?)\breports? (?:directly )?to (?:the )?([^.]{1,180})\./i);
    if (match) {
      const symbols=match[2].split(/,\s*(?:and )?|\s+and\s+/i).map(tidy);
      // Older OPLANs omit some Flight codes from the heading but explicitly
      // list them in the subject of the reporting sentence.
      const subject=/^Flight\b/i.test(match[1]) ? match[3].match(/\bDO[A-H][A-Z]\b/gi) || [] : [];
      const codes=[...new Set([...symbols,...subject].map(symbol))];
      const clauses=match[4].split(/;\s*/).map((part,index)=>{
        const clause=index ? part.match(/^(.+?)\s+reports? (?:directly )?to (?:the )?(.+)$/i) : null;
        const subject=clause ? clause[1] : match[3];
        const flights=subject.match(/\bDO[A-H]\b/gi);
        return {flights,reports:clause ? clause[2] : part};
      });
      if(clauses.length>1 && clauses.every(c=>c.flights)) {
        for(const clause of clauses) result.push({title:match[1],codes:clause.flights.map(symbol),code:"",reports:clause.reports});
      } else result.push({title:match[1],codes,code:codes.length===1 ? symbols[0] : "",reports:match[4]});
    }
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
  "MSS/CC":"Mission Support Squadron Commander","MSS/CD":"Mission Support Squadron Deputy Commander",
  "MSS/DC":"Mission Support Squadron Deputy Commander",
  "OGV/CC":evaluationOffices.chief.title,"OGV/CD":evaluationOffices.deputy.title,
}));
const slotsByTitle=new Map(Object.entries({
  "cadet wing commander":"wing","wing commander":"wing","deputy wing commander":"wing:deputy",
  "cadet wing deputy commander":"wing:deputy","operations group commander":"operations",
  "operations group deputy commander":"operations:deputy",
}));
function canonical(title,code) {
  const flight=flightOf(title);
  if (flight && /^\w+ (?:Deputy Flight Commander|Flight (?:Commander|Deputy(?: Commander)?))$/i.test(title))
    return flight+(/deputy/i.test(title)?" Deputy Flight Commander":" Flight Commander");
  const mapped=titlesBySymbol.get(symbol(code)), deputy=isDeputy({title});
  const office=officeKey(title);
  if(!flight && mapped && deputy===isDeputy({title:mapped}) &&
    (!office || office===officeKey(mapped) || /^(?:og|mss|ogv|cw)$/.test(office))) return mapped;
  if(deputy) {
    if(office==="wing") return "Deputy Wing Commander";
    if(office==="operations group") return "Operations Group Deputy Commander";
  }
  return title;
}
function matchOffice(row,table) {
  const flight=flightOf(row.title);
  const same=table.filter(t=>isDeputy(t)===isDeputy(row) && key(flightOf(t.title))===key(flight));
  const named=unique(same.filter(t=>titleKey(canonical(t.title,t.code))===titleKey(canonical(row.title,row.code))));
  const coded=row.code && unique(same.filter(t=>sameSymbol(t.code,row.code)));
  if(named || coded) return named || coded;
  const office=officeKey(canonical(row.title,row.code));
  const related=office && unique(same.filter(t=>officeKey(t.title)===office));
  if(related) return related;
  // When symbols disagree, reconcile only an unambiguous shared occupant.
  if(!row.code || /team members?$/i.test(row.title)) return null;
  return unique(same.filter(t=>t.occupants.some(o=>row.occupants.some(v=>sameName(v.name,o.name)))));
}

// A shared symbol is valid. Replace it only with direct evidence for this
// deputy, never by appending a suffix to every commander's symbol.
function reconcileSymbol(row,code,source,rows) {
  if(!code || sameSymbol(row.code,code)) return;
  if(!row.code) {row.code=code;return;}
  const chief=isDeputy(row) && principalOf(row,rows);
  const flightCommand=isDeputy(row) && flightOf(row.title) && /Deputy Flight Commander$/i.test(canonical(row.title,row.code));
  if((chief && sameSymbol(chief.code,row.code)) || (flightCommand && /^DO[A-H]$/.test(flightSymbol(row.code)))) {
    const primary=chief?.code || row.code;
    const base=symbol(primary), short=flightSymbol(code);
    const expanded=short && symbol(code)===short && flightSymbol(primary) ?
      primary.replace(/DO[A-H]$/i,short) : code;
    const compatible=sameSymbol(expanded,base+"D") ||
      sameSymbol(expanded,base+"/CD") ||
      (base.endsWith("/CC") && symbol(expanded)===base.slice(0,-2)+"CD") ||
      (source==="Duty description" && !flightOf(row.title) && base.includes("/") &&
        symbol(code).startsWith(base.split("/")[0]+"/"));
    if(compatible && !rows.some(r=>r!==row && sameSymbol(r.code,expanded))) {
      row.notes.push("Table lists "+row.code+". "+source+" identifies the deputy as "+expanded+".");
      row.code=expanded;
      return;
    }
  }
  row.notes.push(source+" lists "+code+". Check the office symbol.");
}

function reconcile(table,chart,flightChart) {
  const rows=table.map(p=>({...officeFields(p),source:"Table"}));
  const remaining=new Set(rows);
  for (const raw of chart) {
    const p=officeFields(raw);
    const t=matchOffice(p,[...remaining]);
    if (!t) {
      if(table.length) p.notes.push("Only in the diagram. Check this position.");
      rows.push({...p,chart:raw,source:"Chart"});
      continue;
    }
    remaining.delete(t);
    t.chart=raw;
    t.source="Table + chart";
    t.notes.push(...p.notes.filter(note=>!t.notes.includes(note)));
    reconcileSymbol(t,p.code,"Diagram",rows);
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
  for (const raw of flightChart) {
    const p=officeFields(raw);
    const short=symbol(p.code).match(/DO[A-H](?:[A-Z]|\/CC)$/)?.[0];
    const exact=short && unique(rows.filter(t=>isDeputy(t)===isDeputy(p) && symbol(t.code).endsWith(short)));
    const surname=unique([...remaining].filter(t=>flightOf(t.title) && isDeputy(t)===isDeputy(p) &&
      t.occupants.some(o=>p.occupants.some(v=>nameKey(v.name).endsWith(" "+nameKey(o.name))))));
    const t=exact || surname || matchOffice(p,rows);
    if (!t) {
      rows.push({...p,chart:raw,source:"Flight chart",notes:[...p.notes,"Only in the Flight diagram. Check this position."]});
      continue;
    }
    if (!remaining.has(t)) {
      if(isDeputy(t)) reconcileSymbol(t,p.code,"Flight diagram",rows);
      continue;
    }
    remaining.delete(t);
    t.source="Table + Flight chart";
    t.chart=raw;
    if(isDeputy(t)) reconcileSymbol(t,p.code,"Flight diagram",rows);
    else if (short && !symbol(t.code).endsWith(short) && surname===t && t.notes.length) {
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
  // Resolve missing symbols before looking up any supervisors. A shared
  // heading listing several Flights cannot identify an individual office.
  for(const row of rows) {
    const duty=unique(duties.filter(d=>titleKey(d.title)===titleKey(row.title))) ||
      (isDeputy(row) && officeKey(row.title) && unique(duties.filter(d=>isDeputy(d) && officeKey(d.title)===officeKey(row.title))));
    const code=duty?.code;
    if(!code) continue;
    if(!row.code) Object.assign(row,officeFields({...row,code}));
    else reconcileSymbol(row,code,"Duty description",rows);
  }
  const jobs=rows.map((p,i)=>{
    let title=canonical(p.title,p.code);
    const flight=flightOf(title);
    const f=flight && snapshot.flights.find(f=>key(f.label)===key(flight));
    const sq=snapshot.squadrons.find(s=>[s.label+" Squadron",s.label+" Squadron Commander",
      s.label+" Deputy Squadron Commander",s.label+" Squadron Deputy Commander","Deputy "+s.label+" Squadron Commander"]
      .some(option=>key(option)===key(title)));
    if(sq) title=sq.label+(isDeputy(p)?" Deputy":"")+" Squadron Commander";
    const builtin=slotsByTitle.get(key(title)) || (sq && sq.squadronId+(isDeputy(p)?":deputy":"")) ||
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
    return {...p,title,id:builtin||"job:oplan-"+i,fixed:!!builtin,flight,flightId:f?.flightId,
      seats,notes,parentId:"",skip:false};
  });
  const byCode=code=>{
    const matches=jobs.filter(j=>j.code && sameSymbol(j.code,code));
    return unique(matches) || unique(matches.filter(j=>!isDeputy(j)));
  };
  for (const j of jobs) {
    if (j.id==="wing") continue;
    const code=symbol(j.code);
    const principal=isDeputy(j) && principalOf(j,jobs);
    // The duty section abbreviates e.g. Blue Sq/DOAU to DOAU.
    const duty=unique(duties.filter(d=>d.codes.some(c=>sameSymbol(code,c)) &&
      isDeputy(d)===isDeputy(j))) ||
      unique(duties.filter(d=>titleKey(d.title)===titleKey(j.title))) ||
      (j.fixed && j.flight && principal && unique(duties.filter(d=>isDeputy(d) &&
        d.codes.some(c=>sameSymbol(principal.code,c)))));
    const diagram=unique(jobs.filter(p=>p.chart && titleKey(p.chart.title)===titleKey(j.chart?.reportsTo)));
    const supervisors=duty ? duty.reports.split(/,\s*(?:and )?|\s+and\s+/i)
      .map(line=>byCode(line.replace(/^the /i,""))).filter(p=>p && p!==j) : [];
    // For a joint reporting line prefer the most specific office. The
    // original text, including any secondary supervisor, stays in the editor.
    const written=supervisors.find(p=>p===diagram) || supervisors.at(-1);
    if (duty && !written && !principal && !j.fixed) j.notes.push("Check the reporting line in the duty description.");
    const flight=snapshot.flights.find(f=>f.flightId===j.flightId);
    const parent=snapshot.squadrons.find(s=>s.squadronId===flight?.squadronId);
    const sq=j.code.match(/(?:^|\s)(\w+) Sq\//i)?.[1];
    if (j.flight && (!flight || (sq && key(parent?.label)!==key(sq))))
      j.notes.push("Check the Flight and Squadron against the catalog.");
    if (duty) j.duty=duty.reports;
    if (!flight && written && diagram && written!==diagram) j.notes.push("Diagram reports to "+diagram.title+".");
    const prefix=jobs.filter(k=>k!==j && !isDeputy(k) && symbol(k.code) && code.startsWith(symbol(k.code)))
      .sort((a,b)=>b.code.length-a.code.length)[0];
    const commander=code.includes("/") && byCode(code.split("/")[0]+"/CC");
    const section=jobs.find(k=>k.group && k.group===j.group && k!==j && /(?:squadron commander|group commander)$/i.test(k.title));
    if (j.fixed && diagram && flight && !isDeputy(j) && diagram.id!==parent?.squadronId)
      j.notes.push("The catalog determines this Flight’s Squadron. Diagram reports to "+diagram.title+".");
    if (j.id.endsWith(":deputy")) j.parentId=j.id.slice(0,-7);
    else if(j.id==="operations") j.parentId="wing";
    else if(j.fixed) j.parentId=parent?.squadronId || "operations";
    // Functional instructions to report to a staff section remain in
    // j.duty. The catalog supplies a Flight node even without a commander.
    else if(flight) j.parentId=flight.flightId;
    else j.parentId=(principal || written || diagram || prefix || (commander!==j && commander) || section)?.id ||
      (code.startsWith("OG/")?"operations":"wing");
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
