import {PanelError} from "../errors.mjs";

// Prices in integer billionths of a dollar per token, standard processing.
// The router uses Decisions pricing, not the Responses price for this model.
// https://developers.openai.com/api/docs/guides/decisions#pricing-and-availability
// https://developers.openai.com/api/docs/models/gpt-5.4 and gpt-5.4-mini
const dollar=1_000_000_000, day=86_400_000, days=32, dailyLimit=96;
const budgetLimit=env=>(env.ENVIRONMENT==="production"?20:10)*dollar;
export const fullModel="gpt-5.4-2026-03-05";
export const miniModel="gpt-5.4-mini-2026-03-17";
export const routerModel="gpt-6-luna";
const prices={
  [fullModel]:{input:2500,read:250,write:2500,output:15000},
  [miniModel]:{input:750,read:75,write:750,output:4500},
  [routerModel]:{input:100,read:10,write:125,output:0},
};
const count=n=>Number.isSafeInteger(n) && n>=0;
export function usageCost(model,data){
  const usage=data?.usage;
  if(!Object.hasOwn(prices,model) || data?.model!==model || !usage ||
      (data.service_tier!=null && data.service_tier!=="default"))return null;
  const {input_tokens:input,output_tokens:output,total_tokens:total,input_tokens_details:details}=usage;
  const {cached_tokens:read=0,cache_write_tokens:write=0}=details ?? {};
  if(![input,output,read,write].every(count) || !input || read+write>input ||
      input>272000 || output>128000 || total!==input+output)return null;
  const rate=prices[model];
  // Reasoning tokens are included in output. Reads and writes are part of input.
  return (input-read-write)*rate.input+read*rate.read+write*rate.write+output*rate.output;
}

// Temporary ceilings based on the server's byte, image and output bounds.
// No caller supplies a price. Each model call gets its own receipt.
const miniCall={model:miniModel,cents:2};
const photoCall={model:fullModel,cents:15,photo:true};
const holds={
  decisions:{model:routerModel,cents:1,feature:"Assistant routing"},
  fallback:{...miniCall,feature:"Assistant routing"},
  chat:{...miniCall,feature:"Assistant chat"},
  reports:{...miniCall,feature:"Reports"},
  records:{...miniCall,feature:"Directory and records"},
  access:{...miniCall,feature:"Wing access"},
  analysis:{...miniCall,feature:"Table analysis"},
  design:{model:fullModel,cents:7,feature:"Technical planning"},
  coding:{model:fullModel,cents:20,feature:"Code changes"},
  chart:{model:fullModel,cents:20,feature:"OPLAN charts"},
  feedback:{...photoCall,feature:"Feedback scans"},
  demo:{...photoCall,feature:"Demo scans"},
};
const prefix="ai-cost:v2:";
const bucket=at=>prefix+Math.floor(at/day);
const receiptId=id=>typeof id==="string" && /^[0-9a-f-]{36}$/.test(id);

// The old deployment stored timestamps and five-cent weights only. Reconcile
// the verified part against a private project spend snapshot. Apply it to the
// newest entries first so none of the total drops out of the window early.
// Later and unverified holds keep their original amounts until expiry.
function legacyUsage(entries,now,opening){
  if(!Array.isArray(entries) || entries.length>400)throw Error("Invalid AI ledger");
  let through=-1, remaining=0;
  if(opening){
    const snapshot=JSON.parse(opening);
    if(!count(snapshot.through) || snapshot.through>now || !count(snapshot.cents) ||
        !snapshot.cents || snapshot.cents>2000)throw Error("Invalid AI opening balance");
    through=snapshot.through;
    remaining=snapshot.cents*dollar/100;
  }
  const rows=entries.map(e=>typeof e==="number"?{at:e,weight:1}:e);
  if(rows.some(e=>!count(e?.at) || e.at>now || ![1,3].includes(e.weight)))throw Error("Invalid AI reservation");
  return rows.filter(e=>e.at>now-days*day).sort((a,b)=>b.at-a.at).map(e=>{
    let cost=e.weight*dollar/20;
    if(e.at<=through){
      cost=Math.min(cost,remaining);
      remaining-=cost;
    }
    return {at:e.at,cost,daily:!e.continuation,pending:e.at>through};
  });
}

async function activeUsage(tx,now,env,prune){
  const legacy=await tx.get("assistant-reservations-v1");
  const rows=legacyUsage(legacy ?? [],now,env.ENVIRONMENT==="production" && env.AI_SPEND_OPENING);
  // Day-sized keys keep a full 32-day ledger well below the per-value
  // Durable Object limit. Expiration still uses exact request timestamps.
  const batches=await tx.list({prefix});
  for(const [key,batch] of batches){
    if(!Array.isArray(batch) || batch.some(e=>!count(e?.at) || e.at>now ||
        bucket(e.at)!==key || !count(e.cost) || !receiptId(e.id) || !receiptId(e.turn)))
      throw Error("Invalid AI metering data");
    const live=batch.filter(e=>e.at>now-days*day);
    if(prune && live.length!==batch.length){
      if(live.length)await tx.put(key,live);
      else await tx.delete(key);
    }
    rows.push(...live);
  }
  return {rows,batches,recent:rows.filter(e=>e.daily && e.at>now-day)};
}

// Read the same snapshot as admission without pruning or making a reservation.
// Return only aggregate amounts and reviewed labels, never the ledger itself.
export async function aiBudget(storage,now,env){
  return storage.transaction(async tx=>{
    const {rows,recent}=await activeUsage(tx,now,env,false);
    const limit=budgetLimit(env), totals=new Map();
    let spent=0, held=0;
    for(const row of rows){
      const legacy=!row.id;
      if(legacy && !row.cost)continue;
      // Earlier receipts combined all mini requests and both scan paths.
      const feature=legacy ? (row.pending?"Earlier holds":"Opening balance") :
        row.kind==="scan" ? "Earlier feedback scans" : row.kind==="mini" ? "Earlier Assistant calls" :
        Object.hasOwn(holds,row.kind) ? holds[row.kind].feature : "Other AI";
      const group=totals.get(feature) ?? {feature,calls:legacy?null:0,spent:0,held:0};
      if(!legacy)group.calls++;
      if(row.pending){group.held+=row.cost;held+=row.cost;}
      else {group.spent+=row.cost;spent+=row.cost;}
      totals.set(feature,group);
    }
    const features=[...totals.values()].sort((a,b)=>
      Number(a.calls===null)-Number(b.calls===null) || b.spent-a.spent || b.held-a.held || a.feature.localeCompare(b.feature));
    return {days,limit,spent,held,remaining:Math.max(0,limit-spent-held),daily:recent.length,dailyLimit,features};
  });
}

export async function reserve(storage,now,kind,{id,turn},env){
  if(!Object.hasOwn(holds,kind) || !receiptId(id) || !receiptId(turn))return false;
  const limit=budgetLimit(env);
  const cost=holds[kind].cents*dollar/100;
  return storage.transaction(async tx=>{
    const {rows,batches,recent}=await activeUsage(tx,now,env,true);
    if(rows.some(e=>e.id===id))return false;
    // A routed reply (including a fallback or one approved report) counts
    // once per day. Each coding round starts a new turn.
    const daily=!rows.some(e=>e.turn===turn && e.daily && e.at>now-day);
    const prior=rows.reduce((n,e)=>n+e.cost,0);
    let excess=prior+cost-limit;
    if(excess>0 || (daily && recent.length>=dailyLimit)){
      const reason=excess>0?"monthly":"daily";
      if(!holds[kind].photo)return reason;
      let retryAt=now;
      for(const row of rows.sort((a,b)=>a.at-b.at)){
        if(excess<=0)break;
        excess-=row.cost;
        retryAt=row.at+days*day;
      }
      if(recent.length>=dailyLimit)retryAt=Math.max(retryAt,recent.sort((a,b)=>a.at-b.at)[recent.length-dailyLimit].at+day);
      return {reason,retryAt};
    }
    const key=bucket(now);
    await tx.put(key,[...(batches.get(key) ?? []),{at:now,cost,kind,id,turn,daily,pending:true}]);
    return {at:now,prior};
  });
}

export async function settle(storage,id,at,cost){
  if(!receiptId(id) || !count(at) || !count(cost) || cost>5*dollar)return false;
  return storage.transaction(async tx=>{
    const key=bucket(at);
    const batch=await tx.get(key);
    const row=batch?.find(e=>e.id===id && e.at===at && e.pending);
    if(!row)return false;
    // Record the full cost even if the provider exceeded the expected bound.
    row.cost=cost;
    row.pending=false;
    await tx.put(key,batch);
    return true;
  });
}

function capacityError(reason){
  return new PanelError("ASSISTANT_LIMIT",reason==="daily" ? "The daily Assistant allowance is used. Capacity returns as earlier requests expire." :
    reason==="monthly" ? "The shared 32-day Assistant budget is used. Capacity returns as earlier requests expire." :
    "The Assistant could not verify its spending allowance.",429);
}

// All provider calls, including router retries, go through this boundary.
// Settle before parsing output so a paid but unusable answer is still counted.
export async function requestAI(env,kind,model,body,send,timeout,onLimit=capacityError){
  if(!Object.hasOwn(holds,kind) || holds[kind].model!==model)throw onLimit(null);
  const id=crypto.randomUUID(), db=env.PANEL_DB;
  const receipt=await db.reserveAssistant(kind,{id,turn:env.aiTurn ?? id});
  if(!count(receipt?.at) || !count(receipt.prior))throw onLimit(receipt);
  const endpoint=kind==="decisions"?"decisions":"responses";
  const response=await send("https://api.openai.com/v1/"+endpoint,{
    method:"POST",redirect:"manual",signal:AbortSignal.timeout(timeout),
    headers:{Authorization:"Bearer "+env.ASSISTANT_KEY,"Content-Type":"application/json"},body,
  });
  const data=await response.json().catch(()=>null);
  let cost=usageCost(model,data);
  // A definite rejection did not run inference. Ambiguous failures, timeouts
  // and missing usage retain the hold rather than assuming zero spend.
  if(!data?.usage && [400,401,403,404,413,422,429].includes(response.status))cost=0;
  if(cost!==null){
    try{
      if(await db.settleAssistant(id,receipt.at,cost))
        console.info("SHAMROCK_AI cost",kind,cost,receipt.prior);
    }catch{ /* Preserve a paid answer and leave its ceiling in place. */ }
  }
  return {ok:response.ok,status:response.status,data};
}
