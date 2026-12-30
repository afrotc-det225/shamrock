const sampleCodes=["3.1","3.5","4.4"];
export const samplePlan=()=>Object.fromEntries(sampleCodes.map(code=>[code,{BC:"planned"}]));

export function samplePeople(roster) {
  return [["Quinn","Brooks","Alpha"],["Logan","Chen","Bravo"]].map(([firstName,lastName,flight],i)=>({
    personId:"demo-"+lastName,firstName,lastName,flight,flightId:roster.find(p=>p.flight===flight)?.flightId || "demo-"+flight,
    asYear:i ? "AS200" : "AS100",eligible:false,
  }));
}

// Never clone the whole board. In particular, there are no live comments,
// draft decryption keys, submission grants or Drive settings in this copy.
export function practiceBoard(directory,weeks,me,now=Date.now()) {
  const people=directory.map(({personId,firstName,lastName,flight,flightId,asYear,eligible})=>
    ({personId,firstName,lastName,flight,flightId,asYear,eligible}));
  let operator=people.find(p=>p.personId===me) || people.find(p=>p.eligible);
  if(!operator) {
    operator={personId:"demo-evaluator",firstName:"Sam",lastName:"Sample",flight:"Bravo",
      flightId:people.find(p=>p.flight==="Bravo")?.flightId || "demo-Bravo",asYear:"AS300",eligible:true};
    people.push(operator);
  }
  if(people.length===1) people.push(...samplePeople(people));
  const labs=weeks.map(({eventId,label,week,startAt,eventVersion,version,confirmed,evaluators,roles,groups,opportunities})=>
    structuredClone({eventId,label,week,startAt,eventVersion,version,confirmed,evaluators,roles,groups,opportunities}));
  const practice=()=>({eventId:"demo-llab",label:"Practice LLAB",startAt:new Date(now).toISOString(),
    eventVersion:1,version:1,confirmed:true,evaluators:[],roles:{},groups:[],opportunities:samplePlan()});
  const roster=new Set(people.map(p=>p.personId));
  const eligible=new Set(people.filter(p=>p.eligible || p===operator).map(p=>p.personId));
  const staffed=lab=>lab.groups.find(g=>g.evaluators.some(id=>eligible.has(id)) && g.cadets.some(id=>roster.has(id)));
  const planned=lab=>Object.keys(lab.opportunities).length>0;
  const nearest=[...labs].sort((a,b)=>Math.abs(Date.parse(a.startAt)-now)-Math.abs(Date.parse(b.startAt)-now));
  // Prefer a complete assignment over an empty week, even if the latter is closer.
  const real=nearest.find(l=>staffed(l) && planned(l)) || nearest.find(staffed);
  const free=lab=>!lab.groups.length && [...eligible].some(id=>!lab.roles[id]);
  let lab=real || nearest.find(l=>free(l) && planned(l)) || nearest.find(free);
  if(!lab) {lab=practice();labs.push(lab);}
  if(!planned(lab)) lab.opportunities=samplePlan();
  let evaluator=staffed(lab)?.evaluators.find(id=>eligible.has(id));
  if(!evaluator) {
    // Never overwrite an existing group, double-book a role or change Directory membership.
    const available=id=>eligible.has(id) && !lab.roles[id];
    evaluator=lab.evaluators.find(available) || (available(operator.personId) ? operator.personId : [...eligible].find(available));
    const pool=people.filter(p=>p.personId!==evaluator && !lab.evaluators.includes(p.personId) && !lab.roles[p.personId]);
    const priority=p=>(p.eligible ? 2 : 0)+(p.flightId ? 0 : 1);
    const candidates=pool.sort((a,b)=>priority(a)-priority(b));
    const alternate=lab.evaluators.find(id=>id!==evaluator && available(id)) ||
      candidates.find(p=>p.eligible)?.personId;
    const leaders=[evaluator];
    if(alternate && candidates.filter(p=>p.personId!==alternate).length>=4) leaders.push(alternate);
    const cadets=candidates.filter(p=>!leaders.includes(p.personId)).slice(0,6*leaders.length);
    lab.evaluators=[...new Set([...lab.evaluators,...leaders])];
    if(cadets.length) lab.groups=leaders.map((id,i)=>({
      label:leaders.length===1 ? "Practice group" : "Practice group "+(i+1),
      cadets:cadets.filter((_,j)=>j%leaders.length===i).map(p=>p.personId),evaluators:[id],
    }));
  }
  return {people,labs,evaluator,event:lab.eventId,operator:operator.personId};
}
