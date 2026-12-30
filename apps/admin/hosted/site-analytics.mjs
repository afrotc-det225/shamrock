import {createHmac,randomBytes} from "node:crypto";
import {workspaceDocuments} from "../src/page-url.js";

const dayMs=86400000, days=30;
const date=index=>new Date(index*dayMs).toISOString().slice(0,10);
const slot=index=>"metrics:day:"+(index%days);
const routes=workspaceDocuments();

// Only the route catalog and bounded numeric timings may enter a view aggregate.
export function pageMetric(input) {
  const route=routes.find(r=>r.workspace===input?.workspace && r.page===input?.page);
  if(!route) return null;
  const timing=value=>Number.isSafeInteger(value) && value>=0 && value<=120000 ? value : null;
  return {type:"view",feature:route.workspace+"/"+route.page,ttfb:timing(input.ttfb),paint:timing(input.paint),switchMs:timing(input.switchMs)};
}

// Round up to fixed logarithmic buckets. Even outliers take bounded space.
function observe(histogram,value) {
  if(!Number.isFinite(value) || value<0) return;
  const bucket=Math.ceil(1.1**Math.ceil(Math.log(Math.min(120000,Math.max(1,value)))/Math.log(1.1)));
  histogram[bucket]=(histogram[bucket]||0)+1;
}
function percentile(histogram,fraction) {
  let rank=Math.ceil(Object.values(histogram).reduce((sum,n)=>sum+n,0)*fraction);
  for(const key of Object.keys(histogram)) if((rank-=histogram[key])<=0) return Number(key);
  return null;
}

const empty=()=>({cadets:{},features:{},api:{},paint:{},switchMs:{},ttfb:{},requests:0,errors:0,clientErrors:0,views:0});
export function recordMetric(kv,event,now=Date.now()) {
  const index=Math.floor(now/dayMs), key=slot(index);
  let day=kv.get(key);
  if(day?.date!==date(index)) {
    day={...empty(),date:date(index)};
    if(!kv.get("metrics:start")) kv.put("metrics:start",day.date);
  }
  if(event.type==="api") {
    day.requests++;
    if(event.status>=500) day.errors++;
    else if(event.status>=400) day.clientErrors++;
    observe(day.api,event.ms);
    if(event.cadet && event.status<400) {
      let secret=kv.get("metrics:key");
      if(!secret) {
        secret=randomBytes(32).toString("hex");
        kv.put("metrics:key",secret);
      }
      const digest=createHmac("sha256",secret).update(event.cadet).digest("hex").slice(0,32);
      day.cadets[digest]=true;
    }
  } else if(event.type==="view") {
    day.views++;
    day.features[event.feature]=(day.features[event.feature]||0)+1;
    observe(day.paint,event.paint);
    observe(day.switchMs,event.switchMs);
    observe(day.ttfb,event.ttfb);
  } else return;
  kv.put(key,day);
}

function aggregate(records) {
  const total=empty();
  for(const record of records) {
    Object.assign(total.cadets,record.cadets);
    for(const metric of ["requests","errors","clientErrors","views"]) total[metric]+=record[metric];
    for(const metric of ["features","api","paint","ttfb","switchMs"]) {
      for(const [key,value] of Object.entries(record[metric])) total[metric][key]=(total[metric][key]||0)+value;
    }
  }
  return {active:Object.keys(total.cadets).length,views:total.views,requests:total.requests,
    errors:total.errors,clientErrors:total.clientErrors,p50:percentile(total.api,.5),p95:percentile(total.api,.95),
    paint:percentile(total.paint,.5),switchMs:percentile(total.switchMs,.5),ttfb:percentile(total.ttfb,.5),
    features:Object.entries(total.features).sort((a,b)=>b[1]-a[1])};
}

export function analyticsSummary(kv,now=Date.now()) {
  const today=Math.floor(now/dayMs);
  const start=kv.get("metrics:start");
  if(!start) return {state:"empty"};
  const records=[];
  for(let i=today-days+1;i<=today;i++) {
    if(date(i)<start) continue;
    const record=kv.get(slot(i));
    records.push(record?.date===date(i) ? record : {...empty(),date:date(i)});
  }
  const history=records.map(day=>{
    const {features,...totals}=aggregate([day]);
    return {date:day.date,...totals};
  });
  return {state:"ready",start,history,periods:Object.fromEntries([1,7,30].map(n=>[n,aggregate(records.slice(-n))]))};
}
