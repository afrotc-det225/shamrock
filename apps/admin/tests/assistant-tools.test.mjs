import test from "node:test";
import assert from "node:assert/strict";
import {answer} from "../hosted/openai-assistant.mjs";
import {recordPlan,executeRecords} from "../hosted/assistant-records.mjs";
import {toolStore,toolSession,decideTool,requestTool} from "../hosted/assistant-tools.mjs";
import {AdminService} from "../service.mjs";
import {createLocalBackend} from "../backend.mjs";

const user=content=>({role:"user",content}),assistant=content=>({role:"assistant",content});
const forbidden=()=>assert.fail("Unexpected access");
const env={PANEL_DB:{reserveAssistant:async()=>({at:1,prior:0})}};
const result=text=>Response.json({output:[{type:"message",content:[{type:"output_text",text}]}]});
function fixture(){
  const storage=new Map(),kv={get:k=>storage.get(k),put:(k,v)=>storage.set(k,v)};
  let now=1000;
  const db={assistantTool:input=>toolStore(kv,input,now)};
  const session=(user="actor",chat="chat",token="session")=>toolSession(db,{principal_id:user,google_sub:user,token_hash:token},chat);
  return {storage,session,expire:()=>{now+=900001;}};
}
const equals=(field,value)=>({field,value,match:"equals"});
const read={source:"cadets",fields:["name","asYear"],filters:[equals("flight","Alpha")],editField:"none"};
const view={list:{people:[{firstName:"Sample",lastName:"Cadet",flightId:"f",asYear:"AS100",phone:"private",personId:"private"},
  {firstName:"Other",lastName:"Cadet",flightId:"b",asYear:"AS200"}],flights:[{flightId:"f",label:"Alpha"}],squadrons:[]}};

test("the original conversation requests a local administrator lookup without a model or coding call",async()=>{
  const history=[user("What can you do?"),assistant("I can list the administrators."),user("who has admin access right now?")];
  const expectLookup=async()=>assert.deepEqual(await answer({}, {messages:history},"Guide",forbidden),{toolPlan:{kind:"administrators"}});
  await expectLookup();
  history.push(assistant("7 panel access records"),user("please display their actual names, or add the ability to approve you to look at certain data"));
  await expectLookup();
  history.push(assistant("I can’t name those admin accounts.\n1. **Add admin-name display**\n2. **Add a permissioned lookup flow for SHAMROCK assistant requests**"),user("go with option 2"));
  await expectLookup();
  const session=fixture().session();
  const {tool}=await requestTool(session,{kind:"administrators"});
  const data=await decideTool(session,{ticket:tool.ticket,approved:true},{checkAccess:async()=>{},
    readAccessDirectory:async()=>({administrators:[{name:"Example Person",email:"private",personLinked:false},{principalId:"private"}]})});
  assert.deepEqual(data.tables[0].rows,[["Example Person","Wing administrator"],["Name unavailable","Wing administrator"]]);
  assert.doesNotMatch(JSON.stringify(data),/private|linkedDirectory|position/);
});

test("read plans show filters, enforce exact approval and keep other fields out of the result and ledger",async()=>{
  const {session,storage,expire}=fixture();
  const {toolPlan}=await answer(env,{messages:[user("Look up AS years in Alpha.")]},"guide",async(_,opts)=>{
    const q=JSON.parse(opts.body);
    if(q.questions)return Response.json({answers:["route","dataset"].map((name,i)=>({name,type:"choice",choice:["report","records"][i]}))});
    assert.equal(q.text.format.name,"record_tool");
    return result(JSON.stringify(read));
  });
  const {tool}=await requestTool(session(),toolPlan);
  assert.deepEqual(tool.fields,["Name","AS year"]);assert.deepEqual(tool.scope,["Flight is Alpha"]);
  const context={checkAccess:async()=>{},load:async()=>view,send:forbidden};
  const approval={ticket:tool.ticket,approved:true};
  for(const other of [session("other"),session("actor","other"),session("actor","chat","other")])
    await assert.rejects(decideTool(other,approval,context),{code:"TOOL_EXPIRED"});
  const altered=structuredClone(approval);altered.ticket.payload.columns.push("phone");
  await assert.rejects(decideTool(session(),altered,context),{code:"TOOL_EXPIRED"});
  const data=await decideTool(session(),approval,context);
  assert.deepEqual(data.tables[0].rows,[["Sample Cadet","AS100"]]);
  assert.doesNotMatch(JSON.stringify(data),/private|Other/);
  assert.doesNotMatch(JSON.stringify([...storage]),/Sample|Alpha|private/);
  await assert.rejects(decideTool(session(),approval,context),{code:"TOOL_EXPIRED"});
  await assert.rejects(decideTool(session(),{ticket:data.analysis,question:"Analyze",tables:[],approved:true},context),{code:"TOOL_EXPIRED"});
  const again=await requestTool(session(),toolPlan);
  expire();
  await assert.rejects(decideTool(session(),{...approval,ticket:again.tool.ticket},context),{code:"TOOL_EXPIRED"});
});

test("revocation blocks data, and sending the exact displayed rows requires a separate one-time decision",async()=>{
  const session=fixture().session(),{toolPlan}=recordPlan(read);
  const issue=async()=>({ticket:(await requestTool(session,toolPlan)).tool.ticket,approved:true});
  let calls=0;
  const context={env,checkAccess:async()=>{},load:async()=>view,send:async(_,opts)=>{
    const q=JSON.parse(opts.body);
    assert.equal(q.store,false);assert.equal(q.tools,undefined);
    assert.doesNotMatch(opts.body,/Other Cadet|private/);
    assert.deepEqual(JSON.parse(q.input).tables[0].rows,[["Sample Cadet","AS100"]]);
    calls++;return result("Analysis");
  }};
  await assert.rejects(decideTool(session,await issue(),{load:forbidden,checkAccess(){throw Error("Revoked");}}),/Revoked/);
  const data=await decideTool(session,await issue(),context);
  assert.equal(calls,0);
  const send={ticket:data.analysis,approved:true,question:"Explain",tables:data.tables};
  assert.equal((await decideTool(session,send,context)).content,"Analysis");
  await assert.rejects(decideTool(session,send,context),{code:"TOOL_EXPIRED"});
  assert.equal(calls,1);
});

test("unknown fields, ambiguous matches and requests for bulk or access edits cannot generate a command",async()=>{
  for(const input of [{source:"raw"},{fields:["personId"]},{fields:["__proto__"]},{filters:[equals("phone"," ")]},{editField:"rank",value:"x"}])
    assert.throws(()=>recordPlan({...read,...input}),{code:"INVALID_TOOL"});
  const change={...read,editField:"rank",value:"C/Amn"};
  assert.throws(()=>recordPlan(change,true));
  const filters=[equals("name","Sample Cadet")];
  assert.throws(()=>recordPlan({...change,filters,editField:"role"},true));
  const plan=recordPlan({...change,filters},true).toolPlan;
  const duplicate={list:{...view.list,people:[view.list.people[0],view.list.people[0]]}};
  const reply=await executeRecords(plan,{load:()=>duplicate,propose:forbidden});
  assert.match(reply.content,/2 records/);
});

test("an approved single-field edit prepares a versioned panel proposal and waits for a second approval",async t=>{
  const local=await createLocalBackend(),service=new AdminService(local.backend);
  t.after(async()=>{service.close();await local.dispose();});
  const list=await service.snapshot(),person=list.people.find(p=>p.personId==="cadet-1");
  const name=person.firstName+" "+person.lastName;
  const {toolPlan}=recordPlan({...read,filters:[equals("name",name)],editField:"homeTown",value:"Example Town"},true);
  const session=fixture().session(),{tool}=await requestTool(session,toolPlan);
  const {review}=await decideTool(session,{ticket:tool.ticket,approved:true},{checkAccess:async()=>{},load:()=>({list}),propose:(op,payload)=>service.propose(op,payload)});
  const current=async()=>(await service.snapshot()).people.find(p=>p.personId===person.personId);
  assert.equal(review.target,name);assert.equal(review.after,"Example Town");
  assert.equal((await current()).homeTown,person.homeTown);
  await assert.rejects(service.apply(review.id,false),{code:"APPROVAL_REQUIRED"});
  await service.apply(review.id,true);
  assert.deepEqual(await current(),{...person,homeTown:"Example Town",version:person.version+1});
});

test("event, Leadership, excusal and attendance tools use the panel's versioned commands and receipts",async t=>{
  const local=await createLocalBackend(),service=new AdminService(local.backend);
  t.after(async()=>{service.close();await local.dispose();});
  const initial=await service.snapshot();
  const person=initial.people.find(p=>p.personId==="cadet-1"),contact=initial.leadership[0];
  const event=initial.events.find(e=>e.eventId==="veterans");
  const name=p=>p.firstName+" "+p.lastName;
  const eventFilter=equals("event",event.label),personFilter=equals("name",name(person));
  const matrix={termId:event.termId,rows:[{personId:person.personId,firstName:person.firstName,lastName:person.lastName,
    overall:{noCountedAttendance:true},llab:{noCountedAttendance:true},cells:[{eventId:event.eventId,effectiveCode:"R"}]}]};
  const context={load:async()=>{
    const list=await service.snapshot();
    list.requests.forEach(r=>r.canDecide=true);
    return {list,eventsList:list,reporting:{matrices:[matrix]}};
  },loadEvent:()=>service.snapshot(),propose:(op,payload)=>service.propose(op,payload)};
  for(const [source,filters,editField,value] of [
    ["events",[eventFilter],"location","Example venue"],
    ["leadership",[equals("name",name(contact))],"officeLocation","Example office"],
    ["excusals",[personFilter,eventFilter],"status","Denied"],
    ["attendance",[personFilter,eventFilter],"code","P"]
  ]){
    const input={source,fields:[editField],filters,editField,value,reason:"Fictional verification"};
    const {tables}=await executeRecords(recordPlan({...input,editField:"none"}).toolPlan,context);
    assert.equal(tables[0].total,1);
    const {review}=await executeRecords(recordPlan(input,true).toolPlan,context);
    assert.equal(review.after,value);
    assert.equal((await service.apply(review.id,true)).state,"complete");
  }
  const after=await service.snapshot();
  assert.equal(after.events.find(e=>e.eventId===event.eventId).location,"Example venue");
  assert.equal(after.leadership.find(c=>c.contactId===contact.contactId).officeLocation,"Example office");
  assert.equal(after.requests[0].status,"Denied");
  assert.equal(after.corrections[0].code,"P");
});
