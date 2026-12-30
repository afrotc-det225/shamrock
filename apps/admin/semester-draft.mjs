// Project the editor onto shareable fields before sending anything to the server.
// The same projection validates each write. Never persist uploads, contact lists,
// document text, image data, proposal commands or a previous admin's approval.
const fields=["personId","cadet","firstName","lastName","flight","squadron","role"];
const headers=["Cadet ID","Name","First name","Last name","Flight","Squadron","Duty title"];
export const draftLimit=450000;
const invalid=()=>{throw Error("Check the draft fields before saving.");};
const text=(s,max=240)=>typeof s==="string" && s.length<=max && !s.includes("\0") ? s : invalid();
const id=s=>typeof s==="string" && /^[A-Za-z0-9][\w.:-]{0,143}$/.test(s) && !(s in Object.prototype) ? s : invalid();
const num=n=>Number.isSafeInteger(n) && n>=0 ? n : invalid();
const flag=b=>typeof b==="boolean" ? b : invalid();
const list=(a,max,fn)=>Array.isArray(a) && a.length<=max ? a.map(fn) : invalid();
const record=o=>o && typeof o==="object" && !Array.isArray(o) ? o : invalid();
const map=(o,fn)=>Object.fromEntries(Object.entries(record(o)).map(([key,v])=>[id(key),fn(v)]));
const pick=(o,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(record(o),k)).map(k=>[k,text(o[k])]));
const flight=v=>v===null ? null : id(v);
function job(j) {
  return {
    id:id(j.id), title:text(j.title), code:text(j.code), parentId:j.parentId ? id(j.parentId) : "",
    fixed:!!j.fixed, skip:!!j.skip, reviewed:!!j.reviewed,
    ...pick(j,["group","original","source","duty"]),
    ...(j.flightId ? {flightId:id(j.flightId)} : {}),
    ...(j.chart ? {chart:pick(j.chart,["title","code","reportsTo"])} : {}),
    notes:list(j.notes,48,n=>text(n,1024)),
    seats:list(j.seats,160,s=>({name:text(s.name),rank:text(s.rank),
      personId:["",":vacant"].includes(s.personId) ? s.personId : id(s.personId),
      ...(s.candidateId ? {candidateId:id(s.candidateId)} : {})})),
  };
}
function reviewData(r) {
  const {moves,plan,commands,exclusions}=r.board;
  const choice=allowed=>value=>allowed.includes(value) ? value : invalid();
  const label=e=>({id:id(e.id),label:text(e.label,48)});
  return {
    term:r.term===null ? null : text(r.term), chartVersion:num(r.chartVersion),
    jobs:list(r.jobs,160,job), clearOld:flag(r.clearOld), flightsFirst:flag(r.flightsFirst),
    rows:list(r.rows,2000,row=>Array.isArray(row) && row.length===fields.length ? row.map(cell=>text(cell,500)) : invalid()),
    corrections:map(r.corrections,id),
    board:{moves:map(moves,flight),
      ...(commands===undefined ? {} : {commands:map(commands,c=>c===null ? null :
        {flightId:id(c.flightId),slot:choice(["commander","deputy"])(c.slot)})}),
      ...(exclusions===undefined ? {} : {exclusions:map(exclusions,choice(["Abroad","Inactive","Other",null]))}),
      plan:{
      flights:list(plan.flights,50,f=>({...label(f),omit:flag(f.omit)})),
      squadrons:list(plan.squadrons,20,label),
    }},
  };
}
export function validateDraft(input) {
  const meeting=m=>({weekday:num(m.weekday),hour:num(m.hour),minute:num(m.minute),durationMinutes:num(m.durationMinutes)});
  const {title,first,firstTrainingWeek,weeks,schedule,changes,groupRules,review}=record(input);
  if(firstTrainingWeek!==undefined && firstTrainingWeek!=="" &&
    (!Number.isInteger(firstTrainingWeek) || firstTrainingWeek<1 || firstTrainingWeek>99)) invalid();
  const result={title:text(title,120),first:text(first,10),weeks:text(weeks,4),
    ...(firstTrainingWeek===undefined ? {} : {firstTrainingWeek}),
    schedule:{mando:meeting(schedule.mando),llab:meeting(schedule.llab)},
    changes:map(changes,c=>({...pick(c,["asYear","rank","role","flightPathStatus"]),
      ...(Object.hasOwn(c,"flightId") ? {flightId:flight(c.flightId)} : {})})),
    groupRules:map(groupRules,group=>Object.fromEntries(Object.entries(record(group)).map(([year,v])=>
      [year==="AF Civ"?year:id(year),text(v,32)]))),
    review:review===null ? null : reviewData(review)};
  if(result.review && (result.review.term!==null)!==!!result.review.jobs.length) invalid();
  return result;
}
export function makeDraft(form,review,flightsFirst=false) {
  const draft=validateDraft({...form,weeks:String(form.weeks),review:review ? {
    term:review.doc ? review.doc.term || "" : null,chartVersion:review.settings?.version ?? 0,
    jobs:review.jobs, clearOld:review.clearOld, flightsFirst,
    rows:review.file?.data.map(row=>fields.map(field=>row[review.mapping[field]] ?? "")) || [],
    corrections:review.corrections, board:review.board,
  } : null});
  if(new TextEncoder().encode(JSON.stringify(draft)).length>draftLimit-512)
    throw Error("This draft is too large. Reduce the spreadsheet to assignment rows.");
  return draft;
}
export function reopenReview(r,settings) {
  if(!r) return null;
  const mapping=Object.fromEntries(fields.map((key,i)=>[key,i]));
  return {jobs:r.jobs,board:r.board,clearOld:r.clearOld,corrections:r.corrections,mapping,flightsFirst:r.flightsFirst,
    doc:r.term===null ? null : {term:r.term,filename:"Saved OPLAN positions",saved:true},
    settings:r.term===null ? null : settings, useChart:false,
    file:r.rows.length ? {headers,data:r.rows,filename:"Saved Flight assignments"} : null};
}
