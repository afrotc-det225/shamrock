import React, { useEffect, useState } from "react";
import { Empty, Heading, Table } from "./components";
import { SkeletonStatus, SkeletonTable } from "./LoadingSkeleton";
import { api, displayDate } from "./api";

const statuses = {
  queued: { label: "Queued", tone: "pending", group: "progress" },
  sending: { label: "Sending", tone: "pending", group: "progress" },
  sent: { label: "Accepted by mail service", tone: "good", group: "accepted" },
  blocked: { label: "Blocked", tone: "bad", group: "attention" },
  uncertain: { label: "Delivery uncertain", tone: "bad", group: "attention" },
  suppressed: { label: "Suppressed", tone: "neutral", group: "suppressed" },
};
const reasons = {
  "missing-recipient": "A recipient address is missing or ambiguous.",
  "quota-exhausted": "The daily sending limit was reached.",
  "routing-or-content-changed": "The recipients or notice details changed before sending.",
};

export default function Mail() {
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [filter, setFilter] = useState("all");

  useEffect(() => {
    const controller = new AbortController();
    api("/mail", undefined, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setResult(data);
    }).catch(error => {
      if (controller.signal.aborted) return;
      setResult(null);
      setError(error.status === 403 ? error.message : "Could not load outgoing mail. Try refreshing.");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [refresh]);

  function reload() {
    setError("");
    setLoading(true);
    setRefresh(value => value + 1);
  }

  const messages = result?.messages.filter(message =>
    filter === "all" || statuses[message.state]?.group === filter) ?? [];

  return (
    <>
      <Heading title="Mail" />
      <p>Recent SHAMROCK notices. Acceptance confirms handoff to the mail service.</p>
      {result && !result.production && <p>Test environment. This page shows test notices.</p>}
      {result?.production && !result.deliveryEnabled && <p role="status">SHAMROCK mail delivery is paused.</p>}
      <div className="toolbar mail-toolbar">
        <label>
          <span id="mail-status-label">Status</span>
          <select aria-labelledby="mail-status-label" value={filter} onChange={event => setFilter(event.target.value)}>
            <option value="all">All statuses</option>
            <option value="progress">In progress</option>
            <option value="attention">Needs attention</option>
            <option value="accepted">Accepted</option>
            {result && !result.production && <option value="suppressed">Suppressed</option>}
          </select>
        </label>
        <button type="button" disabled={loading} onClick={reload}>Refresh</button>
      </div>
      {error && <p role="alert">{error}</p>}
      {loading && <SkeletonStatus label={result ? "Refreshing mail" : "Loading mail"}>
        {!result && <SkeletonTable columns={4}/>}
      </SkeletonStatus>}
      {result?.more && <p>Showing the latest {result.messages.length} notices.</p>}
      {result && (messages.length ? (
        <Table className="mail-table" headers={["Subject", "Status", "Recipients", "Last updated"]}>
          {messages.map(message => {
            const status = statuses[message.state];
            const recipients = (
              <>
                {message.to.join(", ") || "—"}
                {message.cc.length > 0 && <small>CC {message.cc.join(", ")}</small>}
              </>
            );
            const updated = <time dateTime={message.updatedAt}>{displayDate(message.updatedAt)}</time>;
            return (
              <tr key={message.noticeId}>
                <td>
                  {message.subject}
                  <div className="mail-mobile-details">
                    <div className="mail-mobile-recipients">{recipients}</div>
                    <small>{updated}</small>
                  </div>
                </td>
                <td>
                  <span className={`status ${status?.tone ?? "neutral"}`}>{status?.label ?? "Unknown"}</span>
                  {message.blockedReason && <small>{reasons[message.blockedReason] ?? "Requires review."}</small>}
                </td>
                <td>{recipients}</td>
                <td>{updated}</td>
              </tr>
            );
          })}
        </Table>
      ) : (
        <Empty>{result.messages.length ? "No recent notices match this status." : "No recent outgoing notices."}</Empty>
      ))}
    </>
  );
}
