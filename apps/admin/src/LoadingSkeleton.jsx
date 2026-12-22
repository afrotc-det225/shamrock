import React from "react";
import "./loading.css";
import {pageLabel} from "./site-navigation";
import {Select, Table} from "./components";
import {columnLabel, initialColumns} from "./directory-columns";
import {tableZoomPercent} from "./TableZoom";

const layouts = {
  Overview: "dashboard",
  Events: "schedule",
  Cadets: "directory",
  Excusals: "queue",
  Feedback: "queue",
  "Attendance reviews": "queue",
  Leadership: "chart",
  Attendance: "matrix",
  History: "matrix",
  "My Flight": "roll-call",
  "My attendance": "personal-attendance",
  "Submit attendance": "form",
  "My profile": "form",
  "Signature Block": "form",
  "Create profile": "form",
  "My feedback": "requests",
  "My excusals": "requests",
  "Semester planning": "form",
  Assistant: "chat",
  System: "system",
  Mail: "schedule",
};

function Lines({count = 3}) {
  return Array.from({length:count}, (_, index) => <i className="skeleton-block" key={index}/>);
}

export function SkeletonStatus({label, children, className}) {
  return <div className={className} role="status" aria-label={label}>
    <span className="skeleton-status">{label}</span>
    <div aria-hidden="true">{children}</div>
  </div>;
}

export function SkeletonTable({columns = 3, rows = 6}) {
  return <div className="skeleton-table" data-columns={columns}>
    {Array.from({length:rows + 1}, (_, index) => <div key={index}><Lines count={columns}/></div>)}
  </div>;
}

function DirectorySkeleton({member}) {
  const columns = initialColumns(member);
  const hasCadet = columns.includes("cadet");
  const keys = hasCadet && !member ? [...columns, ""] : columns;
  return (
    <Table zoom={tableZoomPercent("cadets") / 100}
      className={hasCadet ? "cadet-roster with-cadet" : "cadet-roster"}
      headers={keys.map(key => key ? columnLabel(key) : "")}>
      {Array.from({length:6}, (_, index) => (
        <tr className="directory-skeleton-row" key={index}>
          {keys.map(key => <td key={key}><i className="skeleton-block"/></td>)}
        </tr>
      ))}
    </Table>
  );
}

export function SkeletonFields() {
  return <div className="skeleton-fields">
    {[0,1,2,3].map(index => <div key={index}><Lines count={2}/></div>)}
  </div>;
}

export function SkeletonMetrics({count = 2}) {
  return <div className="skeleton-metrics">
    {Array.from({length:count}, (_, index) => <div key={index}><Lines count={2}/></div>)}
  </div>;
}

export function SkeletonPlots() {
  return <div className="skeleton-panels">
    {[0,1].map(index => <div key={index}>
      <i className="skeleton-block"/>
      <div className="skeleton-plot"><Lines count={5}/></div>
    </div>)}
  </div>;
}

export function FlightEventLoading({picker = true}) {
  return <>
    {picker && <select className="flight-event-select" aria-label="Flight attendance event" disabled>
      <option>Follow current event</option>
    </select>}
    <p className="flight-event-meta" aria-hidden="true"><span className="skeleton-block flight-time-placeholder"/></p>
    <SkeletonStatus label="Loading Flight attendance"><SkeletonTable columns={2} rows={5}/></SkeletonStatus>
  </>;
}

export function PageSkeleton({page, progress, onCancel, member = false}) {
  const layout = page ? layouts[page] || "list" : "dashboard";
  const title = pageLabel(page === "History" ? "Attendance" : page);
  const columns = ({matrix:7, queue:5, "roll-call":2, "personal-attendance":2})[layout] || 4;
  if(member && page==="Submit attendance")return <section className="page-skeleton" data-layout="form" data-page={page}>
    <span role="status" className="skeleton-status">Loading {title}</span>
    <div className="cadet-form"><Select label="Event type" value="" disabled options={[{value:"",label:"Select an event type"}]}/></div>
  </section>;
  if(member && page==="My Flight")return <section className="page-skeleton flight-roll" data-page={page}>
    <header><h2>Flight attendance</h2></header><FlightEventLoading/>
  </section>;
  return <section className="page-skeleton" data-layout={layout} data-page={page}>
    <SkeletonStatus label={progress?.stage || (title ? `Loading ${title}` : "Checking access to SHAMROCK")}>
      {!title && <div className="skeleton-title skeleton-block"/>}
      {layout === "dashboard" && <SkeletonMetrics count={5}/>}
      {layout === "personal-attendance" && <dl className="personal-credit">
        {["Overall","LLAB"].map(label=><div key={label}><dt>{label}</dt><dd><i className="credit-placeholder skeleton-block"/></dd></div>)}
      </dl>}
      {layout === "dashboard" && <div className="skeleton-panels">
        <div><SkeletonMetrics/></div><div><Lines/></div>
      </div>}
      {["list","schedule","directory","queue","matrix","chart","roll-call"].includes(layout) && <div className="skeleton-toolbar"><Lines count={2}/></div>}
      {layout === "chart" && <div className="skeleton-chart">
        <i className="skeleton-block"/><i className="skeleton-block"/>
        <div><Lines/></div>
      </div>}
      {layout === "directory" && <DirectorySkeleton member={member}/>}
      {["list","schedule","queue","matrix","personal-attendance","requests","roll-call","system"].includes(layout) &&
        <SkeletonTable columns={columns}/>}
      {page === "Overview" && <div className="skeleton-plots"><SkeletonPlots/></div>}
      {(layout === "form" || layout === "requests") && <SkeletonFields/>}
      {layout === "chat" && <div className="skeleton-chat"><Lines/></div>}
    </SkeletonStatus>
    {progress?.total > 0 && <progress aria-label="Record groups loaded" value={progress.completed} max={progress.total}/>}
    {onCancel && <button className="skeleton-cancel" type="button" onClick={onCancel}>Cancel</button>}
  </section>;
}
