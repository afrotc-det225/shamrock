const range="filter:{date_geq:$start,date_leq:$end}";
const counters=`query AccountUsage($account:string!, $start:Date!, $end:Date!) {
  viewer { accounts(filter:{accountTag:$account}) {
    workers:workersInvocationsAdaptive(limit:31, ${range}) {dimensions{date} sum{requests}}
    d1:d1AnalyticsAdaptiveGroups(limit:31, ${range}) {dimensions{date} sum{rowsRead rowsWritten}}
    objects:durableObjectsInvocationsAdaptiveGroups(limit:31, ${range}) {dimensions{date} sum{requests}}
    kv:kvOperationsAdaptiveGroups(limit:200, ${range}) {dimensions{date actionType} sum{requests}}
  } }
}`;
const resources=`query ResourceUsage($account:string!, $end:Date!) {
  viewer { accounts(filter:{accountTag:$account}) {
    cpu:workersInvocationsAdaptive(limit:1,filter:{date:$end,scriptName:"shamrock"}) {quantiles{cpuTimeP99}}
    databases:d1StorageAdaptiveGroups(limit:100,filter:{date:$end}) {dimensions{databaseId} max{databaseSizeBytes}}
    namespaces:kvStorageAdaptiveGroups(limit:100,filter:{date:$end}) {dimensions{namespaceId} max{byteCount}}
  } }
}`;

async function queryCloudflare(fetcher,token,query,variables) {
  try {
    const response=await fetcher("https://api.cloudflare.com/client/v4/graphql",{
      method:"POST",redirect:"manual",signal:AbortSignal.timeout(5000),
      headers:{authorization:"Bearer "+token,"content-type":"application/json"},
      body:JSON.stringify({query,variables}),
    });
    if(!response.ok) return null;
    const result=await response.json();
    return result.errors?.length ? null : result.data?.viewer?.accounts?.[0];
  } catch { return null; }
}

const valid=value=>Number.isFinite(value) && value>=0;
function total(rows,field) {
  if(!Array.isArray(rows) || !rows.length || rows.length>=100 || rows.some(r=>!valid(r?.max?.[field]))) return null;
  return rows.reduce((n,r)=>n+r.max[field],0);
}

export async function accountUsage(env, now=Date.now(), fetcher=fetch) {
  const {CF_ANALYTICS_ACCOUNT_ID:account,CF_ANALYTICS_TOKEN:token}=env;
  if(!account || !token) return undefined;
  const end=new Date(now).toISOString().slice(0,10), start=end.slice(0,8)+"01";
  const [usage,storage]=await Promise.all([
    queryCloudflare(fetcher,token,counters,{account,start,end}),
    queryCloudflare(fetcher,token,resources,{account,end}),
  ]);
  function count(rows,field,action) {
    if(!Array.isArray(rows) || !rows.length || rows.length>=200) return null;
    let today=0, month=0;
    for(const row of rows) {
      const day=row?.dimensions?.date, n=row?.sum?.[field];
      if(!valid(n) || typeof day!=="string" || day<start || day>end) return null;
      if(action && row.dimensions.actionType!==action) continue;
      if(day===end) today+=n;
      month+=n;
    }
    return {today,month};
  }
  const cpu=storage?.cpu?.[0]?.quantiles?.cpuTimeP99;
  const database=storage?.databases?.find?.(r=>r?.dimensions?.databaseId===env.CF_ANALYTICS_DATABASE_ID)?.max?.databaseSizeBytes;
  return {date:end,workers:count(usage?.workers,"requests"),read:count(usage?.d1,"rowsRead"),
    written:count(usage?.d1,"rowsWritten"),objects:count(usage?.objects,"requests"),
    kvRead:count(usage?.kv,"requests","read"),kvWrite:count(usage?.kv,"requests","write"),
    kvList:count(usage?.kv,"requests","list"),kvDelete:count(usage?.kv,"requests","delete"),
    cpu:valid(cpu) ? cpu/1000 : null,database:valid(database) ? database : null,
    d1Bytes:total(storage?.databases,"databaseSizeBytes"),kvBytes:total(storage?.namespaces,"byteCount")};
}
