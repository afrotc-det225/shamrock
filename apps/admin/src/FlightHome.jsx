import React, { useEffect, useState } from "react";
import { api, displayDate, name } from "./api";
import { Empty, Table } from "./components";
import { attendanceMeanings } from "./AttendanceMatrix";
import { compareCadetsForDisplay } from "../../../packages/domain/src/cadet-display-order";

export function FlightContactName({person, onSelect, children}) {
  return <button type="button" className="flight-contact-name" aria-label={"Contact details for "+name(person)}
    onClick={()=>onSelect(person)}>{children}</button>;
}

export function FlightAttendance({onSelect, onCorrect, disabled, attendanceRevision}) {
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
      {!!board?.eventsForFlight?.length && <select className="flight-event-select" aria-label="Flight attendance event"
        value={selected} onChange={e=>select(e.target.value)}>
        <option value="">{!selected && board.flightEvent ? board.flightEvent.label+" (automatic)" : "Follow current event"}</option>
        {board.eventsForFlight.map(e=><option key={e.eventId} value={e.eventId}>{e.label}</option>)}
      </select>}
      {error ? (
        <p role="alert">{error}</p>
      ) : !board ? (
        <p role="status">Loading attendance…</p>
      ) : board.selection !== selected ? (
        <p role="status">Loading attendance…</p>
      ) : !board.flightEvent ? (
        <Empty>No scheduled Flight events remain this semester.</Empty>
      ) : (
        <>
          {!board.eventsForFlight && <h3>{board.flightEvent.label}</h3>}
          <p>
            {Date.parse(board.flightEvent.startAt) > Date.parse(board.asOf)
              ? "Up next"
              : Date.parse(board.flightEvent.endAt ?? board.flightEvent.startAt) <= Date.parse(board.asOf) ? "Completed" : "In progress"}{" "}
            ·{" "}
            <time dateTime={board.flightEvent.startAt}>
              {displayDate(board.flightEvent.startAt)}
            </time>
          </p>
          {board.members.length ? (
            <Table headers={["Cadet", "Attendance"]}>
              {[...board.members].sort(compareCadetsForDisplay).map((m) => (
                <tr key={m.personId}>
                  <td>
                    <FlightContactName person={m} onSelect={onSelect}>{m.lastName}, {m.firstName}</FlightContactName>
                  </td>
                  <td>
                    {onCorrect && Number.isSafeInteger(m.eventVersion) && Number.isSafeInteger(m.baseVersion) ?
                      <button type="button" className="flight-mark code-label" data-mark={m.code || ""} disabled={disabled}
                        aria-label={name(m)+" · "+(attendanceMeanings[m.code] || "Unmarked")+", correct attendance"}
                        onClick={()=>onCorrect({member:m,event:board.flightEvent})}>
                        {m.code && <strong>{m.code} </strong>}{attendanceMeanings[m.code] || "Unmarked"}
                      </button> : <span className="flight-mark code-label" data-mark={m.code || ""}>{attendanceMeanings[m.code] || "Unmarked"}</span>}
                    {m.needsReview && <small className="flight-review">Needs review</small>}
                  </td>
                </tr>
              ))}
            </Table>
          ) : (
            <Empty>No eligible Flight members for this event.</Empty>
          )}
        </>
      )}
    </section>
  );
}
