import React from "react";

// Both plan comparisons use the same account, with different time windows.
const counters = [
  ["Worker requests","workers",100000,10e6],
  ["D1 rows read","read",5e6,25e9],
  ["D1 rows written","written",100000,50e6],
  ["KV keys read","kvRead",100000,10e6],
  ["KV keys written","kvWrite",1000,1e6],
  ["KV lists","kvList",1000,1e6],
  ["KV deletes","kvDelete",1000,1e6],
  ["Durable Object requests","objects",100000,1e6],
];

const resources = [
  ["D1 maximum per database","database",500e6,10e9],
  ["D1 maximum per account","d1Bytes",5e9,1e12],
  ["D1 storage included","d1Bytes",5e9,5e9],
  ["KV storage included","kvBytes",1e9,1e9],
  ["CPU per request","cpu",10,30000],
];

const number=n=>n.toLocaleString("en-US",{maximumFractionDigits:2});
function format(n,key) {
  if(key==="cpu") return n>=1000 ? number(n/1000)+" s" : number(n)+" ms";
  const [base,unit]=[[1e12,"TB"],[1e9,"GB"],[1e6,"MB"],[1e3,"KB"],[1,"B"]].find(([b])=>n>=b || b===1);
  return number(n/base)+" "+unit;
}
const allowance=n=>n>=1e9 ? number(n/1e9)+" billion" : n>=1e6 ? number(n/1e6)+" million" : number(n);

const sources = [
  ["Workers pricing", "workers/platform/pricing"],
  ["Workers limits", "workers/platform/limits"],
  ["D1 pricing", "d1/platform/pricing"],
  ["D1 limits", "d1/platform/limits"],
  ["KV", "kv/platform/pricing"],
  ["Durable Objects", "durable-objects/platform/pricing"],
];

function PlanTable({ title, rows, usage, metered = false }) {
  return (
    <table aria-label={title}>
      <thead>
        <tr>
          <th scope="col">{title}</th>
          <th scope="col">{metered ? <>Today<small>Free daily limit</small></> : "Free"}</th>
          <th scope="col">{metered ? <>This month<small>Paid allowance</small></> : "Paid"}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([name,key,free,paid]) => (
          <tr key={name}>
            <th scope="row">{name}{key==="cpu" && <small>SHAMROCK p99</small>}</th>
            {[free,paid].map((limit,i)=>{
              const used=metered ? usage?.[key]?.[i ? "month" : "today"] : usage?.[key];
              const label=metered ? allowance(limit) : format(limit,key);
              return <td key={i}>
                {used==null ? <small>Unavailable</small> : <>
                  <strong>{metered ? number(used) : format(used,key)}</strong>
                  <progress aria-label={name+(i ? " paid" : " free")} value={Math.min(used,limit)} max={limit}
                    aria-valuetext={number(100*used/limit)+"%"} className={used>=limit ? "over" : ""}/>
                </>}
                <small>{label}{key==="cpu" && i===1 ? " default, 5 min max" : ""}</small>
              </td>;
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function CloudflareLimits({usage}) {
  return (
    <section className="cloudflare-limits" aria-labelledby="cloudflare-limits">
      <h3 id="cloudflare-limits">Cloudflare limits</h3>
      <div className="cloudflare-plans">
        <PlanTable title="Account usage" rows={counters} usage={usage} metered />
        <PlanTable title="Storage and CPU" rows={resources} usage={usage} />
      </div>
      <p>Cloudflare estimates use UTC days and calendar months. Billing dates may differ. Storage uses today’s peak per resource.</p>
      <nav aria-label="Cloudflare documentation">
        {sources.map(([label, path]) => (
          <a key={path} href={`https://developers.cloudflare.com/${path}/`} target="_blank" rel="noreferrer">{label}</a>
        ))}
      </nav>
    </section>
  );
}
