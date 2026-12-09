import React, {useEffect, useRef, useState} from "react";
import {ChevronLeft,X} from "lucide-react";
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

  const title = welcome ? "Getting started with SHAMROCK" : openMenu ? "Open Menu"
    : travel ? `Select ${pageLabel(step.page)}` : step?.title ?? "Getting started";
  return <CoachMark root={root} host={menuHost} selector={selector} stepKey={`${active}/${index}/${page}`} scrollTarget={!!step}>
    <div className="guide-header">
      <h2 id="getting-started-title" tabIndex={open ? -1 : undefined} ref={heading}>{title}</h2>
      {step && <span className="guide-progress">{index + 1} of {tour.steps.length}</span>}
      <button className="guide-close" type="button" aria-label="Close guide" onClick={close}><X size={17} aria-hidden="true"/></button>
    </div>
    {welcome ? <>
      <p id="getting-started-instruction">Learn where to find the controls you’ll use most.</p>
      <div className="guide-actions">
        <button className="guide-secondary" onClick={close}>Do this later</button>
        <button className="primary" onClick={() => start(next)}>{progress[next.id] ? "Resume guide" : "Start guide"}</button>
      </div>
    </> : step ? <>
      <p id="getting-started-instruction">{openMenu ? `Find ${pageLabel(step.page)} in the navigation menu.`
        : travel ? `Open the highlighted page to continue.` : step.instruction}</p>
      {(!travel || index > 0) && <div className="guide-actions">
        {index > 0 && <button className="guide-secondary guide-back" onClick={() => goToStep(index - 1)}>
          <ChevronLeft size={16} aria-hidden="true"/>Back
        </button>}
        {!travel && (index < tour.steps.length - 1
          ? <button className="primary" onClick={() => goToStep(index + 1)}>Next</button>
          : <button className="primary" onClick={() => {
            update({deferred:true, [tour.id]: {step:0, complete:true}});
            setActive(null);
            onClose();
          }}>Finish guide</button>)}
      </div>}
    </> : <>
      <p id="getting-started-instruction">{next ? "Choose a guide." : "You’ve completed all guides for this workspace."}</p>
      <ul className="guide-list">
        {tours.map(item => {
          const status = progress[item.id];
          const action = status?.complete ? "Replay" : status ? "Resume" : "Start";
          return <li key={item.id}>
            <span>{item.title}<small>{status?.complete ? "Complete" : "Required"}</small></span>
            <button aria-label={`${action} ${item.title}`} onClick={() => start(item)}>{action}</button>
          </li>;
        })}
      </ul>
    </>}
  </CoachMark>;
}
