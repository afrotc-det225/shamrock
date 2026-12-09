import React, { useEffect, useState } from "react";
import { api, displayDate, name } from "./api";
import {SkeletonStatus, SkeletonTable} from "./LoadingSkeleton";
import { Empty } from "./components";
import { attendanceMeanings } from "./AttendanceMatrix";
import { compareCadetsForDisplay } from "../../../packages/domain/src/cadet-display-order";

export function FlightContactName({person, onSelect, children}) {
  return <button type="button" className="flight-contact-name" aria-label={"Contact details for "+name(person)}
    onClick={()=>onSelect(person)}>{children}</button>;
}

export function FlightAttendance({onSelect, onCorrect, correction, disabled, attendanceRevision}) {
  const [board, setBoard] = useState(null),
    [error, setError] = useState(""),
    [selected, select] = useState(""),
    [revision, refresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let timer;
    async function read() {
      try {
        const data = await api("/cadet?section="+encodeURIComponent(selected ? "flight:"+selected : "flight"), undefined, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setBoard({...data,selection:selected});
        setError("");
        if (data.refreshAt)
          timer = setTimeout(
            () => refresh((n) => n + 1),
            Math.min(
              2147483647,
              Math.max(
                1000,
                Date.parse(data.refreshAt) - Date.parse(data.asOf) + 100,
              ),
            ),
          );
      } catch (e) {
        if (!controller.signal.aborted) {
          setError(e.message);
        }
      }
    }
    read();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [revision, selected, attendanceRevision]);
  return (
    <section className="flight-roll">
      <header>
        <h2>Flight attendance</h2>
      </header>
      {!!board?.eventsForFlight?.length && <select className="flight-event-select" data-guide-target="flight-event" aria-label="Flight attendance event"
        value={selected} onChange={e=>select(e.target.value)}>
        <option value="">{!selected && board.flightEvent ? board.flightEvent.label+" (automatic)" : "Follow current event"}</option>
        {board.eventsForFlight.map(e=><option key={e.eventId} value={e.eventId}>{e.label}</option>)}
      </select>}
      {error ? (
        <p role="alert">{error}</p>
      ) : !board || board.selection !== selected ? (
        <SkeletonStatus label="Loading Flight attendance"><SkeletonTable columns={2} rows={5}/></SkeletonStatus>
      ) : !board.flightEvent ? (
        <Empty>No scheduled Flight events remain this semester.</Empty>
      ) : (
        <>
          {!board.eventsForFlight && <h3>{board.flightEvent.label}</h3>}
          <p className="flight-event-meta">
            <strong>{Date.parse(board.flightEvent.startAt) > Date.parse(board.asOf)
              ? "Up next"
              : Date.parse(board.flightEvent.endAt ?? board.flightEvent.startAt) <= Date.parse(board.asOf) ? "Completed" : "In progress"}</strong>
            <time dateTime={board.flightEvent.startAt}>
              {displayDate(board.flightEvent.startAt)}
            </time>
          </p>
          {board.members.length ? (
            <table className="personal-events" aria-label="Flight attendance">
              <thead><tr><th scope="col">Cadet</th><th scope="col">Attendance</th></tr></thead>
              <tbody>{[...board.members].sort(compareCadetsForDisplay).map(member => {
                const {personId,code,eventVersion,baseVersion,needsReview}=member;
                const event=board.flightEvent;
                const meaning=attendanceMeanings[code] || "Unmarked";
                const mark=<><span>{code && <strong>{code} </strong>}{meaning}</span>
                  {needsReview && <small>Needs review</small>}</>;
                const canCorrect=onCorrect && Number.isSafeInteger(eventVersion) && Number.isSafeInteger(baseVersion);
                return <tr key={personId}>
                  <th scope="row">
                    <FlightContactName person={member} onSelect={onSelect}>{member.lastName}, {member.firstName}</FlightContactName>
                  </th>
                  <td className="personal-mark" data-mark={code || ""}>
                    {canCorrect ? <button type="button" className="flight-mark" data-event={event.eventId} disabled={disabled}
                      aria-pressed={correction?.event.eventId===event.eventId && correction?.member.personId===personId}
                      aria-label={[name(member),code,meaning].filter(Boolean).join(", ")+", correct attendance"}
                      onClick={()=>onCorrect({member,event})}>{mark}</button> : <div className="flight-mark">{mark}</div>}
                  </td>
                </tr>;
              })}</tbody>
            </table>
          ) : (
            <Empty>No eligible Flight members for this event.</Empty>
          )}
        </>
      )}
    </section>
  );
}
