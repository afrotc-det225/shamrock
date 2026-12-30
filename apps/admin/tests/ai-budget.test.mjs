import test from "node:test";
import assert from "node:assert/strict";
import {aiBudget,reserve,settle,usageCost,requestAI} from "../hosted/ai-budget.mjs";
import {answer,runReport,model as mini} from "../hosted/openai-assistant.mjs";

const standard="gpt-5.4-2026-03-05", decisions="gpt-6-luna";
const day=86_400_000, now=100*day, prod={ENVIRONMENT:"production"};
function usage(model,input,output,read=0,write=0){
  return {model,usage:{input_tokens:input,output_tokens:output,total_tokens:input+output,
    input_tokens_details:{cached_tokens:read,cache_write_tokens:write}}};
}
function ledger(entries=[]){
  const map=new Map([["assistant-reservations-v1",entries]]);
  let queue=Promise.resolve();
  const store={
    get:async key=>structuredClone(map.get(key)),
    put:async (key,value)=>map.set(key,structuredClone(value)),
    delete:async key=>map.delete(key),
    list:async({prefix})=>structuredClone(new Map([...map].filter(([k])=>k.startsWith(prefix)))),
    transaction(fn){const result=queue.then(()=>fn(this));queue=result.catch(()=>{});return result;},
    rows:()=>[...map].filter(([k])=>k.startsWith("ai-cost:")).flatMap(([,rows])=>rows),
    reserveAssistant:(kind,receipt)=>reserve(store,now,kind,receipt,prod),
    settleAssistant:(id,at,cost)=>settle(store,id,at,cost),
  };
  return store;
}
const ticket=(id=crypto.randomUUID())=>({id,turn:id});
const charge=async(book,kind,at=now,env=prod)=>{
  const result=await reserve(book,at,kind,ticket(),env);
  return result.at===at?true:result;
};

test("standard token costs include cache reads, router writes and reasoning once, without rounding",()=>{
  const priced=usage(standard,1561,83);
  priced.usage.output_tokens_details={reasoning_tokens:35};
  assert.equal(usageCost(standard,priced),5_147_500);
  assert.equal(usageCost(standard,usage(standard,1000,3,800)),745_000);
  assert.equal(usageCost(mini,usage(mini,1001,100,1)),1_200_075);
  assert.equal(usageCost(decisions,usage(decisions,1000,0,100,200)),96_000);
  for(const bad of [null,{},usage(mini,100,10),usage(standard,8,1,9),usage(standard,4,-1),
    usage(standard,4,0.5),{...priced,service_tier:"priority"},{...priced,usage:{...priced.usage,total_tokens:9}}])
    assert.equal(usageCost(standard,bad),null);
});

test("legacy reservations keep their daily limit and expire at exact times across a verified opening balance",async()=>{
  const book=ledger([...Array(197).fill(now-day),now-4*day,now-3*day,now-2*day]);
  const staging={ENVIRONMENT:"staging"};
  assert.deepEqual(await charge(book,"feedback",now,staging),{reason:"monthly",retryAt:now+30*day});
  assert.equal(await charge(book,"feedback",now+30*day,staging),true);
  const old=Array(400).fill(now-2*day);
  assert.equal(await charge(ledger(old),"chat"),"monthly");
  const env={...prod,AI_SPEND_OPENING:JSON.stringify({through:now-day,cents:1800})};
  const reconciled=ledger([...old.slice(0,-1),{at:now-1,weight:3}]);
  for(let i=0;i<9;i++)assert.equal(await charge(reconciled,"coding",now,env),true);
  assert.equal(await charge(reconciled,"coding",now,env),"monthly");
  assert.equal(await charge(reconciled,"chat",now,env),true);
  assert.equal(await charge(ledger(Array(96).fill(now-10)),"chat",now,env),"daily");
  assert.deepEqual(await charge(ledger(Array(96).fill(now-10)),"feedback"),{reason:"daily",retryAt:now+day-10});
  await assert.rejects(charge(ledger([now+1]),"chart"));
});

test("simultaneous calls cannot exceed the ceiling, double settle, or erase another request",async()=>{
  const book=ledger(Array(399).fill(now-day)), one=ticket(),two=ticket();
  assert.deepEqual(await Promise.all([one,two,ticket()].map(t=>book.reserveAssistant("chat",t))),[{at:now,prior:19_950_000_000},{at:now,prior:19_970_000_000},"monthly"]);
  assert.equal(await book.settleAssistant(crypto.randomUUID(),now,0),false);
  assert.equal(await book.settleAssistant(one.id,now,-1),false);
  assert.deepEqual(await Promise.all([book.settleAssistant(one.id,now,200),book.settleAssistant(one.id,now,0)]),[true,false]);
  assert.deepEqual(book.rows().map(r=>r.cost),[200,20_000_000]);
  assert.equal(await charge(book,"chat"),true);
  assert.equal(await charge(book,"chat"),"monthly");
  assert.equal(await charge(book,"coding",now+32*day),true);
  assert.equal(book.rows().length,1);
});

test("router, fallback and model settle separately, share one daily turn and never persist content",async()=>{
  const book=ledger(Array(95).fill(now-1));
  const plan={type:"procedure",area:"none",dataset:"none"};
  const output=text=>Response.json({...usage(mini,100,10),output:[{type:"message",content:[{type:"output_text",text}]}]});
  const calls=[Response.json({error:{}},{status:403}),output(JSON.stringify(plan)),output("Example answer")];
  const body={messages:[{role:"user",content:"Example question to route"}]};
  const result=await answer({PANEL_DB:book},body,"Example guide",async()=>calls.shift());
  assert.equal(result.content,"Example answer");
  assert.deepEqual(book.rows().map(r=>[r.kind,r.cost,r.daily]),[["decisions",0,true],["fallback",120000,false],["chat",120000,false]]);
  const usageSummary=await aiBudget(book,now,prod);
  assert.deepEqual(usageSummary.features[1],{feature:"Assistant routing",calls:2,spent:120000,held:0});
  assert.equal(usageSummary.daily,96);
  assert.doesNotMatch(JSON.stringify(book.rows()),/Example/);
  assert.equal(await charge(book,"feedback").then(r=>r.reason),"daily");
});

test("approval defers a report charge, with a paid router still counted once",async()=>{
  const book=ledger(),env={PANEL_DB:book};
  const body={messages:[{role:"user",content:"Give a report on recent wing activity"}]};
  const router=async()=>Response.json({...usage(decisions,300,0),
    answers:[{type:"choice",name:"route",choice:"report"},{type:"choice",name:"dataset",choice:"charts"}]});
  const {toolPlan}=await answer(env,body,"guide",router);
  assert.deepEqual(book.rows().map(r=>r.cost),[30000]);
  await runReport(env,toolPlan,{readCharts:async()=>({dashboard:{}})},async()=>Response.json({
    ...usage(mini,100,10),output:[{type:"message",content:[{type:"output_text",text:"Example"}]}]}));
  assert.deepEqual(book.rows().map(r=>[r.cost,r.daily]),[[30000,true],[120000,false]]);
  assert.equal((await aiBudget(book,now,prod)).features[0].feature,"Reports");
  await answer(env,{messages:[{role:"user",content:"How is our Wing doing?"}]},"guide",assert.fail);
  assert.equal(book.rows().length,2);
});

test("unknown charges stay reserved, definitive rejections clear, and paid invalid results count",async()=>{
  const book=ledger();
  const call=send=>requestAI({PANEL_DB:book},"chat",mini,"{}",send,500);
  await assert.rejects(call(async()=>{throw Error("offline");}));
  await call(async()=>Response.json({}));
  await call(async()=>Response.json({error:{}},{status:401}));
  await call(async()=>Response.json({error:{}},{status:503}));
  await call(async()=>Response.json({...usage(mini,200,10),status:"incomplete"}));
  assert.deepEqual(book.rows().map(r=>[r.cost,r.pending]),[[20000000,true],[20000000,true],[0,false],[20000000,true],[195000,false]]);
});

test("the next call sees the exact combined cost across every AI feature",async()=>{
  const book=ledger(),env={PANEL_DB:book};
  for(const kind of ["feedback","chart","design","coding","chat","decisions"]){
    const model=kind==="chat"?mini:kind==="decisions"?decisions:standard;
    await requestAI(env,kind,model,"{}",async()=>Response.json(usage(model,1000,model===decisions?0:50,500)),500);
  }
  assert.deepEqual(book.rows().map(e=>e.cost),[2_125_000,2_125_000,2_125_000,2_125_000,637_500,55_000]);
  assert.deepEqual(await book.reserveAssistant("feedback",ticket()),{at:now,prior:9_192_500});
});

test("monitor separates holds and actual spend without changing the rolling allowance",async()=>{
  const book=ledger([now-2*day,now-2*day,{at:now-day,weight:3}]);
  const env={...prod,AI_SPEND_OPENING:JSON.stringify({through:now-2*day,cents:7})};
  const spent=ticket();
  await reserve(book,now-100,"feedback",spent,env);
  await settle(book,spent.id,now-100,4_750_000);
  await reserve(book,now,"demo",ticket(),env);
  const before=structuredClone(book.rows());
  const result=await aiBudget(book,now,env);
  assert.deepEqual(result,{
    days:32,limit:20_000_000_000,spent:74_750_000,held:300_000_000,remaining:19_625_250_000,
    daily:2,dailyLimit:96,features:[
      {feature:"Feedback scans",calls:1,spent:4_750_000,held:0},
      {feature:"Demo scans",calls:1,spent:0,held:150_000_000},
      {feature:"Opening balance",calls:null,spent:70_000_000,held:0},
      {feature:"Earlier holds",calls:null,spent:0,held:150_000_000},
    ],
  });
  assert.deepEqual(book.rows(),before);
  const next=await reserve(book,now,"chat",ticket(),env);
  assert.equal(next.prior,result.limit-result.remaining);
  const empty=await aiBudget(book,now+32*day,env);
  assert.deepEqual(empty.features,[]);
  assert.equal(empty.remaining,empty.limit);
  assert.equal(book.rows().length,3);
});

test("earlier mixed calls stay separate and no ledger content leaks through unknown categories",async()=>{
  const book=ledger();
  await book.put("ai-cost:v2:100",["scan","mini","private value"].map((kind,i)=>({
    ...ticket(),kind,at:now,daily:true,cost:300-i,pending:false,
  })));
  const result=await aiBudget(book,now,prod);
  assert.deepEqual(result.features.map(row=>row.feature),["Earlier feedback scans","Earlier Assistant calls","Other AI"]);
  assert.doesNotMatch(JSON.stringify(result),/private value|[a-f0-9-]{36}/);
  assert.equal(result.spent,897);
});
