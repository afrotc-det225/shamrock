import assert from "node:assert/strict";
import test from "node:test";
import {draftOffices,identify,mergeAssignments,positionTables} from "../src/oplan.mjs";
import {buildWingOrganization,wingJobs} from "../src/wing-organization.js";
import {readSemesterFile,previewSemesterRows} from "../src/semester-import.mjs";
import {maxChartBytes,validChartImage} from "../chart-image.mjs";
import {readChart} from "../hosted/oplan.mjs";

const people=["Taylor","Alex","Jordan","Casey","Reese"].map((firstName,i)=>({
  personId:"sample-"+i, firstName, lastName:["Hayes","Morgan","Reed","Brooks","Lee"][i],
  flightPathStatus:"Active 3/4",flightId:"b",role:i===4?"Previous duty":"",
}));
const snapshot={people,leadership:[],squadrons:[{squadronId:"sq",label:"Blue"}],
  flights:[{flightId:"a",label:"Alpha",squadronId:"sq"},{flightId:"b",label:"Bravo",squadronId:"sq"}]};
const settings={version:3,canEdit:true,positions:[{id:"job:old",title:"Retired staff",parentId:"wing",code:""}]};
const header=["Symbol","Office Title/Function","Rank","Name"];
const wing=["225 CW/CC","Cadet Wing Commander","C/Col","T. Hayes"];
const document=()=>({
  positions:positionTables([
    [header,["Wing Staff"],wing,["225 CW/XP","Chief of Wing Plans & Exercises","C/Maj","J. Reed"]],
    [["Plans"],["225 CW/XP","Chief of Wing Plans & Exercises","C/Maj","J. Reed"],
      ["225 CW/XPL","Shared appointment","C/Capt\nC/Maj","A. Morgan\nJ. Reed"]],
    [header,["Operations Group"],["Blue Sq/DOA","Alpha Flight Commander","C/Capt","A. Morgan"],
      ["Blue Sq/DOA","Alpha Flight Deputy","C/1st Lt","C. Brooks"]],
    [header,["Flight Officers"],["Blue Sq/DOAU","Alpha Flight Uniform Officer","TBD","TBD"]],
    [["Training week","Title","Rank","Name"],["TW-1","Not a job","C/Col","T. Hayes"]],
  ]),
  paragraphs:["3.4.1. Shared appointment (225 CW/XPL). The 225 CW/XPL reports to the 225 CW/XP. More text."],
});
test("Wing, continued tables, shared occupants, Flight deputies, vacancies and written supervision reach the rendered hierarchy",()=>{
  const jobs=draftOffices(document(),[],snapshot);
  assert.equal(jobs.length,6);
  assert.equal(jobs[2].parentId,jobs[1].id);
  assert.equal(jobs[2].seats.length,2);
  assert.equal(jobs[5].seats.length,0);
  const file=readSemesterFile("Alpha Flight,Bravo Flight\nAlex Morgan,Jordan Reed");
  const rows=previewSemesterRows(file,file.mapping,snapshot);
  const result=mergeAssignments(snapshot,rows,jobs,settings,true);
  assert.equal(result.errors.size,0);
  assert.equal(result.assignments["sample-1"].role,"Shared appointment; Alpha Flight Commander");
  assert.equal(result.assignments["sample-3"].role,"Alpha Deputy Flight Commander");
  assert.equal(result.assignments["sample-3"].flightId,"a");
  assert.equal(result.assignments["sample-4"].role,"");
  assert.equal(result.organization.expectedVersion,3);
  const after={...snapshot,people:people.map(p=>({...p,...result.assignments[p.personId]}))};
  const roster=wingJobs(buildWingOrganization(after,result.organization.positions).root);
  assert.equal(roster.find(j=>j.id===jobs[2].id).people.length,2);
  assert.equal(roster.find(j=>j.id==="a:deputy").people[0].personId,"sample-3");
  assert.ok(!roster.some(j=>j.id==="job:old" || j.id==="ball"));
  assert.equal(roster.find(j=>j.id===jobs[5].id).people.length,0);
});
test("chart adds positions but never replaces a disagreeing table or merges a team by just one name",()=>{
  const chart=[{title:"Wing Commander",code:"CW/CC",reportsTo:"",occupants:[{name:"Alex Morgan",rank:"C/Col"}]},
    {title:"Exercise Team Member",code:"",reportsTo:"Wing Commander",occupants:[{name:"Alex Morgan",rank:"C/Capt"}]}];
  const jobs=draftOffices(document(),chart,snapshot);
  assert.equal(jobs.length,7);
  assert.equal(jobs[0].seats[0].personId,"sample-0");
  assert.match(jobs[0].notes.join(" "),/Chart shows/);
  assert.equal(jobs.at(-1).parentId,"wing");
  assert.equal(draftOffices({positions:[]},chart,snapshot)[0].seats[0].personId,"sample-1");
});
test("ambiguous initials, implausible ranks, competing Flights and reporting cycles block review",()=>{
  assert.equal(identify("A. Morgan",[...people,{...people[1],firstName:"Alexis",personId:"second"}]),"");
  assert.equal(identify("Morgan",people),"");
  const image=[{title:"Wing Commander",code:"CW/CC",reportsTo:"",occupants:[{name:"Morgan",rank:""}]}];
  const [suggested]=draftOffices({positions:[]},image,snapshot);
  assert.equal(suggested.seats[0].personId,"sample-1");
  assert.match(suggested.notes.join(" "),/surname-only/);
  const [ambiguous]=draftOffices({positions:[]},image,{...snapshot,people:[...people,{...people[1],personId:"other"}]});
  assert.equal(ambiguous.seats[0].personId,"");
  const mismatch=[{...image[0],occupants:[{name:"Z. Morgan",rank:""}]}];
  const [conflict]=draftOffices({positions:[]},mismatch,snapshot);
  assert.equal(conflict.seats[0].personId,"");
  assert.equal(conflict.seats[0].candidateId,"sample-1");
  assert.match(conflict.notes.join(" "),/first initial/);
  assert.equal(mergeAssignments(snapshot,[],[conflict],settings).errors.size,1);
  const jobs=draftOffices(document(),[],snapshot);
  const file=readSemesterFile("Name,Flight\nAlex Morgan,Bravo");
  const rows=previewSemesterRows(file,file.mapping,snapshot);
  jobs[1].parentId=jobs[2].id;
  jobs[4].seats[0].rank="x".repeat(25);
  const {errors}=mergeAssignments(snapshot,rows,jobs,settings);
  assert.match(errors.get(jobs[3]),/different Flights/);
  assert.match(errors.get(jobs[1]),/loop/);
  assert.match(errors.get(jobs[4]),/rank/);
});
test("grouped Flight officers keep each symbol, rank, and surname, flag repeated codes",()=>{
  const jobs=positionTables([[header,wing],[["Flight Officer Positions"],
    ["DOAU, DOBU, DOBU","Uniform Officer","C/3C","C/3C Morgan, C/4C Lee, C/3C Reed"]]]);
  assert.equal(jobs.length,4);
  assert.deepEqual(jobs[2].occupants,[{name:"Lee",rank:"C/4C"}]);
  assert.equal(jobs[1].title,"Alpha Flight Uniform Officer");
  assert.ok(jobs[2].notes.length);
});
test("separate Flight diagram suggests a correction for a repeated officer symbol",()=>{
  const positions=positionTables([[header,wing],[["Flight Officer Positions"],
    ["DOAF, DOAF","Physical Training Officer","C/3C","C/3C Morgan, C/3C Reed"]]]);
  const jobs=draftOffices({positions},[],snapshot,[{title:"Bravo Flight Physical Training",code:"DOBF",
    reportsTo:"Bravo Flight Commander",occupants:[{name:"Jordan Reed",rank:"C/3C"}]}]);
  assert.equal(jobs.length,3);
  assert.equal(jobs[2].title,"Bravo Flight Physical Training Officer");
  assert.equal(jobs[2].code,"DOBF");
  assert.equal(jobs[2].seats[0].personId,"sample-2");
  assert.match(jobs[2].notes.join(" "),/Confirm the correction/);
});
test("chart route bounds input, reserves the shared allowance, and rejects malformed model output",async()=>{
  const image="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAABAAAAAIA";
  const env={ASSISTANT_KEY:"fixture",PANEL_DB:{reserveAssistant:async n=>n===3}};
  let sent=0;
  const send=async(url,options)=>{
    sent++;
    const body=JSON.parse(options.body);
    assert.equal(body.store,false);
    assert.equal(body.input[0].content[0].image_url,image);
    assert.equal(body.tools,undefined);
    return Response.json({output:[{type:"message",content:[{type:"output_text",text:'{"positions":[]}' }]}]});
  };
  await assert.rejects(readChart(env,{image:"https://example.invalid/"},send),{code:"INVALID_REQUEST"});
  await assert.rejects(readChart(env,{image,prompt:"extra"},send),{code:"INVALID_REQUEST"});
  await assert.rejects(readChart({...env,PANEL_DB:{reserveAssistant:async()=>false}},{image},send),{code:"ASSISTANT_LIMIT"});
  assert.equal(sent,0);
  await assert.rejects(readChart(env,{image},send),{code:"INVALID_CHART"});
  assert.equal(sent,1);
});
test("short Flight officer symbols link to the written functional supervisor",()=>{
  const positions=positionTables([[header,wing,
    ["225 MSS/LRU","Uniforms","C/Capt","A. Morgan"],
    ["Blue Sq/DOAU","Alpha Flight Uniform Officer","TBD","TBD"]]]);
  const jobs=draftOffices({positions,paragraphs:[
    "3.6.2. Flight Uniform Officer (DOAU, DOBU). The DOAU and DOBU will report to 225 MSS/LRU.",
  ]},[],snapshot);
  assert.equal(jobs[2].parentId,jobs[1].id);
  assert.equal(jobs[2].duty,"225 MSS/LRU");
});
test("Flight matrix separates labels and key, flags short names, and requires a choice for shared surnames",()=>{
  const file=readSemesterFile(",Alpha,Bravo,Key:\nFLT/CC,T.Hayes,Morgan,100s\nFlight Members,Lee,J. Reed,200s");
  const roster={...snapshot,people:[...people,{...people[4],firstName:"Charlie",personId:"other"}]};
  const rows=previewSemesterRows(file,file.mapping,roster);
  assert.equal(rows.length,4);
  assert.equal(rows[0].personId,"sample-0");
  assert.equal(rows[1].abbreviated,true);
  assert.equal(rows[1].changes.flightId,"b");
  assert.equal(rows[1].changes.role,"Bravo Flight Commander");
  assert.equal(rows[3].changes.role,undefined);
  assert.equal(rows[2].error,"Ambiguous cadet name");
  assert.equal(rows[3].personId,"sample-2");
  const corrected=previewSemesterRows(file,file.mapping,roster,{3:"other"});
  assert.equal(corrected[2].personId,"other");
  assert.equal(corrected[2].error,"");
});

test("chart transport limits image bytes and validates both PNG and JPEG dimensions",()=>{
  const jpeg=width=>"data:image/jpeg;base64,"+Buffer.from([255,216,255,224,0,4,0,0,
    255,192,0,11,8,4,0,width>>8,width&255,1,1,17,0,255,217,0,0]).toString("base64");
  assert(validChartImage(jpeg(2048)));
  assert(!validChartImage(jpeg(0)));
  assert(!validChartImage(jpeg(2601)));
  assert(!validChartImage("data:image/jpeg;base64,/9j/"+'A'.repeat(100)));
  assert(!validChartImage("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAABAAAAAIA"+'A'.repeat(maxChartBytes)));
});

test("shared draft restores review work and excludes files, unrelated cells, contact data and approvals",async()=>{
  const {makeDraft,reopenReview,validateDraft}=await import("../semester-draft.mjs");
  const doc={...document(),image:"private-image",term:"Spring",filename:"private-name"};
  const file=readSemesterFile("Name,Flight,Extra\nTaylor Hayes,Bravo,unrelated-column");
  const review={doc,file,mapping:file.mapping,clearOld:true,settings,corrections:{1:"sample-0"},
    board:{plan:{squadrons:[],flights:[{id:"a",label:"Aurora",omit:false}]},moves:{"sample-2":null}},
    jobs:draftOffices(doc,[],snapshot),verified:true,chart:"raw-output"};
  const meeting={weekday:3,hour:8,minute:30,durationMinutes:60};
  const form={title:"Spring",first:"",weeks:15,schedule:{mando:meeting,llab:meeting},
    changes:{"sample-3":{flightId:null,role:"",privateField:"private-contact"}},
    groupRules:{"fall-spring":{"AF Civ":"AF Civ",AS100:"AS150"}}};
  const draft=makeDraft(form,review,true);
  assert.doesNotMatch(JSON.stringify(draft),/private-|unrelated-column|raw-output|verified|paragraphs|Retired staff|More text/);
  assert.deepEqual(draft.changes,{"sample-3":{flightId:null,role:""}});
  assert.deepEqual(draft.groupRules,form.groupRules);
  const restored=reopenReview(validateDraft(JSON.parse(JSON.stringify(draft))).review,settings);
  assert.deepEqual(restored.board,review.board);
  const withBoard=patch=>validateDraft({...draft,review:{...draft.review,board:{...draft.review.board,...patch}}}).review.board;
  const commands={"sample-3":{flightId:"b",slot:"deputy"},"sample-1":null};
  const exclusions={"sample-2":"Abroad","sample-4":null};
  assert.deepEqual(withBoard({commands,exclusions}),{...review.board,commands,exclusions});
  assert.throws(()=>withBoard({commands:{cadet:{flightId:"b",slot:"wing"}}}));
  assert.throws(()=>withBoard({exclusions:{cadet:"freeform"}}));
  const result=r=>mergeAssignments(snapshot,previewSemesterRows(r.file,r.mapping,snapshot,r.corrections),r.jobs,settings,r.clearOld);
  assert.deepEqual(result(restored).assignments,result(review).assignments);
  assert.deepEqual(result(restored).organization,result(review).organization);
  assert.throws(()=>validateDraft({...draft,changes:JSON.parse('{"__proto__":{}}')}));
  assert.throws(()=>validateDraft({...draft,review:{...draft.review,board:{...draft.review.board,moves:{invalid:3}}}}));
});
