import test from "node:test";
import assert from "node:assert/strict";
import {draftOffices,mergeAssignments,positionTables} from "../src/oplan.mjs";
import {buildWingOrganization,wingJobs} from "../src/wing-organization.js";
import {officeFixture} from "./oplan-offices.mjs";

for(const spring of [true,false]) for(const diagrams of [true,false]) {
  test((spring?"Spring 2027":"Fall 2026")+" checks every title, symbol, parent and occupant "+(diagrams?"with":"without")+" the diagram",()=>{
    const {offices,chart,table,paragraphs,snapshot}=officeFixture(spring);
    const positions=positionTables([table]);
    const jobs=draftOffices({positions,paragraphs},diagrams?chart:[],snapshot);
    assert.equal(jobs.length,spring?60:59);
    assert.equal(jobs.filter(j=>/Deputy/.test(j.title)).length,spring?12:11);
    const plan=mergeAssignments(snapshot,[],jobs,{positions:[],version:1,canEdit:true});
    assert.deepEqual([...plan.errors.values()],[]);
    const people=snapshot.people.map(p=>({...p,...plan.assignments[p.personId]}));
    const rendered=wingJobs(buildWingOrganization({...snapshot,people},plan.organization.positions).root);
    for(const [i,office] of offices.entries()) {
      const job=jobs[i], label=office.title;
      assert.equal(job.original,label,label);
      const expected=(!diagrams && /Flight Deputy$/.test(label)) ? office.code : office.expected;
      assert.equal(job.code,expected,label);
      assert.equal(!!job.chart,diagrams && !!office.box,label);
      if(job.chart && office.diagram!==expected)
        assert.ok(job.notes.some(n=>n.includes(office.diagram)),label+" missing source conflict");
      const output=rendered.filter(r=>r.people.includes(people[i]));
      assert.equal(output.length,1,label);
      assert.equal(output[0].title,job.title,label);
      assert.equal(output[0].code,expected,label);
      if(office.parent) assert.equal(output[0].parentId,jobs[offices.indexOf(office.parent)].id,label);
      if(/ Flight Commander$/.test(label)) assert.equal(job.duty,"225 "+office.parent.code,label);
    }
  });
}

test("a deputy can use a duty-specific symbol, a shared symbol or a separate Flight diagram",()=>{
  const {snapshot}=officeFixture(true);
  const positions=positionTables([[["Symbol","Position","Name"],
    ["225 CW/CC","Cadet Wing Commander","TBD"],
    ["225 MSS/SC","Chief of Scheduling","TBD"],
    ["225 MSS/SC","Scheduling Deputy","TBD"],
    ["Blue Sq/CC","Blue Squadron Commander","TBD"],
    ["Blue Sq/CD","Blue Squadron Deputy Commander","TBD"],
    ["Blue Sq/DOA","Alpha Flight Deputy","TBD"],
    ["Blue Sq/DOB","Bravo Flight Commander","TBD"],
    ["Blue Sq/DOB","Bravo Flight Deputy","TBD"],
  ]]);
  const jobs=draftOffices({positions,paragraphs:[
    "3.4.4. Deputy of Scheduling (225 MSS/DS). The 225 MSS/DS reports to 225 MSS/SC.",
  ]},[],snapshot,[
    {title:"Deputy",reportsTo:"A Flight",code:"DOAD",occupants:[]},
    {title:"Deputy",reportsTo:"B Flight",code:"Gold Sq/DOBD",occupants:[]},
  ]);
  assert.equal(jobs.length,8);
  assert.equal(jobs[2].parentId,jobs[1].id);
  assert.equal(jobs[2].code,"225 MSS/DS");
  assert.equal(jobs[4].id,"blue:deputy");
  assert.equal(jobs[4].parentId,"blue");
  assert.equal(jobs[5].code,"Blue Sq/DOAD");
  assert.equal(jobs[5].parentId,"alpha");
  assert.equal(jobs[7].code,"Blue Sq/DOB");
  assert.match(jobs[7].notes.join(" "),/Gold Sq\/DOBD/);
});

test("a symbol already used by another office cannot replace a shared deputy symbol",()=>{
  const {snapshot}=officeFixture(true);
  const positions=positionTables([[["Symbol","Position","Name"],
    ["225 CW/CC","Cadet Wing Commander","TBD"],
    ["225 MSS/SC","Chief of Scheduling","TBD"],
    ["225 MSS/SC","Deputy of Scheduling","TBD"],
    ["225 MSS/SCD","Design","TBD"],
  ]]);
  const jobs=draftOffices({positions},[
    {title:"Deputy",reportsTo:"Scheduling",code:"225 MSS/SCD",occupants:[]},
  ],snapshot);
  assert.equal(jobs[2].code,"225 MSS/SC");
  assert.equal(jobs[2].parentId,jobs[1].id);
  assert.match(jobs[2].notes.join(" "),/MSS\/SCD/);
});
