import React, { useCallback, useEffect, useState } from "react";
import { CalendarDays, RefreshCw } from "lucide-react";
import { Empty, Field, Heading, SearchBox, Select, Table } from "./components";
import { ToolbarFilters } from "./ToolbarFilters";
import { ToolbarPopover } from "./ToolbarPopover";
import { useMediaQuery } from "./use-phone";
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

const statusOptions = [{ value: "", label: "All statuses" }, { value: "attention", label: "Needs attention" },
  ...Object.entries(statuses).map(([value, status]) => ({
    value, label: value === "sent" ? "Accepted" : value === "uncertain" ? "Uncertain" : status.label,
  }))];
const kindOptions = [
  { value: "", label: "All types" },
  { value: "excusal-submitted", label: "Excusal requests" },
  { value: "excusal-decision", label: "Excusal decisions" },
  { value: "event-day", label: "Event-day summaries" },
  { value: "weekly-review", label: "Weekly closeouts" },
];
const sortOptions = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "subject-asc", label: "Subject A–Z" },
  { value: "subject-desc", label: "Subject Z–A" },
];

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

export default function Mail({visible = true}) {
  const [draft, setDraft] = useState(defaults);
  const [active, setActive] = useState({ query: defaults, pages: [null] });
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const { query, pages } = active;
  const compact = useMediaQuery("(max-width: 1199px)");

  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    api("/mail/search", { ...query, cursor: pages.at(-1) }, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) { setResult(data); setError(""); }
    }).catch(error => {
      if (controller.signal.aborted) return;
      setResult(null);
      setError(error.status === 400 || error.status === 403 ? error.message : "Could not load outgoing mail. Try refreshing.");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [query, pages, refresh, visible]);

  const open = useCallback((nextQuery, nextPages = [null]) => {
    setError("");
    setLoading(true);
    setActive({ query: nextQuery, pages: nextPages });
  }, []);

  useEffect(() => {
    if (!visible || draft.text === query.text) return;
    const timer = setTimeout(() => open(draft), 400);
    return () => clearTimeout(timer);
  }, [draft, query.text, open, visible]);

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
  const narrowing = draft.state || draft.kind || draft.from || draft.through || draft.sort !== defaults.sort;
  const dates = (
    <>
      <Field label="Updated from" type="date" value={draft.from} max={draft.through || undefined}
        onChange={event => update("from", event.target.value, event.target.validity.valid)} />
      <Field label="Updated through" type="date" value={draft.through} min={draft.from || undefined}
        onChange={event => update("through", event.target.value, event.target.validity.valid)} />
    </>
  );
  const reset = <button type="button" className="mail-filter-reset" disabled={!hasFilters}
    onClick={() => { setDraft(defaults); open(defaults); }}>Reset</button>;

  return (
    <>
      <section className="page-controls">
        <Heading title="Mail" />
        <form className="toolbar mail-toolbar" role="search" aria-label="Outgoing mail"
          onSubmit={event => { event.preventDefault(); open(draft); }}>
          <SearchBox placeholder="Find mail" type="search" maxLength={200} value={draft.text}
            onChange={value => update("text", value)} />
          <ToolbarFilters compact={compact} active={Boolean(narrowing)}>
            <Select label="Status" options={statusOptions} value={draft.state} onChange={value => update("state", value, true)} />
            <Select label="Type" options={kindOptions} value={draft.kind} onChange={value => update("kind", value, true)} />
            <Select label="Sort by" options={sortOptions} value={draft.sort} onChange={value => update("sort", value, true)} />
            {compact && <>{dates}{reset}</>}
          </ToolbarFilters>
          <div className="toolbar-actions">
            {!compact && <ToolbarPopover label="Dates" icon={CalendarDays} active={Boolean(draft.from || draft.through)}>
              <div className="filter-fields">{dates}</div>
            </ToolbarPopover>}
            <button type="button" aria-label="Refresh" title="Refresh" disabled={loading} onClick={reload}>
              <RefreshCw size={16} aria-hidden="true" />
              <span>Refresh</span>
            </button>
            {!compact && reset}
          </div>
        </form>
      </section>
      {result?.production && !result.deliveryEnabled && <p role="status">SHAMROCK mail delivery is paused.</p>}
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
