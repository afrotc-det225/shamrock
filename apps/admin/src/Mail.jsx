import React, { useEffect, useState } from "react";
import { Empty, Heading, Table } from "./components";
import { SkeletonStatus } from "./LoadingSkeleton";
import { api, displayDate } from "./api";

const statuses = {
  queued: { label: "Queued", tone: "pending" },
  sending: { label: "Sending", tone: "pending" },
  sent: { label: "Accepted by mail service", tone: "good" },
  blocked: { label: "Blocked", tone: "bad" },
  uncertain: { label: "Delivery uncertain", tone: "bad" },
  suppressed: { label: "Suppressed", tone: "neutral" },
};
const reasons = {
  "missing-recipient": "A recipient address is missing or ambiguous.",
  "quota-exhausted": "The daily sending limit was reached.",
  "routing-or-content-changed": "The recipients or notice details changed before sending.",
};

const defaults = { text: "", state: "", kind: "", from: "", through: "", sort: "newest" };

const headers = ["Subject", "Status", "Recipients", "Last updated"];

function MailLoadingRows() {
  return Array.from({length:6}, (_, index) => (
    <tr className="mail-loading-row" key={index}>
      <td>
        <span className="skeleton-block"/>
        <div className="mail-mobile-details">
          <span className="skeleton-block"/>
          <span className="skeleton-block"/>
        </div>
      </td>
      <td><span className="skeleton-block mail-status-placeholder"/></td>
      <td><span className="skeleton-block"/></td>
      <td><span className="skeleton-block"/></td>
    </tr>
  ));
}

export default function Mail() {
  const [draft, setDraft] = useState(defaults);
  const [active, setActive] = useState({ query: defaults, pages: [null] });
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const { query, pages } = active;

  useEffect(() => {
    const controller = new AbortController();
    api("/mail/search", { ...query, cursor: pages.at(-1) }, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setResult(data);
    }).catch(error => {
      if (controller.signal.aborted) return;
      setResult(null);
      setError(error.status === 400 || error.status === 403 ? error.message : "Could not load outgoing mail. Try refreshing.");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [query, pages, refresh]);

  function open(nextQuery, nextPages = [null]) {
    setError("");
    setLoading(true);
    setActive({ query: nextQuery, pages: nextPages });
  }

  function update(field, value, apply = false) {
    const next = { ...draft, [field]: value };
    setDraft(next);
    if (apply) open(next);
  }

  function reload() {
    setError("");
    setLoading(true);
    setRefresh(value => value + 1);
  }

  const messages = result?.messages ?? [];
  const hasFilters = Object.keys(defaults).some(key => draft[key] !== defaults[key] || query[key] !== defaults[key]);

  return (
    <>
      <Heading title="Mail" />
      {result?.production && !result.deliveryEnabled && <p role="status">SHAMROCK mail delivery is paused.</p>}
      <form className="mail-controls" role="search" aria-label="Outgoing mail"
        onSubmit={event => { event.preventDefault(); open(draft); }}>
        <div className="mail-search">
          <input type="search" aria-label="Search subject or recipient" placeholder="Search subject or recipient"
            maxLength={200} value={draft.text} onChange={event => update("text", event.target.value)} />
          <button type="submit" className="primary">Search</button>
        </div>
        <div className="mail-filters">
          <div>
            <label htmlFor="mail-status">Status</label>
            <select id="mail-status" value={draft.state} onChange={event => update("state", event.target.value, true)}>
              <option value="">All statuses</option>
              <option value="attention">Needs attention</option>
              {Object.entries(statuses).map(([value, status]) => (
                <option key={value} value={value}>{status.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="mail-kind">Type</label>
            <select id="mail-kind" value={draft.kind} onChange={event => update("kind", event.target.value, true)}>
              <option value="">All notice types</option>
              <option value="excusal-submitted">Excusal requests</option>
              <option value="excusal-decision">Excusal decisions</option>
              <option value="event-day">Event-day summaries</option>
              <option value="weekly-review">Weekly closeouts</option>
            </select>
          </div>
          <div>
            <label htmlFor="mail-from">Updated from</label>
            <input id="mail-from" type="date" value={draft.from} max={draft.through || undefined} onChange={event => update("from", event.target.value, event.target.validity.valid)} />
          </div>
          <div>
            <label htmlFor="mail-through">Updated through</label>
            <input id="mail-through" type="date" value={draft.through} min={draft.from || undefined} onChange={event => update("through", event.target.value, event.target.validity.valid)} />
          </div>
          <div>
            <label htmlFor="mail-sort">Sort by</label>
            <select id="mail-sort" value={draft.sort} onChange={event => update("sort", event.target.value, true)}>
              <option value="newest">Newest update first</option>
              <option value="oldest">Oldest update first</option>
              <option value="subject-asc">Subject A–Z</option>
              <option value="subject-desc">Subject Z–A</option>
            </select>
          </div>
          <div className="mail-actions">
            <button type="button" disabled={loading} onClick={reload}>Refresh</button>
            <button type="button" disabled={!hasFilters} onClick={() => { setDraft(defaults); open(defaults); }}>Reset</button>
          </div>
        </div>
      </form>
      {error && <p role="alert">{error}</p>}
      {loading ? (
        <SkeletonStatus label="Loading mail">
          <Table className="mail-table" headers={headers}><MailLoadingRows/></Table>
        </SkeletonStatus>
      ) : result && (messages.length ? (
        <Table className="mail-table" headers={headers}>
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
                  <span>{message.subject}</span>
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
      ) : <Empty>No matching mail.</Empty>)}
      {(pages.length > 1 || result?.nextCursor) && (
        <nav className="mail-pagination" aria-label="Mail pages">
          <button type="button" disabled={loading || pages.length === 1}
            onClick={() => open(query, pages.slice(0, -1))}>Previous</button>
          <span aria-live="polite">Page {pages.length}</span>
          <button type="button" disabled={loading || !result?.nextCursor}
            onClick={() => open(query, [...pages, result.nextCursor])}>Next</button>
        </nav>
      )}
    </>
  );
}
