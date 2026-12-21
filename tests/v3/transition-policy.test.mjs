import assert from 'node:assert/strict';
import test from 'node:test';
import {TRANSITION_POLICY,parseTransitionPlan,prepareTransition,suggestAcademicProgression,semesterAsYear} from '../../.build/v3/packages/domain/src/transitions.js';
const profile=()=>({lastName:'Example',firstName:'Cadet',asYear:'AS300',rank:'C/2d Lt',role:'Flight Commander',university:'Notre Dame',email:'cadet@example.invalid',phone:'',dorm:'',cipBroadArea:'14 - Engineering',cipCode:'14.0901',afsc:'',homeTown:'',homeState:'',classYear:'2030',dateOfBirth:'2000-01-02',flightPathStatus:'Active 3/4',photoLink:''});
const plan=()=>({transitionId:'next-term',kind:'academic-year',sourceTermId:'current',targetTerm:{termId:'next',label:'Next Fall',sortOrder:2},policyVersion:'explicit-term-review-v2',reviewReason:'Reviewed fictional roster and training schedule',people:[{personId:'person',expectedVersion:1,asYear:'AS400',rank:'C/2d Lt',role:'Flight Commander',flightId:'alpha',flightPathStatus:'Active 3/4'}],schedule:{firstSunday:'2026-08-23',firstTrainingWeek:1,weeks:2,mando:{weekday:4,hour:6,minute:30,durationMinutes:60},llab:{weekday:2,hour:15,minute:30,durationMinutes:120}}});
test('transition policy preserves inactive and AS400 records; validates calendar, explicit scope and schedule',()=>{
 assert.equal(TRANSITION_POLICY,'explicit-term-review-v2');assert.throws(()=>parseTransitionPlan({...plan(),policyVersion:'explicit-term-review-v1'}));
 const p={...profile(),personId:'person',version:1,active:true,flightId:'alpha'};
 assert.equal(suggestAcademicProgression(p).asYear,'AS400');assert.equal(suggestAcademicProgression({...p,asYear:'AS400'}).asYear,'AS400');
 assert.equal(suggestAcademicProgression({...p,asYear:'AS100',flightPathStatus:'Dropped'}).asYear,'AS100');
 for(const change of [p=>p.schedule.firstSunday='2026-02-30',p=>p.schedule.firstSunday='2026-08-24',p=>p.schedule.mando.hour=25,p=>p.people[0].flightId=null,p=>p.people.push({...p.people[0]}),p=>p.policyVersion='automatic']){const bad=plan();change(bad);assert.throws(()=>parseTransitionPlan(bad));}
 const valid=parseTransitionPlan(plan());const snapshot={people:[p],terms:[{termId:'current',label:'Current',sortOrder:1,isCurrent:true}],diagnostics:[],flights:[{flightId:'alpha',label:'Alpha',squadronId:'blue'}]};
 const result=prepareTransition(valid,snapshot);assert.equal(result.events.length,6);assert.equal(result.events[0].startAt,'2026-08-27T10:30:00.000Z');assert.equal(result.people[0].role,'Flight Commander');
 const dst=plan();dst.schedule.firstSunday='2026-11-01';dst.schedule.mando={weekday:0,hour:1,minute:30,durationMinutes:60};assert.throws(()=>prepareTransition(parseTransitionPlan(dst),snapshot),/ambiguous/);
});

test('semester cohort suggestions follow term direction and hold special classifications',()=>{
 const years=['AS100','AS150','AS200','AS250','AS300','AS400','AS500','AS700','AS800','AS900','AF Civ'];
 for(const [direction,firstFive] of [
   ['fall-spring',['AS100','AS100','AS200','AS200','AS300']],
   ['spring-fall',['AS200','AS200','AS300','AS300','AS400']],
   ['hold',years.slice(0,5)]
 ]) assert.deepEqual(years.map(year=>semesterAsYear(year,direction)),[...firstFive,...years.slice(5)]);
});

test('semester display names and exclusions keep catalog IDs, validate conflicts and limit event scopes',()=>{
 const draft=plan();
 draft.kind='semester';
 draft.flightPlan={flights:[{id:'bravo',label:'Falcon',omit:true}],squadrons:[{id:'blue',label:'Sky'}]};
 const snapshot={people:[{...profile(),personId:'person',version:1,active:true,flightId:'alpha'}],terms:[{termId:'current',sortOrder:1,isCurrent:true}],
   diagnostics:[],squadrons:[{squadronId:'blue',label:'Blue'}],flights:['alpha','bravo'].map(flightId=>({flightId,label:flightId,squadronId:'blue'}))};
 const valid=parseTransitionPlan(draft);
 assert.deepEqual(valid.flightPlan,draft.flightPlan);
 assert.deepEqual(prepareTransition(valid,snapshot).events[0].flightIds,['alpha']);
 for (const patch of [{id:'absent'},{label:'ALPHA'},{id:'alpha'}]) {
   const bad=structuredClone(draft);
   Object.assign(bad.flightPlan.flights[0],patch);
   assert.throws(()=>prepareTransition(parseTransitionPlan(bad),snapshot));
 }
 assert.throws(()=>parseTransitionPlan({...draft,kind:'academic-year'}));
});
