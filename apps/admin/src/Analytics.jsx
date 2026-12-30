import React, {useState} from "react";
import {ExternalLink} from "lucide-react";
import {pageLabel} from "./site-navigation";

const number=n=>n.toLocaleString("en-US");
const ms=n=>n==null ? "No samples" : n>=1000 ? (n/1000).toFixed(2)+" s" : number(n)+" ms";
const date=day=>new Date(day+"T00:00:00Z").toLocaleDateString("en-US",{month:"short",day:"numeric",timeZone:"UTC"});
const metrics=[
  ["active","Active cadets"],["views","Page views"],["requests","API requests"],
  ["paint","First contentful paint",ms],["switchMs","Page switch",ms],["ttfb","First byte",ms],["p50","API median",ms],
  ["p95","API p95",ms],["errors","Server errors"],["clientErrors","Client errors"],
];

function Trend({days}) {
  const [key,select]=useState("active");
  const [,label,format=number]=metrics.find(item=>item[0]===key);
  const maximum=Math.max(1,...days.map(day=>day[key]??0));
  const [focus,setFocus]=useState(null);
  const point=days.find(day=>day.date===focus) || days.at(-1);
  const value=day=>date(day.date)+", "+(day[key]==null ? "No samples" : format(day[key]));
  return <div className="analytics-trend">
    <div>
      <select aria-label="Daily trend" value={key} onChange={e=>select(e.target.value)}>
        {metrics.map(([metric,name])=><option key={metric} value={metric}>{name}</option>)}
      </select>
      <span>{value(point)}</span>
    </div>
    <div role="group" aria-label={label+" by day"} className="analytics-bars" onMouseLeave={()=>setFocus(null)}>
      {days.map(day=><button type="button" key={day.date} aria-label={value(day)} aria-pressed={point===day}
        onFocus={()=>setFocus(day.date)} onMouseEnter={()=>setFocus(day.date)} onClick={()=>setFocus(day.date)}>
        {day[key]!=null && <span style={{height:day[key]*100/maximum+"%"}}/>}
      </button>)}
    </div>
    <div><small>{date(days[0].date)}</small><small>{date(days.at(-1).date)}</small></div>
  </div>;
}

function Summary({data}) {
  const [period,setPeriod]=useState(7);
  const current=data.periods[period], days=data.history.slice(-period);
  const rate=errors=>current.requests ? (100*errors/current.requests).toLocaleString("en-US",{maximumFractionDigits:2})+"%" : "";
  return <>
    <div className="analytics-header">
      <div className="analytics-period" role="group" aria-label="Analytics period">
        {[[1,"Today"],[7,"7 days"],[30,"30 days"]].map(([n,name])=>
          <button key={n} type="button" aria-pressed={period===n} onClick={()=>setPeriod(n)}>{name}</button>)}
      </div>
      <small>{days.length<period ? "Collecting since "+date(data.start) : days.length===1 ? date(days[0].date) :
        date(days[0].date)+" to "+date(days.at(-1).date)} UTC</small>
    </div>
    <dl className="analytics-counts">
      {metrics.slice(0,3).map(([key,name])=><div key={key}><dt>{name}</dt><dd>{number(current[key])}</dd></div>)}
    </dl>
    <div className="analytics-grid">
      <div>
        {days.length>1 && <Trend days={days}/>}
        <h4>Most viewed</h4>
        {current.features.length===0 && <p>No page views yet.</p>}
        <ol>{current.features.slice(0,6).map(([key,count])=>{
          const [workspace,page]=key.split("/");
          return <li key={key}><span>{pageLabel(page)} <small>{workspace==="cadet"?"Personal":"Leadership"}</small></span>
            <strong>{number(count)}</strong></li>;
        })}</ol>
      </div>
      <div>
        <h4>Performance</h4>
        <dl>{[["First byte","ttfb"],["First contentful paint","paint"],["Page switch","switchMs"],["API response","p50"],["API response","p95"]].map(([label,key])=>
          <div key={key}><dt>{label} <small>{key==="p95"?"95th percentile":"Median"}</small></dt><dd>{ms(current[key])}</dd></div>)}</dl>
        <h4>API errors</h4>
        <dl>{[["Server","5xx","errors"],["Client","4xx","clientErrors"]].map(([label,code,key])=>
          <div key={key}><dt>{label} <small>{code}</small></dt><dd>{number(current[key])} <small>{current.requests ? "("+rate(current[key])+")" : ""}</small></dd></div>)}</dl>
      </div>
    </div>
  </>;
}

export default function Analytics({usage}) {
  const data=usage?.analytics;
  return <section aria-labelledby="site-analytics" className="site-analytics">
    <div className="analytics-header"><h3 id="site-analytics">Analytics</h3>
      <a href="https://dash.cloudflare.com/?to=/:account/web-analytics" target="_blank" rel="noreferrer">
        Cloudflare Web Analytics <ExternalLink size={14} aria-hidden="true"/>
      </a>
    </div>
    {data?.state==="ready" ? <Summary data={data}/> :
      <p>{!usage ? "Loading analytics…" : data?.state==="empty" ? "Waiting for the first signed-in activity." : "Analytics unavailable."}</p>}
  </section>;
}
