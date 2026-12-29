import test from "node:test";
import assert from "node:assert/strict";
import {mergeGuideProgress,normalizeGuideProgress} from "../guide-progress.mjs";
import {availableGuides,wingAccess} from "../src/onboarding.js";
import {personalGuides} from "../src/guides/personal.js";
import {dutyGuides} from "../src/guides/duties.js";
import {wingGuides} from "../src/guides/wing.js";
import {feedbackGuideAccess} from "../hosted/feedback.mjs";
import {fixture} from "./feedback-fixture.mjs";

const ids = guides => guides.map(g=>g.id);

test("Every task has its own account bookmark, including after offline use",()=>{
  const catalog=[...personalGuides,...dutyGuides,...wingGuides];
  assert.equal(new Set(ids(catalog)).size,catalog.length);
  const changes={offered:true,deferred:true};
  for(const guide of catalog) {
    assert.ok(guide.steps.length>0 && guide.steps.every(([title,body,target])=>title && body && target));
    changes[guide.id]={step:guide.steps.length-1,complete:false};
  }
  assert.deepEqual(normalizeGuideProgress(changes),changes);
  assert.ok(Buffer.byteLength(JSON.stringify({account:"x".repeat(128),changes}))<8192);
  const legacy={cadet:{step:0,complete:true},deferred:true};
  assert.deepEqual(mergeGuideProgress(legacy,changes),{...legacy,...changes});
});

test("Everyone can read the personal tasks, including reporting and excusals",()=>{
  const ordinary=availableGuides({gates:{received:true}});
  assert.deepEqual(ids(ordinary),ids(personalGuides));
  assert.deepEqual(ids(ordinary).slice(0,2),["request-excusal","report-attendance"]);
  assert.ok(ordinary.every(g=>!g.note));
  for(const view of [{awaiting:true},{wing:true}]){
    const tours=availableGuides({gates:{},...view});
    assert.deepEqual(ids(tours),ids(ordinary));
    assert.ok(tours.find(g=>g.id==="report-attendance").note);
    assert.ok(tours.find(g=>g.id==="request-excusal").note);
  }
  const commander=ids(availableGuides({gates:{flight:true},assign:true}));
  assert.ok(commander.includes("flight-roll") && commander.includes("flight-assignments"));
  assert.ok(!commander.includes("squadron-excusals") && !commander.includes("flight-feedback"));
});

test("Reading Wing records does not imply approval, corrections or administrator help",()=>{
  const wing=caps=>ids(availableGuides({wing:true,gates:wingAccess({meta:{hosted:true}},caps,false)}));
  const reader=wing({fullSnapshot:true});
  assert.ok(reader.includes("review-queue") && reader.includes("past-records"));
  for(const task of ["decide-excusal","add-event","correct-records","view-cadet","find-mail"])
    assert.ok(!reader.includes(task));
  assert.ok(!wing({fullSnapshot:true,canViewAs:true}).includes("decide-excusal"));
  assert.ok(wing({fullSnapshot:true,canDecideWingExcusals:true}).includes("decide-excusal"));
  assert.ok(wing({attendanceCorrectionFlightIds:["alpha"]}).includes("correct-records"));
});

test("Feedback help exposes only current task permissions and follows evaluator assignments",async t=>{
  const f=await fixture();
  t.after(()=>f.dispose());
  const access=id=>feedbackGuideAccess(f.env,id,f.users[id]);
  const tasks=await access("cadet");
  assert.deepEqual(tasks,{flightFeedback:false,evaluator:false,planner:false,ogv:false,records:false,demo:false});
  assert.equal((await access("commander")).flightFeedback,true);
  assert.equal((await access("deputy")).flightFeedback,false);
  assert.equal((await access("planner")).planner,true);
  assert.equal((await access("ogv")).demo,true);
  assert.equal((await access("eval")).evaluator,false);
  await f.assign();
  assert.equal((await access("eval")).evaluator,true);
  await f.assign([],1);
  assert.equal((await access("eval")).evaluator,false);
});
