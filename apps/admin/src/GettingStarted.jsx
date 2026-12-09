import React, {useEffect, useRef, useState} from "react";
import {pageLabel} from "./site-navigation";
import "./getting-started.css";

function readProgress(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    if (value && typeof value === "object") return value;
  } catch {}
  return {};
}

export default function GettingStarted({account, tours, open, onOpen, onClose, page, navigate}) {
  const key = "shamrock.onboarding.v1." + account;
  const [progress, setProgress] = useState(() => readProgress(key));
  const [active, setActive] = useState(null);
  const heading = useRef(null);
  const next = tours.find(tour => !progress[tour.id]?.complete);
  const tour = tours.find(tour => tour.id === active);
  const savedStep = progress[tour?.id]?.step;
  const index = tour && Number.isInteger(savedStep) ? Math.max(0, Math.min(tour.steps.length - 1, savedStep)) : 0;
  const step = tour?.steps[index];

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => heading.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open, active, index]);

  function update(changes) {
    const saved = {...progress, ...readProgress(key), ...changes};
    setProgress(saved);
    try { localStorage.setItem(key, JSON.stringify(saved)); } catch {}
  }

  function start(item) {
    const saved = progress[item.id];
    update({[item.id]: saved?.complete ? {step:0, complete:true} : saved ?? {step:0, complete:false}});
    setActive(item.id);
    onOpen();
  }

  function goToStep(stepIndex) {
    update({[tour.id]: {step:stepIndex, complete:progress[tour.id]?.complete === true}});
  }

  if (!open) {
    if (!next || progress.deferred) return null;
    return <section className="getting-started invitation" aria-label="Getting started">
      <div><h2>Getting started with SHAMROCK</h2>
        <p>Learn the tasks you’ll use in this workspace.</p></div>
      <div className="guide-actions">
        <button className="primary" onClick={() => start(next)}>
          {progress[next.id] ? "Resume guide" : "Start guide"}
        </button>
        <button onClick={() => update({deferred:true})}>Do this later</button>
      </div>
    </section>;
  }

  function close() {
    update({deferred:true});
    onClose();
  }

  return <section className="getting-started guide-panel" aria-labelledby="getting-started-title">
    {step ? <>
      <p className="guide-status">{tour.title} · Step {index + 1} of {tour.steps.length}</p>
      <h2 id="getting-started-title" tabIndex={-1} ref={heading}>{step.title}</h2>
      <p>{step.instruction}</p>
      <div className="guide-actions">
        {index > 0 && <button onClick={() => goToStep(index - 1)}>Back</button>}
        {page !== step.page && <button onClick={() => { navigate(step.page); heading.current?.focus(); }}>Open {pageLabel(step.page)}</button>}
        {index < tour.steps.length - 1
          ? <button className="primary" onClick={() => goToStep(index + 1)}>Next</button>
          : <button className="primary" onClick={() => {
            update({[tour.id]: {step:0, complete:true}});
            setActive(null);
          }}>Finish guide</button>}
        <button className="guide-secondary" onClick={() => setActive(null)}>All guides</button>
        <button className="guide-secondary" onClick={close}>Close guide</button>
      </div>
    </> : <>
      <h2 id="getting-started-title" tabIndex={-1} ref={heading}>Getting started</h2>
      <p>{next
        ? "Complete the guides assigned to this workspace. You can come back to them anytime from the menu."
        : "You’ve completed all guides for this workspace."}</p>
      <ul className="guide-list">
        {tours.map(item => <li key={item.id}>
          <span>{item.title}<small>{progress[item.id]?.complete ? "Complete" : "Required"}</small></span>
          <button aria-label={`${progress[item.id]?.complete ? "Replay" : progress[item.id] ? "Resume" : "Start"} ${item.title}`}
            onClick={() => start(item)}>{progress[item.id]?.complete ? "Replay" : progress[item.id] ? "Resume" : "Start"}</button>
        </li>)}
      </ul>
      <div className="guide-actions"><button onClick={close}>Close guide</button></div>
    </>}
  </section>;
}
