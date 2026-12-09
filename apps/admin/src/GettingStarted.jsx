import React, {useEffect, useRef, useState} from "react";
import {X} from "lucide-react";
import CoachMark from "./CoachMark";
import {pageLabel} from "./site-navigation";
import "./getting-started.css";

function readProgress(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    if (value && typeof value === "object") return value;
  } catch {}
  return {};
}

export default function GettingStarted({account, tours, open, onOpen, onClose, page, root, menuHost, mobile}) {
  const key = "shamrock.onboarding.v1." + account;
  const [progress, setProgress] = useState(() => readProgress(key));
  const [active, setActive] = useState(null);
  const heading = useRef(null);
  const next = tours.find(tour => !progress[tour.id]?.complete);
  const tour = tours.find(tour => tour.id === active);
  const savedStep = progress[tour?.id]?.step;
  const index = tour && Number.isInteger(savedStep) ? Math.max(0, Math.min(tour.steps.length - 1, savedStep)) : 0;
  const step = tour?.steps[index];

  const travel = step && page !== step.page;
  const openMenu = travel && mobile && !menuHost;
  const welcome = !open;
  const selector = travel
    ? openMenu ? '[data-guide-target="menu"]' : `[data-guide-page="${CSS.escape(step.page)}"]`
    : step ? `[data-guide-target="${step.target}"]`
      : welcome && mobile ? null : `[data-guide-target="${mobile ? "menu" : "guides"}"]`;

  useEffect(() => {
    if (!open || menuHost && !travel) return;
    const frame = requestAnimationFrame(() => {
      const control = travel && (menuHost ?? root).querySelector(selector);
      (control || heading.current)?.focus({preventScroll:true});
    });
    return () => cancelAnimationFrame(frame);
  }, [open, active, index, page, menuHost, travel, root, selector]);

  useEffect(() => {
    if (!open) return;
    function escape(event) {
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector("dialog[open]:not(#mobile-navigation)")) return;
      if (menuHost && !event.target.closest?.(".coach-layer")) return;
      event.preventDefault();
      close();
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  });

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

  function close() {
    update({deferred:true});
    setActive(null);
    onClose();
  }

  if (welcome && (!next || progress.deferred || menuHost)) return null;
  // A user who opens the phone menu during a lesson can still use it normally.
  if (menuHost && !travel) return null;

  return <CoachMark root={root} host={menuHost} selector={selector} stepKey={`${active}/${index}/${page}`} scrollTarget={!!step}>
    <button className="guide-close icon" type="button" aria-label="Close guide" onClick={close}><X size={18}/></button>
    {welcome ? <>
      <h2 id="getting-started-title">Getting started with SHAMROCK</h2>
      <p id="getting-started-instruction">Follow the controls you’ll use in this workspace.</p>
      <div className="guide-actions">
        <button className="primary" onClick={() => start(next)}>{progress[next.id] ? "Resume guide" : "Start guide"}</button>
        <button className="guide-secondary" onClick={close}>Do this later</button>
      </div>
    </> : step ? <>
      <p className="guide-status">{tour.title} · {index + 1} of {tour.steps.length}</p>
      <h2 id="getting-started-title" tabIndex={-1} ref={heading}>
        {openMenu ? "Open Menu" : travel ? `Select ${pageLabel(step.page)}` : step.title}
      </h2>
      <p id="getting-started-instruction">{openMenu ? `Find ${pageLabel(step.page)} in the navigation menu.`
        : travel ? `Open the highlighted page to continue.` : step.instruction}</p>
      <div className="guide-actions">
        <button className="guide-secondary" onClick={() => setActive(null)}>All guides</button>
        {index > 0 && <button onClick={() => goToStep(index - 1)}>Back</button>}
        {!travel && (index < tour.steps.length - 1
          ? <button className="primary" onClick={() => goToStep(index + 1)}>Next</button>
          : <button className="primary" onClick={() => {
            update({deferred:true, [tour.id]: {step:0, complete:true}});
            setActive(null);
            onClose();
          }}>Finish guide</button>)}
      </div>
    </> : <>
      <h2 id="getting-started-title" tabIndex={-1} ref={heading}>Getting started</h2>
      <p id="getting-started-instruction">{next ? "Your assigned guides are available here anytime." : "You’ve completed all guides for this workspace."}</p>
      <ul className="guide-list">
        {tours.map(item => <li key={item.id}>
          <span>{item.title}<small>{progress[item.id]?.complete ? "Complete" : "Required"}</small></span>
          <button aria-label={`${progress[item.id]?.complete ? "Replay" : progress[item.id] ? "Resume" : "Start"} ${item.title}`}
            onClick={() => start(item)}>{progress[item.id]?.complete ? "Replay" : progress[item.id] ? "Resume" : "Start"}</button>
        </li>)}
      </ul>
    </>}
  </CoachMark>;
}
