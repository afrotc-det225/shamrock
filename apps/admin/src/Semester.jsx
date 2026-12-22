import {DraftActions,useSemesterDraft} from "./SemesterDraft";
import {reopenReview} from "../semester-draft.mjs";
import LeadershipChart from "./LeadershipChart";
import {semesterCatalog,withoutCommand,flightCommands} from "./flight-plan.mjs";
import OrganizationCatalog from "./OrganizationCatalog";
import { zoneLabel } from "./time";
import React, { lazy, Suspense, useState } from "react";
import { Heading, Field, Select, Table } from "./components";
import { name, years, statuses, api } from "./api";
import { semesterAsYear } from "../../../packages/domain/src/transitions";
import { operationallyActive } from "../../../packages/domain/src/admin";
import { semesterDefaults } from './schedule.mjs';
import { useReceipts, ReceiptStatus } from './receipts';
const SemesterImport=lazy(()=>import("./SemesterImport"));

export default function Semester(props) {
  const term=props.snapshot.terms.find(t=>t.isCurrent);
  return <SemesterPlan key={term?.termId} {...props}/>;
}

function SemesterPlan({
  snapshot: s,
  propose,
  busy,
  notify,
  refresh,
  meta,
  history,
  receiptsDeferred,
  reportingTime,
  captureKey,
}) {
  const receipt = useReceipts({ history, receiptsDeferred, reportingTime, captureKey });
  const current = s.terms.find((t) => t.isCurrent),
    [defaults] = useState(() => semesterDefaults(s)),
    [title, setTitle] = useState(defaults.label),
    [first, setFirst] = useState(""),
    [weeks, setWeeks] = useState(defaults.weeks),
    [changes, setChanges] = useState({}),
    [schedule, setSchedule] = useState(defaults.schedule);
  const [showChart,setShowChart]=useState(false), [chartSearch,setChartSearch]=useState("");
  const [imported,setImported]=useState(null);
  const [importing,setImporting]=useState(false), [catalogOpen,setCatalogOpen]=useState(false);
  const [transition, setTransition] = useState(null),
    [statusError, setStatusError] = useState(""),
    [dirty, setDirty] = useState(false);
  const loadStatus = async (id) => {
    try {
      setStatusError("");
      setTransition(await api(`/transition?id=${encodeURIComponent(id)}`));
    } catch (e) {
      setStatusError(e.message);
    }
  };
  const plans = (receipt.rows || []).filter(
    (r) =>
      r.summary.title === "Prepare semester" &&
      r.summary.transitionId &&
      r.state === "complete",
  );
  const [groupRules, setGroupRules] = useState({});
  const [search, setSearch] = useState("");
  const currentSeason = current?.label.match(/\b(fall|spring)\b/i)?.[1].toLowerCase();
  const nextSeason = title.match(/\b(fall|spring)\b/i)?.[1].toLowerCase();
  const direction = currentSeason === "fall" && nextSeason === "spring" ? "fall-spring"
    : currentSeason === "spring" && nextSeason === "fall" ? "spring-fall" : "hold";
  const rules = groupRules[direction] || {};
  const outcome = year => rules[year] ?? (year === "AS400" && direction === "spring-fall"
    ? "Commissioned" : semesterAsYear(year, direction));
  const assignments=imported?.assignments || {};
  const drafts=Object.fromEntries(Object.entries(assignments).filter(([,change])=>change.role!==undefined || change.rank!==undefined));
  for (const [id,patch] of Object.entries(changes)) drafts[id]={...drafts[id],...patch};
  const activeCounts = new Map();
  for (const p of s.people) if (operationallyActive(p))
    activeCounts.set(p.asYear,(activeCounts.get(p.asYear)||0)+1);
  // Use the same projection for import review, exceptions and the reviewed payload.
  // An old Flight is never the fallback in a new semester.
  function project(imports) {
    return {...s,people:s.people.map(p=>{
      const active=operationallyActive(p);
      const next=active ? outcome(p.asYear) : p.asYear;
      const commissioning=next==="Commissioned";
      const draft={...p,asYear:commissioning ? p.asYear : next,
        flightPathStatus:commissioning ? "Commissioned" : p.flightPathStatus,
        role:active ? withoutCommand(p.role,s.flights) : p.role,
        flightId:active ? null : p.flightId,...imports[p.personId],...changes[p.personId]};
      return {...draft,active:operationallyActive(draft)};
    })};
  }
  const nextRoster=semesterCatalog(project(assignments),imported?.flightPlan);
  const commandIssue=flightCommands(nextRoster,s.flights).problem;
  const excluded=p=>p.active && !changes[p.personId]?.flightId && imported?.excluded?.includes(p.personId);
  const unassigned=nextRoster.people.filter(p=>p.active && !p.flightId && !excluded(p));
  const outside=nextRoster.people.filter(excluded);
  const withoutFlight=nextRoster.people.filter(p=>p.active && !p.flightId).length;
  const planned=nextRoster.people.flatMap(({personId,asYear,rank,role,flightId,flightPathStatus},i)=>{
    const p=s.people[i], entry={personId,expectedVersion:p.version,asYear,rank,role,flightId,flightPathStatus};
    return ["asYear","flightId","flightPathStatus","role","rank"].some(key=>entry[key]!==p[key]) ? [entry] : [];
  });
  const matches = search.trim() ? s.people.filter(p => !drafts[p.personId] &&
    name(p).toLowerCase().includes(search.trim().toLowerCase())).slice(0, 12) : [];
  const change = (p, key, value) => setChanges(previous => ({
    ...previous, [p.personId]: {...previous[p.personId], [key]:value},
  }));
  const commissioning=planned.filter(p=>assignments[p.personId]?.role && p.role && p.flightPathStatus==="Commissioned");
  const form={title,first,weeks,schedule,changes,groupRules};
  const draft=useSemesterDraft(current?.termId,(data,settings,flights)=>{
    setTitle(data.title);
    setFirst(data.first);
    setWeeks(data.weeks);
    setSchedule(data.schedule);
    setGroupRules(data.groupRules);
    setChanges(data.changes);
    setDirty(false);
    setSearch("");
    setShowChart(false);
    setChartSearch("");
    const review=reopenReview(data.review,settings);
    if(review) review.restoredKey=crypto.randomUUID();
    setImported(review ? {review,pending:true,flightPlan:review.board.plan} : null);
    setImporting(flights || data.review?.flightsFirst ? "flights" : !!review);
    if(settings && data.review.chartVersion!==settings.version)
      notify("Leadership changed since this draft was saved. Check the updated chart.");
  });
  const awaitingResume=draft.head && draft.needsOpen && !dirty && !draft.conflict && !importing;
  async function saveDraft(review=imported?.review,flightsFirst=review?.flightsFirst ?? false,preview) {
    if(!await draft.save(form,review,flightsFirst)) return false;
    if(preview) {
      setImported({...preview,review:{...review,flightsFirst},pending:true});
      setShowChart(false);
    }
    setDirty(false);
    return true;
  }
  const submit = async (e) => {
    e.preventDefault();
    if (commandIssue || commissioning.length || imported?.pending || draft.needsOpen || draft.busy) return;
    if (draft.enabled && !await draft.verify()) return;
    propose("transition.prepare", {
      plan: {
        transitionId: crypto.randomUUID(),
        kind: "semester",
        sourceTermId: current.termId,
        targetTerm: {
          termId: crypto.randomUUID(),
          label: title,
          sortOrder: Math.max(...s.terms.map((t) => t.sortOrder)) + 1,
        },
        policyVersion: meta.transitionPolicy,
        reviewReason: `Prepare ${title}`,
        people: planned,
        ...(imported?.flightPlan && (imported.flightPlan.flights.length || imported.flightPlan.squadrons.length) ? {flightPlan:imported.flightPlan} : {}),
        ...(imported?.organization ? {organization:imported.organization} : {}),
        schedule: {
          firstSunday: first,
          firstTrainingWeek: 1,
          weeks: Number(weeks),
          ...schedule,
        },
      },
    },undefined,s);
  };
  return (
    <>
      <Heading title="Semester planning" />
      <DraftActions draft={draft} dirty={dirty} onSave={()=>saveDraft()}/>
      {!awaitingResume && <section className="form-section semester-wing" inert={!!draft.busy && draft.busy!=="checking" ? true : undefined}>
        <header>
          <h2>Wing organization</h2>
          {meta.hosted && <button type="button" onClick={()=>setCatalogOpen(true)}>Permanent catalog</button>}
        </header>
        <div className="section-actions">
          <button className="primary" type="button" onClick={()=>setImporting(true)}>{imported ? "Review imported assignments" : "Import OPLAN and assignments"}</button>
          <button type="button" onClick={()=>setImporting("flights")}>Plan Flights and Squadrons</button>
          {imported?.organization && !imported.pending && <button type="button" aria-expanded={showChart} onClick={()=>setShowChart(!showChart)}>{showChart?"Hide draft chart":"Preview draft chart"}</button>}
          {imported && <button type="button" onClick={()=>{setImported(null);setShowChart(false);setDirty(true);}}>Remove import</button>}
        </div>
        {imported?.pending ? <p role="status">Review assignments before preparing this semester.</p> :
          <div className="placement-totals" role="status">
            <span>{nextRoster.people.filter(p=>p.active && p.flightId && !excluded(p)).length} assigned</span>
            <span>{unassigned.length} unassigned</span>
            {!!outside.length && <span>{outside.length} excluded</span>}
            {imported?.organization && <span>{imported.organization.positions.length} positions</span>}
          </div>}
      </section>}
      {showChart && imported?.organization && <LeadershipChart roster={nextRoster} query={chartSearch}
        onQueryChange={setChartSearch} draftPositions={imported.organization.positions}/>}
      {catalogOpen && <OrganizationCatalog onClose={()=>setCatalogOpen(false)} onSaved={()=>{
        notify("Catalog changes saved.");
        void refresh?.(true);
      }}/>}
      {importing && <Suspense fallback={<p role="status">Opening import…</p>}><SemesterImport
        key={imported?.review?.restoredKey || "editor"}
        draft={draft} saveDraft={saveDraft} formDirty={dirty} snapshot={s} project={project} overrides={changes} startFlights={importing==="flights"} meta={meta} target={title} initial={imported?.review}
        onClose={()=>{if(draft.busy!=="saving")setImporting(false);}} onApply={(preview,review)=>{
          setImported({...preview,review});
          setChartSearch("");
          setDirty(true);
          setImporting(false);
        }}/></Suspense>}
      <ReceiptStatus receipt={receipt} />
      {plans.length > 0 && (
        <section className="form-section">
          <h2>Prepared plans</h2>
          {plans.map((p) => (
            <button
              key={p.id}
              onClick={() => loadStatus(p.summary.transitionId)}
            >
              Check progress for {p.summary.target}
            </button>
          ))}
          {statusError && (
            <p role="alert" className="error">
              {statusError}
            </p>
          )}
          {transition && (
            <div className="form-section">
              <h3>{transition.plan.targetTerm.label}</h3>
              <p>
                Status: {transition.state}. Archive:{" "}
                {transition.archive?.state || "Not requested"}.
              </p>
              <p>
                Activation requires a verified archive. Publication must finish
                before the semester can be marked complete.
              </p>
              <div className="section-actions">
                <button onClick={() => loadStatus(transition.transitionId)}>
                  Refresh progress
                </button>
                {["proposed", "archiving", "ready"].includes(transition.state) && (
                  <button
                    onClick={() =>
                      propose("transition.cancel", {
                        transitionId: transition.transitionId,
                        expectedVersion: transition.version,
                        planHash: transition.planHash,
                      })
                    }
                  >
                    Review cancellation
                  </button>
                )}
                {transition.state === "ready" && (
                  <button
                    className="primary"
                    onClick={() =>
                      propose("transition.accept", {
                        transitionId: transition.transitionId,
                        expectedVersion: transition.version,
                        planHash: transition.planHash,
                      })
                    }
                  >
                    Review activation
                  </button>
                )}
                {transition.state === "publishing" && (
                  <button
                    onClick={() =>
                      propose("transition.complete", {
                        transitionId: transition.transitionId,
                        expectedVersion: transition.version,
                        planHash: transition.planHash,
                      })
                    }
                  >
                    Verify completion
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
      )}
      {!awaitingResume && <form onSubmit={submit} inert={!!draft.busy && draft.busy!=="checking" ? true : undefined} data-dirty={dirty} onChangeCapture={e=>{if(e.target.type!=="search")setDirty(true);}}>
        <section className="form-section semester-schedule">
          <h2>Schedule</h2>
          <div className="form-grid">
            <Field
              label="New semester name" maxLength={120}
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Spring 2027"
            />
            <Field
              label="First training-week Sunday"
              required
              type="date"
              value={first}
              onChange={(e) => setFirst(e.target.value)}
            />
            <Field
              label="Training weeks"
              required
              type="number"
              min="1"
              max="20"
              value={weeks}
              onChange={(e) => setWeeks(e.target.value)}
            />
          </div>
          <div className="form-grid">
            {Object.entries(schedule).map(([key, value]) => (
              <fieldset key={key}>
                <legend>
                  {key === "mando" ? "Mando PT" : "LLAB"} ({zoneLabel()})
                </legend>
                <Select
                  label="Weekday"
                  value={value.weekday}
                  onChange={(v) =>
                    setSchedule({
                      ...schedule,
                      [key]: { ...value, weekday: Number(v) },
                    })
                  }
                  options={[
                    "Sunday",
                    "Monday",
                    "Tuesday",
                    "Wednesday",
                    "Thursday",
                    "Friday",
                    "Saturday",
                  ].map((label, value) => ({ label, value }))}
                />
                <Field
                  label="Start time"
                  type="time"
                  required
                  value={`${String(value.hour).padStart(2, "0")}:${String(value.minute).padStart(2, "0")}`}
                  onChange={(e) => {
                    const [hour, minute] = e.target.value
                      .split(":")
                      .map(Number);
                    setSchedule({
                      ...schedule,
                      [key]: { ...value, hour, minute },
                    });
                  }}
                />
                <Field
                  label="Duration (minutes)"
                  type="number"
                  min="1"
                  max="720"
                  required
                  value={value.durationMinutes}
                  onChange={(e) =>
                    setSchedule({
                      ...schedule,
                      [key]: {
                        ...value,
                        durationMinutes: Number(e.target.value),
                      },
                    })
                  }
                />
              </fieldset>
            ))}
          </div>
        </section>
        <section className="form-section">
          <h2>AS year progression</h2>
          <p>{current?.label} → {title || "New semester"}</p>
          <p>{planned.length} cadet records will change.</p>
          <Table headers={["Current AS year", "Active cadets", "Next AS year"]}>
            {years.filter(year => activeCounts.has(year)).map(year =>
              <tr key={year}><td>{year}</td><td>{activeCounts.get(year)}</td><td>
                <Select label={`Next AS year for ${year}`} value={outcome(year)} options={year === "AS400" ? [...years, "Commissioned"] : years}
                  onChange={value => setGroupRules({...groupRules, [direction]:{...rules, [year]:value}})} />
              </td></tr>)}
          </Table>
        </section>
        <section className="form-section">
          <h2>Individual exceptions</h2>
          <Field label="Find a cadet" type="search" value={search} onChange={e => setSearch(e.target.value)} />
          {search.trim() && !matches.length && <p>No matching cadets to add.</p>}
          {matches.length > 0 && <div className="section-actions">
            {matches.map(p => <button key={p.personId} type="button" onClick={() => {
              setChanges(previous => ({...previous, [p.personId]:{}}));
              setSearch(""); setDirty(true);
            }}>Add {name(p)} ({p.asYear}, {s.flights.find(f => f.flightId === p.flightId)?.label || "Unassigned"})</button>)}
          </div>}
          {Object.keys(drafts).length > 0 && (
          <Table headers={["Cadet", "AS year", "Flight Path", "Flight", "Rank", "Duty title", ""]}>
            {s.people.filter(p => drafts[p.personId]).map((p) => {
              const draft = nextRoster.people.find(row=>row.personId===p.personId);
              return (
                <tr key={p.personId}>
                  <td>{name(p)}</td>
                  <td>
                    <Select
                      label={`AS year for ${name(p)}`}
                      value={draft.asYear}
                      onChange={(v) => change(p, "asYear", v)}
                      options={years}
                    />
                  </td>
                  <td>
                    <Select
                      label={`Status for ${name(p)}`}
                      value={draft.flightPathStatus}
                      onChange={(v) => change(p, "flightPathStatus", v)}
                      options={statuses}
                    />
                  </td>
                  <td>
                    <Select
                      label={`Flight for ${name(p)}`}
                      value={draft.flightId}
                      onChange={(v) => change(p, "flightId", v || null)}
                      options={[
                        { value: "", label: "Unassigned" },
                        ...nextRoster.flights.map((f) => ({
                          value: f.flightId,
                          label: f.displayLabel,
                        })),
                      ]}
                    />
                  </td>
                  <td>
                    <Field label={`Rank for ${name(p)}`} value={draft.rank ?? ""} maxLength={24}
                      onChange={e=>change(p,"rank",e.target.value)}/>
                  </td>
                  <td>
                    <Field label={`Duty title for ${name(p)}`} value={draft.role ?? ""} maxLength={240}
                      onChange={e=>change(p,"role",e.target.value)}/>
                  </td>
                  <td>
                    {changes[p.personId] && (
                      <button
                        type="button"
                        onClick={() => {
                          const next = { ...changes };
                          delete next[p.personId];
                          setChanges(next);setDirty(true);
                        }}
                      >
                        {assignments[p.personId]?"Reset override":"Remove exception"}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </Table>)}
        </section>
        <section className="form-section">
          {!!commissioning.length && <p className="error">Check the Flight Path for {commissioning.map(row=>name(s.people.find(p=>p.personId===row.personId))).join(", ")}. Commissioning cadets have new appointments.</p>}
          {!imported?.pending && commandIssue && <p className="error" role="alert">{commandIssue}</p>}
          {!imported?.pending && !!withoutFlight && <p><strong>{withoutFlight} {withoutFlight===1?"cadet will have no Flight":"cadets will have no Flight"} at activation.</strong> They need a Flight for cadet workspace access, attendance and excusals.</p>}
          {imported?.pending && <button type="button" onClick={()=>setImporting(true)}>Finish assignment review</button>}
          <button className="primary" disabled={!!commandIssue || busy || !!draft.busy || draft.needsOpen || !!imported?.pending || !current || !!commissioning.length}>
            Review semester plan
          </button>
        </section>
      </form>}
    </>
  );
}
