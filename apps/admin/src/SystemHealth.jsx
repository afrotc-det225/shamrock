import Analytics from "./Analytics";
import React, { useEffect, useState } from "react";
import { CheckCircle2, CircleAlert, RefreshCw, Clock3 } from "lucide-react";
import { api, displayDate } from "./api";
import { PageLink } from "./WorkspaceShell";
import { SkeletonStatus, SkeletonTable } from "./LoadingSkeleton";
import AiBudget from "./AiBudget";
import CloudflareLimits from "./CloudflareLimits";
import { handoffStatus } from "./handoff-status.mjs";

const minute = 60_000;
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const count = (n, limit) => (n > limit ? limit.toLocaleString() + "+" : n.toLocaleString());
const publisherReasons = {
  readback: "SHAMROCK could not verify the spreadsheet contents after publication.",
  permissions: "The publisher encountered a sharing or protection problem.",
  lease: "The publisher could not complete its reserved update.",
  provider: "The workbook publisher reported an error.",
};
const publisherLabels = {
  idle: "Checked for work",
  published: "Published",
  "drafts-retained": "Published with drafts retained",
  paused: "Publication paused",
  failed: "Publication failed",
};

function queueState(queue, now) {
  if (queue.expired) return "Timed out";
  if (queue.oldestWaiting && now - Date.parse(queue.oldestWaiting) >= 15 * minute) return "Delayed";
  if (queue.working) return "In progress";
  return queue.waiting ? "Queued" : "Queue clear";
}

function HealthSummary({ data, navigate }) {
  const { publisher, sheets, forms, checkedAt, accepting, mailAttention } = data;
  const latest = publisher?.latest;
  const confirmedAt = Math.max(
    publisher?.publishedAt ?? 0,
    sheets.confirmedAt ? Date.parse(sheets.confirmedAt) : 0,
  );
  const issues = [];
  const handoff=handoffStatus(data.handoff);
  const delayed=handoff && data.handoff.state!=="done" && checkedAt-data.handoff.updated>=15*minute;
  if (handoff?.issue || delayed) {
    issues.push([handoff.issue?handoff.title:"Semester update delayed",<>
      {handoff.issue?handoff.detail:handoff.title+". Check the scheduled publisher."}{" "}
      <PageLink title="Semester planning" workspace="leadership" navigate={navigate}>Open Semester planning</PageLink>
    </>]);
  }
  if (!accepting) issues.push(["Record updates paused", "SHAMROCK is currently closed to new changes."]);
  if (latest?.state === "failed")
    issues.push([
      "Spreadsheet sync failed",
      <>
        {publisherReasons[latest.reason]} Reported {displayDate(latest.at)}.{" "}
        <a href="https://script.google.com/home/executions" target="_blank" rel="noreferrer">
          View Apps Script runs
        </a>
      </>,
    ]);
  if (latest?.state === "paused")
    issues.push([
      "Spreadsheet publication paused",
      "Review the publisher’s maintenance and permission settings.",
    ]);
  if (latest && checkedAt - latest.at >= 15 * minute)
    issues.push([
      "Workbook publisher overdue",
      <>
        Last report {displayDate(latest.at)}. Check the five-minute trigger in{" "}
        <a href="https://script.google.com/home/executions" target="_blank" rel="noreferrer">
          Apps Script runs
        </a>
        .
      </>,
    ]);
  for (const [name, queue] of [
    ["Spreadsheet", sheets],
    ["Form", forms],
  ]) {
    const state = queueState(queue, checkedAt);
    if (state === "Timed out")
      issues.push([
        name + " update timed out",
        "A claimed update expired before SHAMROCK received confirmation. Review the publisher execution and its saved checkpoint.",
      ]);
    else if (state === "Delayed")
      issues.push([
        name + " updates are delayed",
        "The oldest waiting update was queued " +
          displayDate(queue.oldestWaiting) +
          ". Check the scheduled publisher.",
      ]);
  }
  if (mailAttention)
    issues.push([
      "Outgoing mail needs review",
      <>
        {count(mailAttention, 100)} blocked or uncertain.{" "}
        <PageLink title="Mail" workspace="leadership" navigate={navigate}>
          Review outgoing mail
        </PageLink>
      </>,
    ]);
  const tone = issues.length ? "attention" : latest ? "ok" : "unknown";
  const Icon = issues.length ? CircleAlert : latest ? CheckCircle2 : Clock3;
  return (
    <>
      <section className={"system-overall " + tone} aria-label="Current system status">
        <Icon size={20} aria-hidden="true" />
        <div>
          <h3>
            {issues.length ? "Needs attention" : latest ? "No current alerts" : "Publisher status unconfirmed"}
          </h3>
          {issues.length > 0 && (
            <ul>
              {issues.map(([title, message]) => (
                <li key={title}>
                  <strong>{title}</strong>
                  <p>{message}</p>
                </li>
              ))}
            </ul>
          )}
          {!latest && (
            <p>
              SHAMROCK has no current report from the workbook publisher. The queues below show outstanding
              updates.
            </p>
          )}
        </div>
      </section>
      <section className="system-sync" aria-labelledby="system-sync-title">
        <h3 id="system-sync-title">Google sync</h3>
        <table>
          <thead>
            <tr>
              <th>Destination</th>
              <th>Queue status</th>
              <th>Waiting</th>
              <th>In progress</th>
            </tr>
          </thead>
          <tbody>
            {[
              ["Main and Excusals spreadsheets", sheets],
              ["Google Forms", forms],
            ].map(([name, q]) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                <td>{queueState(q, checkedAt)}</td>
                <td>{count(q.waiting, 100)}</td>
                <td>{count(q.working - q.expired, 100)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <dl className="system-facts">
          {handoff && <div>
            <dt>Semester and Flights</dt>
            <dd>{handoff.title}{data.handoff.updated && <small className="system-failure-detail">{displayDate(data.handoff.updated)}</small>}</dd>
          </div>}
          <div>
            <dt>Workbook publisher</dt>
            <dd>{latest ? <>{publisherLabels[latest.state]}<small className="system-failure-detail">{displayDate(latest.at)}</small></> : "No report yet"}</dd>
          </div>
          <div>
            <dt>Recent spreadsheet confirmation</dt>
            <dd>{confirmedAt ? displayDate(confirmedAt) : "None recorded"}</dd>
          </div>
          <div>
            <dt>Recent Forms confirmation</dt>
            <dd>{forms.confirmedAt ? displayDate(forms.confirmedAt) : "None recorded"}</dd>
          </div>
          <div>
            <dt>Last reported failure</dt>
            <dd>
              {publisher?.lastFailure
                ? displayDate(publisher.lastFailure.at)
                : latest
                  ? "None recorded"
                  : "No report yet"}
              {publisher?.lastFailure && latest?.state !== "failed" && (
                <small className="system-failure-detail">
                  {publisherReasons[publisher.lastFailure.reason]}
                </small>
              )}
            </dd>
          </div>
        </dl>
      </section>
    </>
  );
}

const dayLabel = (date) =>
  new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(
    new Date(date + "T12:00:00Z"),
  );
function DailyBars({ title, days, metric, cap = Infinity }) {
  const max = Math.max(1, ...days.map((day) => Math.min(day[metric] ?? 0, cap)));
  return (
    <figure className="system-plot">
      <figcaption>{title}</figcaption>
      <ol aria-label={title + " by day"}>
        {days.map((day) => {
          const value = day[metric],
            formatted = value === null ? "—" : count(value, cap);
          return (
            <li
              key={day.date}
              title={formatted + " on " + day.date}
              aria-label={day.date + ", " + (value === null ? "No measurement" : formatted)}
            >
              <span className="plot-value">
                {value !== null && value >= 10000 && value <= cap ? compact.format(value) : formatted}
              </span>
              <span className="plot-track" aria-hidden="true">
                <i style={{ height: (Math.min(value ?? 0, cap) / max) * 100 + "%" }} />
              </span>
              <small>{dayLabel(day.date)}</small>
            </li>
          );
        })}
      </ol>
    </figure>
  );
}

export default function SystemHealth({ navigate }) {
  const [status, setStatus] = useState(null),
    [usage, setUsage] = useState(null);
  const [failed, setFailed] = useState(false),
    [loading, setLoading] = useState(true),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController(),
      opts = { signal: controller.signal };
    setLoading(true);
    setFailed(false);
    api("/system/status", undefined, opts)
      .then((value) => {
        if (!value.sheets || !value.forms || !Array.isArray(value.activity)) throw Error();
        if (!controller.signal.aborted) setStatus(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setStatus(null);
          setFailed(true);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    api("/system/usage", undefined, opts)
      .then((value) => {
        if (!controller.signal.aborted) setUsage(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) setUsage({ state: "unavailable" });
      });
    return () => controller.abort();
  }, [attempt]);
  useEffect(() => {
    let last = Date.now();
    function refreshVisible() {
      if (!document.hidden && Date.now() - last >= 5 * minute) {
        last = Date.now();
        setAttempt((n) => n + 1);
      }
    }
    const timer = setInterval(refreshVisible, 5 * minute);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, []);
  return (
    <section aria-labelledby="system-health" className="system-monitor">
      <header className="system-heading" data-guide-target="system-health">
        <div>
          <h2 id="system-health">System health</h2>
          {status && <small>Checked {displayDate(status.checkedAt)}</small>}
        </div>
        <button type="button" onClick={() => setAttempt((n) => n + 1)} disabled={loading}>
          <RefreshCw size={15} aria-hidden="true" />
          {loading ? "Refreshing…" : "Refresh status"}
        </button>
      </header>
      {failed && (
        <p className="error" role="alert">
          System status is unavailable. Refresh to check again.
        </p>
      )}
      {status ? (
        <HealthSummary data={status} navigate={navigate} />
      ) : (
        loading && (
          <SkeletonStatus label="Loading system health">
            <SkeletonTable rows={3} />
          </SkeletonStatus>
        )
      )}
      <Analytics usage={usage}/>
      <AiBudget usage={usage}/>
      <CloudflareLimits usage={usage?.cloudflare}/>
      <section className="system-usage" aria-labelledby="system-usage-title">
        <h3 id="system-usage-title">Usage over the last 7 days</h3>
        <p>Daily totals in UTC. Today is still in progress.</p>
        <div className="system-plots">
          {status && (
            <>
              <DailyBars title="Google sync requests" days={status.activity} metric="requests" cap={1000} />
              <DailyBars title="Outgoing notices created" days={status.activity} metric="notices" cap={1000} />
            </>
          )}
          {usage?.state === "ready" && (
            <>
              <DailyBars title="Database rows read" days={usage.days} metric="rowsRead" />
              <DailyBars title="Database rows written" days={usage.days} metric="rowsWritten" />
            </>
          )}
        </div>
        {!usage ? (
          <p role="status">Loading database usage…</p>
        ) : usage.state !== "ready" ? (
          <p className="system-source-note">
            {usage.state === "unconfigured"
              ? "Database usage monitoring is not connected."
              : "Cloudflare database usage is temporarily unavailable."}
          </p>
        ) : (
          usage.days.some((d) => d.rowsRead === null) && (
            <p className="system-source-note">A dash means Cloudflare returned no measurement for that day.</p>
          )
        )}
      </section>
    </section>
  );
}
