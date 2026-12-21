import assert from "node:assert/strict";
import test from "node:test";
import {balanceFlights,emptyPlan,planProblem,semesterCatalog,updatePlan} from "../src/flight-plan.mjs";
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
