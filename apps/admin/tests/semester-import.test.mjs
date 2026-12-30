import assert from "node:assert/strict";
import test from "node:test";
import {previewSemesterRows,readSemesterFile} from "../src/semester-import.mjs";
import {prepareJobImport} from "../src/organization-import.mjs";

const roster={
  people:[{personId:"cadet",firstName:"Sample",lastName:"Cadet",flightPathStatus:"Active 3/4"}],
  flights:[{flightId:"alpha",label:"Alpha",squadronId:"blue"},{flightId:"delta",label:"Delta",squadronId:"gold"}],
  squadrons:[{squadronId:"blue",label:"Blue"},{squadronId:"gold",label:"Gold"}],
};

test("assignment import combines multiple jobs and checks the assigned Flight against the Squadron",()=>{
  const file=readSemesterFile('Cadet Name,Squadron,Flight,Position\r\n"Cadet, Sample",Blue Squadron,Alpha Flight,"Chief, Example"\r\nSample Cadet,,,Planner');
  const result=previewSemesterRows(file,file.mapping,roster);
  assert.deepEqual(result.map(row=>row.error),["",""]);
  assert.deepEqual(result[0].changes,{flightId:"alpha",role:"Chief, Example; Planner"});
  assert.deepEqual(result[1].changes,result[0].changes);
  const wrong=readSemesterFile("Cadet Name,Squadron,Flight\nSample Cadet,Gold,Alpha");
  assert.match(previewSemesterRows(wrong,wrong.mapping,roster)[0].error,/Flight not found/);
});

test("assignment import requires explicit identity and consistent destinations",()=>{
  const file=readSemesterFile("Person ID\tNew Flight\tTitle\ncadet\tAlpha\tPlanner\ncadet\tDelta\tChief",true);
  assert.ok(previewSemesterRows(file,file.mapping,roster).every(row=>row.error.includes("Conflicting Flights")));
  assert.throws(()=>readSemesterFile("Name,Role\nSample Cadet"),/different number/);
});

test("job import previews reporting lines and rejects cycles",()=>{
  const existing=[{id:"wing",title:"Wing Commander",editable:true}];
  let counter=0;
  const id=()=>"job:"+(++counter);
  const result=prepareJobImport("Position,Office Symbol,Reports To\nAnalyst,225 FAN/A,Chief\nChief,225 FAN/C,Wing Commander",
    false,existing,[],"wing",id);
  assert.deepEqual(result.positions,[
    {id:"job:1",title:"Analyst",code:"225 FAN/A",parentId:"job:2"},
    {id:"job:2",title:"Chief",code:"225 FAN/C",parentId:"wing"},
  ]);
  assert.throws(()=>prepareJobImport("Position,Office Symbol,Reports To\nAnalyst,X,Chief\nChief,Y,Analyst",
    false,existing,[],"wing",id),/cannot report/);
});

test("position import matches current and permanent Flight titles to one office",()=>{
  const jobs=[{id:"alpha",title:"Alpha Flight Commander",display:"Aurora Flight Commander",editable:true}];
  const csv="Position,Office Symbol,Reports To\nAurora Flight Commander,XX/A,\n";
  const result=prepareJobImport(csv+"Analyst,XX/AN,Alpha Flight Commander",false,jobs,[],"wing",()=>"job:test");
  assert.deepEqual(result.positions,[
    {id:"alpha",title:"",code:"XX/A",parentId:""},
    {id:"job:test",title:"Analyst",code:"XX/AN",parentId:"alpha"},
  ]);
  assert.throws(()=>prepareJobImport(csv+"Alpha Flight Commander,XX/B,",false,jobs,[],"wing",()=>"job:test"),/repeats/);
});
