import React, {useState} from "react";
import {History} from "lucide-react";
import {displayDate} from "./api";
import {Heading, Status} from "./components";
import {ReceiptStatus, useReceipts} from "./receipts";
import SystemHealth from "./SystemHealth";
import "./system-tools.css";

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

const failureHints = {
  NOT_AUTHORIZED: "Semester preparation requires full administrator access or semester authority.",
  TRANSITION_CATALOG_INCOMPLETE: "Resolve missing Directory profiles or event details before preparing the semester.",
  TRANSITION_CAPTURE_CAPACITY: "The semester archive exceeds the capture limit. Contact the system maintainer.",
  PERMISSION_MANAGER_REQUIRED: "Ask a SHAMROCK permission manager to review this change.",
  PERMISSION_FENCE_REQUIRED: "Have a permission manager apply this change in the protected Directory sheet so SHAMROCK can verify Google access.",
  PERMISSION_REFRESH_PENDING: "Google access is still being verified. Reload the cadet and try again after the refresh completes.",
  DIRECTORY_EMAIL_IN_USE: "That school email is already on another account or cadet record. Verify the address before trying again.",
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
        const hint = failureHints[row.result?.failureCode] ??
          (row.state==="rejected" && row.summary.title==="Prepare semester"
            ? "Review the semester plan again. This attempt can’t be resumed." : outcome.hint);
        return <li key={row.id}>
          <div className="system-entry-record">
            <strong>{row.summary.title}</strong>
            {target && <span>{target}</span>}
            <small>Prepared {displayDate(row.created)}</small>
          </div>
          <div className="system-entry-outcome">
            <Status>{outcome.label}</Status>
            {hint && <small>{hint}</small>}
          </div>
          {outcome.action && <button type="button" disabled={busy} onClick={() => retry(row)}>{outcome.action}</button>}
        </li>;
      })}
    </ul>}
  </section>;
}

export default function SystemTools({history, receiptsDeferred, reportingTime, captureKey, retry, busy, navigate, canMonitor, refresh}) {
  const receipt = useReceipts({history, receiptsDeferred, reportingTime, captureKey});
  return <div className="system-tools">
    <Heading title="System tools"/>
    {canMonitor && <SystemHealth key={captureKey} navigate={navigate}/>}
    <ChangeHistory receipt={receipt} retry={row => retry(row, receiptsDeferred ? receipt.retry : () => refresh(true))} busy={busy}/>
  </div>;
}
