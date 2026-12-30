import test from "node:test";
import assert from "node:assert/strict";
import {pageMetric, recordMetric, analyticsSummary} from "../hosted/site-analytics.mjs";
import {accountUsage} from "../hosted/account-usage.mjs";

test("a rolling month counts distinct cadets and never emits their identifiers",()=>{
  const store=new Map(), kv={get:k=>store.get(k),put:(k,v)=>store.set(k,v)};
  const now=Date.UTC(2026,11,31), day=86400000;
  const hit=(cadet,age,ms=10,status=200)=>recordMetric(kv,{type:"api",cadet,ms,status},now-day*age);
  assert.equal(analyticsSummary(kv,now).state,"empty");
  hit("expired",30);
  hit("older",7);
  hit("returning",6);
  hit("returning",1);
  hit("new",0);
  hit("new",0,932,500);
  hit("denied",0,50,403);
  recordMetric(kv,pageMetric({page:"My attendance",workspace:"cadet",person:"private",paint:159,switchMs:70,ttfb:-100}),now);
  assert.equal(pageMetric({page:"other",workspace:"cadet"}),null);
  const summary=analyticsSummary(kv,now);
  assert.doesNotMatch(JSON.stringify([...store]),/expired|returning|older|denied|private/);
  assert.doesNotMatch(JSON.stringify(summary),/[a-f0-9]{32}/);
  assert.equal(summary.history.length,30);
  assert.deepEqual([1,7,30].map(n=>summary.periods[n].active),[1,2,3]);
  const today=summary.periods[1];
  assert.deepEqual(today.features,[["cadet/My attendance",1]]);
  assert.equal(today.errors,1);
  assert.equal(today.clientErrors,1);
  assert.equal(today.requests,3);
  assert.equal(today.ttfb,null);
  assert(today.paint>=159 && today.switchMs>=70 && today.p95>=932 && today.p50>=50 && today.p50<56);
  assert.equal(analyticsSummary(kv,now+day*31).periods[30].active,0);
});

test("Cloudflare quota windows use UTC and avoid returning provider identifiers",async()=>{
  const env={CF_ANALYTICS_ACCOUNT_ID:"account-fixture",CF_ANALYTICS_DATABASE_ID:"main-fixture",CF_ANALYTICS_TOKEN:"test"};
  const now=Date.UTC(2026,11,31,23,59);
  const row=(date,actionType,requests)=>({dimensions:{date,actionType},sum:{requests}});
  const db=(databaseId,size)=>({dimensions:{databaseId},max:{databaseSizeBytes:size}});
  const fetcher=async (url,options)=>{
    assert.equal(options.redirect,"manual");
    const {variables,query}=JSON.parse(options.body);
    assert.equal(variables.end,"2026-12-31");
    if(query.includes("AccountUsage")) assert.equal(variables.start,"2026-12-01");
    return Response.json({data:{viewer:{accounts:[{
      kv:[row(variables.end,"read",10),row(variables.start,"read",7),row(variables.end,"write",5)],
      workers:[row(variables.end,"",0)],cpu:[{quantiles:{cpuTimeP99:1234}}],
      databases:[db("main-fixture",18),db("other-fixture",5)]
    }]}}});
  };
  const usage=await accountUsage(env,now,fetcher);
  assert.deepEqual(usage.kvRead,{today:10,month:17});
  assert.deepEqual(usage.kvWrite,{today:5,month:5});
  assert.deepEqual(usage.workers,{today:0,month:0});
  assert.equal(usage.database,18);
  assert.equal(usage.d1Bytes,23);
  assert.equal(usage.cpu,1.234);
  assert.equal(usage.objects,null);
  assert.doesNotMatch(JSON.stringify(usage),/fixture/);
  assert.equal(await accountUsage({},now,fetcher),undefined);
  assert.equal((await accountUsage(env,now,async()=>Response.json({errors:[{}]}))).read,null);
});
