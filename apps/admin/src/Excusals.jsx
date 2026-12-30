import {pageLabel} from "./site-navigation";
import { ToolbarFilters } from "./ToolbarFilters";
import React, { useContext, useState } from "react";
import {
  Drawer,
  EditorError,
  Heading,
  Select,
  Field,
  Table,
  Status,
  Empty,
  SearchBox,
} from "./components";
import { cellStyle, flightColors } from "./roster-colors";
import { compareFlightLabels } from "./RosterViews";
import { eventZone } from "./time";
import { name } from "./api";
import { currentExcusalRequests, hasDecisionNote } from "./attendance-events.mjs";

const decisions = { Approved: "Approve", Denied: "Deny", Withdrawn: "Withdraw", Superseded: "Supersede" };

const submissionTime = new Intl.DateTimeFormat("en-US", {
  timeZone:eventZone, month:"short", day:"numeric", year:"numeric",
  hour:"2-digit", hourCycle:"h23", minute:"2-digit", timeZoneName:"short",
});
function SubmittedAt({value, showLabel = false}) {
  if (!value || !Number.isFinite(Date.parse(value))) return null;
  const label = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : submissionTime.format(new Date(value));
  return <>
    {showLabel && <span className="excusal-submitted-label" aria-hidden="true">Submitted</span>}
    <time dateTime={value} aria-label={"Submitted " + label} title={"Submitted " + label}>{label}</time>
  </>;
}

function EventDate({start}) {
  return Number.isFinite(start)
    ? <time dateTime={new Date(start).toISOString()}>{submissionTime.format(start)}</time>
    : "Date to be determined";
}

function DecisionButtons({request, busy, onPick}) {
  return <div className="excusal-actions">
    {Object.keys(decisions).map(outcome =>
      <button type="button" key={outcome} data-decision={outcome} disabled={busy || outcome === request.status}
        onClick={() => onPick(outcome)}>{decisions[outcome]}</button>)}
    <select aria-label="More decisions" value="" disabled={busy} onChange={e => onPick(e.target.value)}>
      <option value="" disabled>More</option>
      {["Withdrawn","Superseded"].map(outcome =>
        <option key={outcome} value={outcome} disabled={outcome === request.status}>{decisions[outcome]}</option>)}
    </select>
  </div>;
}

export default function Excusals({
  snapshot,
  list,
  onDecide,
  busy,
  error,
  readOnly = false,
}) {
  const editorError = useContext(EditorError);
  const s = snapshot || list;
  const [query, setQuery] = useState(""),
    [status, setStatus] = useState("Submitted"),
    [sort, setSort] = useState("submission"),
    [flight, setFlight] = useState(""),
    [squadron, setSquadron] = useState(""),
    [edit, setEdit] = useState(null),
    [reason, setReason] = useState("");
  const queue = currentExcusalRequests(s);
  const events = new Map(s.events.map((e) => [e.eventId, e.label]));
  const starts = new Map(s.events.map(e => [e.eventId, Date.parse(e.startAt)]));
  const people = new Map(s.people.map((p) => [p.personId, name(p)]));
  const who = (r) =>
    r.personDisplayName || people.get(r.personId) || "Unknown cadet";
  const squadrons = [...new Set(queue.map(r => r.capturedSquadronLabel).filter(Boolean))].sort();
  const flights = new Map(s.flights.map(f => [f.flightId, f.label]));
  const flightName = r => r.capturedFlightLabel || flights.get(r.flightId) || "—";
  const selectedSquadron = squadrons.includes(squadron) ? squadron : "";
  const bySquadron = queue.filter(r => !selectedSquadron || selectedSquadron === r.capturedSquadronLabel);
  const selectedFlight = bySquadron.some(r=>r.flightId===flight) ? flight : "";
  const visible = bySquadron.filter(
    (r) =>
      (!selectedFlight || r.flightId === selectedFlight) &&
      (!status || r.status === status) &&
      (who(r) + " " + events.get(r.eventId))
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  function openRequest(request) {
    setReason("");
    setEdit({requestId:request.requestId,version:request.version});
  }
  const byEventDate = sort === "event-asc" || sort === "event-desc";
  const newestFirst = sort === "submission-desc";
  function submissionOrder(a, b) {
    const left = Date.parse(a.submittedAt), right = Date.parse(b.submittedAt);
    if (Number.isFinite(left) !== Number.isFinite(right)) return Number.isFinite(left) ? -1 : 1;
    if (Number.isFinite(left) && left !== right) return newestFirst ? right - left : left - right;
    return who(a).localeCompare(who(b)) || a.requestId.localeCompare(b.requestId);
  }
  visible.sort((a, b) => {
    if (!byEventDate) return submissionOrder(a, b);
    const left = starts.get(a.eventId), right = starts.get(b.eventId);
    if (Number.isFinite(left) && Number.isFinite(right) && left !== right)
      return sort === "event-asc" ? left - right : right - left;
    if (Number.isFinite(left) !== Number.isFinite(right)) return Number.isFinite(left) ? -1 : 1;
    return submissionOrder(a, b);
  });
  const selected = edit && queue.find(r => r.requestId === edit.requestId);
  const canDecide = r => !readOnly && r.canDecide === true;
  const showActions = visible.some(canDecide);
  const close = () => { setEdit(null); setReason(""); };
  function pick(request, decision, note = "") {
    if (!canDecide(request) || busy) return;
    const target = {requestId: request.requestId, version: request.version, decision};
    setReason(note);
    setEdit(target);
  }
  const stale = selected && selected.version !== edit.version;
  return (
    <>
      <section className="page-controls">
        <Heading title={pageLabel("Excusals")} />
        <div className="toolbar excusal-toolbar">
          <SearchBox
            guideTarget="excusal-search"
            placeholder="Find cadet or event"
            value={query}
            onChange={setQuery}
          />
          <ToolbarFilters active={Boolean(selectedSquadron || selectedFlight || status !== "Submitted" || sort !== "submission")}>
            {(squadrons.length > 1 || selectedSquadron) && <Select label="Squadron" value={selectedSquadron}
              onChange={value => {setSquadron(value);setFlight("");}}
              options={[{value:"",label:"Entire wing"},...squadrons]}/>}
            <Select
              label="Decision status"
              value={status}
              onChange={setStatus}
              options={[
                { value: "", label: "All decisions" },
                {value:"Submitted",label:"Needs a decision"},
                ...Object.keys(decisions),
              ]}
            />
            <Select
              label="Flight"
              value={selectedFlight}
              onChange={setFlight}
              options={[
                { value: "", label: "All Flights" },
                ...Array.from(new Map(bySquadron.map(r => [r.flightId, flightName(r)])), ([value,label]) => ({value,label})).sort((a,b)=>compareFlightLabels(a.label,b.label)),
              ]}
            />
            <Select label="Sort by" value={sort} onChange={setSort} options={[
              {value:"submission",label:"Oldest request"},
              {value:"submission-desc",label:"Newest request"},
              {value:"event-asc",label:"Earliest event"},
              {value:"event-desc",label:"Latest event"},
            ]}/>
          </ToolbarFilters>
        </div>
      </section>
      {visible.length ? <Table className={`excusal-queue${showActions ? " actionable" : ""}`}
        headers={["Cadet", "Code", "Event", "Reason", "Submitted", "Status", ...(showActions ? ["Decision"] : [])]}>
        {visible.map(r => <tr key={r.requestId} onClick={event=>{
          if (event.target.closest("button,select,a,input,textarea,label")) return;
          const selection = window.getSelection();
          if (selection && !selection.isCollapsed && event.currentTarget.contains(selection.anchorNode)) return;
          event.currentTarget.querySelector(".excusal-cadet button")?.focus({preventScroll:true});
          openRequest(r);
        }}>
          <td className="excusal-cadet" style={cellStyle(flightColors(flightName(r), r.capturedSquadronLabel))}><button
            title={flightName(r)} className="text-button"
            aria-label={`Request details for ${who(r)}, ${flightName(r)}, ${events.get(r.eventId)}`}
            onClick={() => openRequest(r)}>
            {who(r)}
          </button></td>
          <td className="excusal-code" data-mark={r.requestedOutcome}>{r.requestedOutcome}</td>
          <td className="excusal-event">{events.get(r.eventId)}
            <small><EventDate start={starts.get(r.eventId)}/></small>
          </td>
          <td className="excusal-reason">{r.reason || "—"}</td>
          <td className="excusal-submitted"><SubmittedAt value={r.submittedAt} showLabel/></td>
          <td className="excusal-status" data-status={r.status}><Status>{r.status}</Status></td>
          {showActions && <td className="excusal-controls">{canDecide(r) &&
            <DecisionButtons request={r} busy={busy} onPick={d => pick(r,d)} />}
          </td>}
        </tr>)}
      </Table> : <Empty className="queue-empty">No requests match these filters.</Empty>}
      {selected && <Drawer modal={Boolean(edit.decision)}
        title={edit.decision ? decisions[edit.decision] + " excusal?" : "Request details"} onClose={close}>
        <div className="fields">
          <RequestDetails request={selected} cadet={who(selected)} flight={flightName(selected)} event={events.get(selected.eventId)} start={starts.get(selected.eventId)} />
          {(error || editorError) && <p className="error" role="alert">{error || editorError}</p>}
          {stale && <p role="alert">This request changed. Reopen it to review the latest decision.</p>}
          {canDecide(selected) && !stale && <Field label="Decision reason (optional)">
            <textarea maxLength={4000} value={reason} onChange={e => setReason(e.target.value)} />
          </Field>}
        </div>
        {canDecide(selected) && !stale && <footer className="actions">
          {edit.decision ? <>
            <button disabled={busy} onClick={close}>Cancel</button>
            <button className="primary" disabled={busy}
              onClick={() => onDecide(payload(edit,reason),close)}>Confirm decision</button>
          </> : <DecisionButtons request={selected} busy={busy} onPick={d => pick(selected,d,reason)} />}
        </footer>}
      </Drawer>}
    </>
  );
}

function payload(target, note) {
  return {requestId:target.requestId, expectedVersion:target.version, decision:target.decision,
    reason:note.trim() || target.decision + " in the Excusals queue."};
}

function RequestDetails({request, cadet, flight, event, start}) {
  return <section className="excusal-summary">
    <div className="excusal-person"><strong>{cadet}</strong>{flight !== "—" && <span>{flight} Flight</span>}</div>
    <div className="excusal-event-line"><b data-mark={request.requestedOutcome}>{request.requestedOutcome}</b>{event}</div>
    <div className="excusal-event-date"><EventDate start={start}/></div>
    <div className="excusal-meta"><Status>{request.status}</Status><SubmittedAt showLabel value={request.submittedAt}/></div>
    <div className="excusal-request-reason"><h3>Reason</h3><p>{request.reason}</p></div>
    {hasDecisionNote(request) && <div className="excusal-request-reason"><h3>Decision reason</h3><p>{request.decisionReason}</p></div>}
  </section>;
}
