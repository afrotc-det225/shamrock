import React, {useState} from "react";
import {ClipboardCheck, History, Mail, Network} from "lucide-react";
import {api, displayDate} from "./api";
import {Heading, Status} from "./components";
import {ReceiptStatus, useReceipts} from "./receipts";
import OrganizationCatalog from "./OrganizationCatalog";
import {PageLink} from "./WorkspaceShell";
import "./system-tools.css";

const findings = {
  PEOPLE_MISSING_PROFILES: {label:"Cadets missing a directory profile", page:"Cadets", action:"Open cadet directory"},
  EVENTS_MISSING_DETAILS: {label:"Events missing details", page:"Events", action:"Review events"},
  EVENTS_MISSING_ROSTER: {label:"Events missing a roster", page:"Events", action:"Review event rosters"},
  FLIGHTS_MISSING_SQUADRON: {label:"Flights without a Squadron", page:"Semester planning", action:"Review Wing organization"},
};

const outcomes = {
  proposed: {label:"Preview only", hint:"Prepared for review. No changes applied."},
  complete: {label:"Saved"},
  applying: {label:"Save in progress", hint:"If the save was interrupted, retry the same change.", action:"Retry save"},
  continuing: {label:"Partly complete", hint:"Continue from the last saved step.", action:"Continue preparation"},
  retryable: {label:"Needs retry", hint:"Retry the original change to finish saving it.", action:"Retry save"},
  conflict: {label:"Needs review", hint:"The record changed. Reopen it and review a fresh change."},
  rejected: {label:"Rejected", hint:"Reopen the record and review the details before trying again."},
  cancelled: {label:"Cancelled"},
};

function historyTarget(summary) {
  // Older excusal summaries store the request ID as the target. Show the decision to the manager.
  if (summary.title === "Record excusal decision")
    return summary.changes?.find(change => change.field === "Decision")?.value;
  return summary.target;
}

function ChangeHistory({receipt, retry, busy}) {
  const [followUpOnly, setFollowUpOnly] = useState(false);
  const rows = receipt.rows || [];
  const followUp = rows.filter(row => outcomes[row.state]?.action || ["conflict", "rejected"].includes(row.state));
  const visibleRows = followUpOnly ? followUp : rows;
  return <section className="system-history" aria-labelledby="change-history">
    <h2 id="change-history"><History aria-hidden="true" size={20}/>Your change history</h2>
    <p>See whether the changes you prepared for review were saved, including event edits and attendance corrections. You can retry an interrupted save here.</p>
    <ReceiptStatus receipt={receipt}/>
    {receipt.rows?.length === 0 && <p className="system-empty">When you prepare a change for review, it will appear here.</p>}
    {rows.length > 0 && <label className="system-follow-up">
      <input type="checkbox" checked={followUpOnly} onChange={event => setFollowUpOnly(event.target.checked)}/>
      Needs follow-up only ({followUp.length})
    </label>}
    {rows.length > 0 && !visibleRows.length && <p className="system-empty">None of these changes need follow-up.</p>}
    {visibleRows.length > 0 && <ul className="system-history-list">
      {visibleRows.map(row => {
        const outcome = outcomes[row.state] ?? {label:"Status unavailable"};
        const target = historyTarget(row.summary);
        return <li key={row.id}>
          <div className="system-entry-record">
            <strong>{row.summary.title}</strong>
            {target && <span>{target}</span>}
            <small>Prepared {displayDate(row.created)}</small>
          </div>
          <div className="system-entry-outcome">
            <Status>{outcome.label}</Status>
            {outcome.hint && <small>{outcome.hint}</small>}
          </div>
          {outcome.action && <button type="button" disabled={busy} onClick={() => retry(row)}>{outcome.action}</button>}
        </li>;
      })}
    </ul>}
  </section>;
}

export default function SystemTools({snapshot, meta, history, receiptsDeferred, reportingTime, captureKey,
  retry, busy, navigate, mailAvailable, manageOrganization, notify, refresh, run}) {
  const receipt = useReceipts({history, receiptsDeferred, reportingTime, captureKey});
  const [check, setCheck] = useState(null);
  const [editingOrganization, setEditingOrganization] = useState(false);

  async function checkRecords() {
    setCheck({status:"loading"});
    try {
      const rows = meta.hosted ? (await api("/system/diagnostics")).diagnostics : snapshot?.diagnostics;
      if (!Array.isArray(rows)) throw new Error("Record checks unavailable");
      setCheck({status:"ready", rows});
    } catch {
      setCheck({status:"error"});
    }
  }

  return <div className="system-tools">
    <Heading title="System tools"/>
    <div className="system-tool-grid">
      <section className="system-tool">
        <ClipboardCheck aria-hidden="true"/>
        <h2>Record checks</h2>
        <p>Find missing cadet profiles, event details or rosters, and Flights without a Squadron.</p>
        <button type="button" data-guide-target="check-catalog" className="primary" disabled={check?.status === "loading"}
          onClick={checkRecords}>{check?.status === "loading" ? "Checking records…" : "Check records"}</button>
      </section>
      {check?.status === "error" && <p className="error system-check-result" role="alert">The record check could not finish. Select Check records to try again.</p>}
      {check?.status === "ready" && <section className="system-check-result" aria-label="Record check results">
        <p role="status">{check.rows.length ? "These records need attention." : "Record check complete. No issues found."}</p>
        {check.rows.length > 0 && <ul>{check.rows.map(({code, count}) => {
          const finding = findings[code];
          return <li key={code}><span>{finding?.label || "Other record issues"} <strong>({count})</strong></span>
            {finding && <PageLink workspace="leadership" title={finding.page} navigate={navigate}>{finding.action}</PageLink>}
          </li>;
        })}</ul>}
      </section>}
      {manageOrganization && <section className="system-tool">
        <Network aria-hidden="true"/>
        <h2>Flights and Squadrons</h2>
        <p>Add or rename Flights and Squadrons, assign a Flight to a Squadron, or retire a Flight.</p>
        <button type="button" onClick={() => setEditingOrganization(true)}>Edit organization</button>
      </section>}
      {mailAvailable && <section className="system-tool">
        <Mail aria-hidden="true"/>
        <h2>Outgoing mail</h2>
        <p>Check which notices the mail service accepted and which still need attention.</p>
        <PageLink workspace="leadership" title="Mail" navigate={navigate}>Open mail</PageLink>
      </section>}
    </div>
    <ChangeHistory receipt={receipt} retry={row => retry(row, receiptsDeferred ? receipt.retry : () => refresh(true))} busy={busy}/>
    {editingOrganization && <OrganizationCatalog onClose={() => setEditingOrganization(false)} onSaved={() => {
      setCheck(null);
      notify("Wing organization saved.");
      void run(() => refresh(true));
    }}/>}
  </div>;
}
