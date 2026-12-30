import {test} from "node:test";
import assert from "node:assert/strict";
import {practiceBoard} from "../src/feedback-demo.js";

const now=Date.UTC(2027,0,1);
const roster=["lead","staff","other","one","two","three","four","five","six"].map((personId,i)=>({
  personId,firstName:"Test",lastName:personId,eligible:i<3,flightId:i%2 ? "a" : null,
  flight:i%2 ? "Alpha" : null,privateField:"omit",
}));
const week=(eventId,days=0)=>({
  eventId,label:eventId,startAt:new Date(now+86400000*days).toISOString(),
  evaluators:[],roles:{},groups:[],opportunities:{},draft:{key:"omit"},canSubmit:true,
});

test("prefer the nearest complete assignment and copy only demo fields",()=>{
  const lab={...week("complete",5),evaluators:["staff"],roles:{other:"POCIC"},
    groups:[{label:"Falcon",evaluators:["staff"],cadets:["one","two"]}],
    opportunities:{"3.1":{BC:"yes"}}};
  const data=practiceBoard(roster,[week("today"),{...lab,eventId:"partial",opportunities:{}},lab],"lead",now);
  assert.equal(data.event,"complete");
  assert.equal(data.evaluator,"staff");
  assert.equal(data.operator,"lead");
  assert.equal(data.people.length,roster.length);
  assert.ok(!JSON.stringify(data).includes("omit"));
  assert.ok(!("canSubmit" in data.labs[2]));
  data.labs[2].groups[0].cadets.pop();
  data.labs[2].opportunities["3.1"].BC="no";
  data.people[0].lastName="edited";
  assert.deepEqual(lab.groups[0].cadets,["one","two"]);
  assert.equal(lab.opportunities["3.1"].BC,"yes");
  assert.equal(roster[0].lastName,"lead");
});

test("build practice groups from the roster without double booking staff",()=>{
  const lab={...week("today"),roles:{lead:"POCIC"},evaluators:["staff"]};
  const data=practiceBoard(roster,[lab],"lead",now);
  const [copy]=data.labs;
  assert.equal(data.event,"today");
  assert.equal(data.evaluator,"staff");
  assert.equal(copy.groups.length,2);
  assert.deepEqual(copy.groups.flatMap(g=>g.evaluators),["staff","other"]);
  assert.deepEqual(copy.groups.flatMap(g=>g.cadets).sort(),roster.slice(3).map(p=>p.personId).sort());
  assert.ok(Object.keys(copy.opportunities).length);
  assert.deepEqual(lab.opportunities,{});
  assert.deepEqual(lab.groups,[]);
});

test("leave partial groups intact and support a new semester without people or events",()=>{
  const partial={...week("busy"),groups:[{label:"Eagle",evaluators:[],cadets:["one"]}]};
  const data=practiceBoard(roster,[partial],"lead",now);
  assert.notEqual(data.event,partial.eventId);
  assert.deepEqual(data.labs[0].groups,partial.groups);
  const blank=practiceBoard([],[],"lead",now);
  assert.equal(blank.labs[0].groups[0].cadets.length,2);
  assert.equal(blank.labs[0].evaluators[0],blank.evaluator);
});
