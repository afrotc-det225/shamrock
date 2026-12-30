import assert from "node:assert/strict";
import test from "node:test";
import {balanceFlights,emptyPlan,planProblem,semesterCatalog,updatePlan,projectBoard,withoutCommand,flightCommands,flightDutyTitle} from "../src/flight-plan.mjs";
import {buildWingOrganization,wingJobs} from "../src/wing-organization.js";
import {mergeAssignments} from "../src/oplan.mjs";

const flights=["Alpha","Bravo","Charlie","Delta","Echo","Foxtrot","Abroad"].map(label=>({label,flightId:label.toLowerCase(),squadronId:"blue"}));
const people=Array.from({length:92},(_,i)=>({personId:"cadet-"+i,firstName:"Sample",lastName:"Test"+i,
  asYear:"AS"+((i%4+1)*100),active:i!==91,flightId:i<5?"alpha":i===90?"abroad":null}));
const roster={flights,people,squadrons:[{squadronId:"blue",label:"Blue"}],leadership:[]};

test("balance fills only unassigned active cadets and respects exclusions, imported seats and Abroad",()=>{
  const plan=updatePlan(emptyPlan,"flights","echo",{omit:true});
  const snapshot=semesterCatalog(roster,plan);
  const changes=balanceFlights(snapshot);
  assert.equal(Object.keys(changes).length,85);
  assert(!("cadet-91" in changes));
  assert(!("cadet-0" in changes));
  assert(!("cadet-90" in changes));
  for(const f of flights) {
    const count=people.filter(p=>(changes[p.personId]||p.flightId)===f.flightId).length;
    assert.equal(count,f.flightId==="abroad"?1:f.flightId==="echo"?0:18);
  }
  assert.deepEqual(balanceFlights(snapshot),changes);
  const withException=balanceFlights(snapshot,new Set(["cadet-10"]));
  assert.equal(Object.keys(withException).length,84);
  assert(!("cadet-10" in withException));
  assert.equal(people[10].flightId,null);
});

test("balance distributes AS years across equally sized Flights",()=>{
  const snapshot={...roster,people:people.slice(0,72).map(p=>({...p,flightId:null}))};
  const moves=balanceFlights(snapshot);
  for(const f of flights.slice(0,6)) for(const year of ["AS100","AS200","AS300","AS400"])
    assert.equal(snapshot.people.filter(p=>moves[p.personId]===f.flightId && p.asYear===year).length,3);
});

test("semester names render on the chart and preserve the original command mapping",()=>{
  let plan=updatePlan(emptyPlan,"squadrons","blue",{label:"Sky"});
  plan=updatePlan(plan,"flights","alpha",{label:"Aurora"});
  plan=updatePlan(plan,"flights","delta",{omit:true});
  const snapshot=semesterCatalog({...roster,people:[{...people[0],role:"Alpha Flight Commander"}]},plan);
  // Hosted semester reads carry no contact list.
  delete snapshot.leadership;
  const root=buildWingOrganization(snapshot).root;
  const squad=root.children[0].children[0].children.find(n=>n.id==="operations").children[0];
  assert.equal(squad.title,"Sky Squadron");
  assert.equal(squad.children.find(f=>f.id==='alpha').title,"Aurora Flight");
  assert.equal(wingJobs(root).find(j=>j.id==="alpha").people[0].personId,"cadet-0");
  assert(!wingJobs(root).some(j=>j.id==="delta"));
  assert(planProblem(roster,updatePlan(plan,"flights","bravo",{label:"aurora"})));
  assert.equal(flights[0].label,"Alpha");
});

test("missing Flights clear active assignments and preserve inactive records",()=>{
  const snapshot={...roster,people:[people[0],people[1],{...people[2],active:false}]};
  const partial=mergeAssignments(snapshot,[{personId:people[0].personId,changes:{flightId:"bravo"}}],[],null);
  assert.equal(partial.assignments["cadet-0"].flightId,"bravo");
  assert.deepEqual(partial.assignments["cadet-1"],{flightId:null});
  assert(!partial.assignments["cadet-2"]);
  assert.equal(mergeAssignments(snapshot,[],[],null).assignments["cadet-0"].flightId,null);
});

const project=changes=>({...roster,people:people.map(p=>({...p,flightId:null,...changes[p.personId]}))});
const review=(board,base={},locked=new Set())=>projectBoard(roster,base,{plan:emptyPlan,moves:{},...board},locked,{},project);
test("Flight commands attach to catalog identities, preserve other roles and appear on Leadership once",()=>{
  const plan=updatePlan(emptyPlan,"flights","alpha",{label:"Aurora"});
  const board={plan,moves:{"cadet-0":"alpha","cadet-1":"alpha"},
    commands:{"cadet-0":{flightId:"alpha",slot:"commander"},"cadet-1":{flightId:"alpha",slot:"deputy"}}};
  const base={"cadet-0":{role:"Staff",rank:"C/Maj"}};
  const result=review(board,base);
  assert.equal(result.problem,"");
  assert.deepEqual(result.assignments["cadet-0"],{flightId:"alpha",role:"Staff; Alpha Flight Commander",rank:"C/Maj"});
  assert.equal(result.assignments["cadet-1"].role,"Alpha Deputy Flight Commander");
  const chart=wingJobs(buildWingOrganization(result.roster).root);
  for(const key of ["alpha","alpha:deputy"])
    assert.deepEqual(chart.find(j=>j.id===key).people.map(p=>p.personId),result.seats.get(key).map(p=>p.personId));
  const omitted=updatePlan(plan,"flights","alpha",{omit:true});
  const removed=review({...board,plan:omitted},base);
  assert.equal(removed.seats.size,0);
  assert.equal(removed.assignments["cadet-0"].flightId,null);
  assert.equal(review({...board,plan:omitted,moves:{"cadet-0":"bravo"}},base).seats.size,0);
  assert.equal(withoutCommand("Alpha Flight Commander; Staff; Flight Training Officer",flights),"Staff; Flight Training Officer");
  assert.equal(withoutCommand("Deputy Flight Commander",flights),"");
});

test("semester exclusions stay out of balancing without changing Directory status or bringing forward an old Flight",()=>{
  const result=review({exclusions:{"cadet-1":"Inactive","cadet-2":"Abroad","cadet-3":"Other"}},
    {"cadet-1":{flightId:"alpha"},"cadet-4":{flightId:"abroad"}});
  assert.equal(result.blocked.get("cadet-90"),"Abroad");
  assert.equal(result.blocked.get("cadet-4"),"Abroad");
  assert.equal(result.blocked.get("cadet-1"),"Inactive");
  assert.deepEqual(result.assignments["cadet-1"],{flightId:null});
  assert(result.blocked.has("cadet-91"));
  assert.equal(result.roster.people[90].flightId,null);
  const fill=balanceFlights(result.roster,new Set(result.blocked.keys()));
  assert.equal(Object.keys(fill).length,86);
  assert(!Object.keys(fill).some(id=>result.blocked.has(id)));
  assert(!review({exclusions:{"cadet-90":null}}).blocked.has("cadet-90"));
});

test("imported commands are protected and mismatched or duplicate placements block final review",()=>{
  const source={"cadet-1":{flightId:"alpha",role:"Alpha Flight Commander"}};
  const fixed=review({moves:{"cadet-1":"bravo"},exclusions:{"cadet-1":"Abroad"}},source,new Set(["cadet-1"]));
  assert.equal(fixed.seats.get("alpha")[0].personId,"cadet-1");
  assert(!fixed.blocked.has("cadet-1"));
  const duplicate=review({}, {...source,"cadet-2":{flightId:"alpha",role:"Flight Commander"}});
  assert.match(duplicate.problem,/duplicate/);
  assert.equal(duplicate.seats.get("alpha").length,2);
  assert.match(flightCommands(project({"cadet-1":{role:"Bravo Flight Commander",flightId:"alpha"}}),flights).problem,/Check/);
  assert.equal(review({commands:{"cadet-1":null}},source).assignments["cadet-1"].role,"");
});

test("semester titles follow the Flight name without changing access or unrelated duties",()=>{
  const flight={...flights[0],displayLabel:"Aurora"};
  const catalog="LLAB Operations; Alpha Deputy Flight Commander; Alpha Flight Training Officer; Bravo Flight Commander";
  const shown="LLAB Operations; Aurora Deputy Flight Commander; Alpha Flight Training Officer; Bravo Flight Commander";
  assert.equal(flightDutyTitle(catalog,flight),shown);
  assert.equal(flightDutyTitle(shown,flight,true),catalog);
  assert.equal(flightDutyTitle("Alpha Flight Commander",flight),"Aurora Flight Commander");
  assert.equal(flightDutyTitle("Cadet Alpha Flight Commander",flight),"Cadet Aurora Flight Commander");
  assert.equal(flightDutyTitle(catalog,flights[0]),catalog);
  assert.equal(flightDutyTitle(catalog,undefined),catalog);
});
