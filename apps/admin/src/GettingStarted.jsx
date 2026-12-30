import React, {useEffect, useLayoutEffect, useRef, useState} from "react";
import {ArrowRight, BookOpen, Check, Search, X} from "lucide-react";
import {api} from "./api";
import {reportInstruction, reportKeywords} from "./guides/report";
import CoachMark from "./CoachMark";
import {availableGuides} from "./onboarding";
import {pageLabel} from "./site-navigation";
import {useGuideProgress} from "./useGuideProgress";
import "./getting-started.css";

function GuideLibrary({tours, progress, start, page, wing, unavailable}) {
  const [query,setQuery] = useState("");
  const words = query.trim().toLowerCase().split(/\s+/);
  const groups = new Map();
  for (const item of tours) {
    const content = [item.title,pageLabel(item.page),item.id==="report-attendance" ? reportKeywords : "",...item.steps.flatMap(([title,body])=>[title,body])].join(" ").toLowerCase();
    if (!words.every(word=>content.includes(word))) continue;
    const group = !wing && ["request-excusal","report-attendance"].includes(item.id) ? "Common tasks"
      : !item.note && item.page===page ? "On this page"
      : !item.gate ? "Personal guides"
      : ["My feedback","Feedback"].includes(item.page) ? "Training feedback"
      : wing ? "Wing tasks" : "Assigned duties";
    if (!groups.has(group)) groups.set(group,[]);
    groups.get(group).push(item);
  }
  const order = wing ? ["On this page","Wing tasks","Training feedback","Personal guides"]
    : ["Common tasks","On this page","Personal guides","Assigned duties","Training feedback"];
  return <>
    <label className="guide-search"><Search size={16} aria-hidden="true"/>
      <input type="search" placeholder="Search guides" aria-label="Search guides" value={query}
        onChange={event=>setQuery(event.target.value)}/>
    </label>
    <div className="guide-results">
      {order.filter(group=>groups.has(group)).map(group=><section key={group}>
        <h3>{group}</h3>
        <ul className="guide-list">{groups.get(group).map(item=>{
          const status = progress[item.id];
          const action = status?.complete ? "Replay" : status ? "Resume" : "Start";
          return <li key={item.id}>
            <button type="button" data-guide-id={item.id} aria-label={action+" "+item.title} onClick={()=>start(item)}>
              <span>{item.title}</span>
              {status?.complete ? <Check size={16} aria-label="Complete"/> : status ? <small>Resume guide</small> : <ArrowRight size={16} aria-hidden="true"/>}
            </button>
          </li>;
        })}</ul>
      </section>)}
      {!groups.size && <p role="status">No guides found. Try a shorter search.</p>}
      {unavailable && <p role="status">Couldn’t check feedback duties. Reopen Getting started to try again.</p>}
    </div>
  </>;
}

export default function GettingStarted({account, legacyAccount, remoteProgress, gates, wing, awaiting, assign,
  receipt, onGuideConfirmation, reportInfo, feedbackPath, open, onOpen, onClose, page, navigate, root, menuHost, mobile}) {
  const [progress, update] = useGuideProgress(account, legacyAccount, remoteProgress);
  const [offerWelcome] = useState(() => !!remoteProgress && !progress.offered && !progress.deferred);
  const [minimized,setMinimized] = useState(false);
  const [active, setActive] = useState(null);
  const [index, setIndex] = useState(0);
  const [permissions,setPermissions] = useState(null);
  const heading = useRef(null);
  const feedback = permissions?.path===feedbackPath ? permissions.access : null;
  const tours = availableGuides({gates,wing,awaiting,assign,feedback});
  const tour = tours.find(item=>item.id===active);
  const initialReceipt = useRef(receipt);
  const confirmed = receipt && receipt!==initialReceipt.current && receipt.guide===active;
  // The active guide stays open with the result. Don't put a second message over it.
  useLayoutEffect(() => {
    if (confirmed) onGuideConfirmation?.();
  }, [confirmed, onGuideConfirmation]);
  const report = active==="report-attendance";
  const step = tour?.steps[index];
  const last = confirmed || index===tour?.steps.length-1;
  const extraHelp = report && (index===3 || index===4);
  const count = report ? 4 : tour?.steps.length;
  const number = report ? Math.min(index+1,4) : index+1;
  const destination = step?.[3] || tour?.page;
  const travel = step && !tour.note && page!==destination;
  const welcome = !open;
  const showWelcome = offerWelcome && welcome && !progress.deferred && !menuHost;

  useEffect(()=>{
    if (!open || !feedbackPath) return;
    const controller = new AbortController();
    const {signal} = controller;
    api(feedbackPath+"?guides=1",undefined,{signal})
      .then(access=>{if (!signal.aborted) setPermissions({path:feedbackPath,access});})
      .catch(()=>{if (!signal.aborted) setPermissions({path:feedbackPath,error:true});});
    return ()=>controller.abort();
  },[open,feedbackPath]);

  useEffect(() => {
    if (showWelcome && !progress.offered) update({offered:true});
  }, [showWelcome, progress.offered, update]);

  // Leave the whole form accessible while someone types or adds an event.
  useEffect(()=>{
    if (!open || !step || travel || minimized || tour.note) return;
    const hide = event => {
      if (window.innerWidth < 1280 && event.target.matches('.cadet-compose textarea[name="reason"], [data-guide-target="additional-event"], [data-guide-target="report-search"], [data-guide-target="report-checked"]'))
        setMinimized(true);
    };
    root.addEventListener("focusin",hide);
    root.addEventListener("input",hide);
    return ()=>{
      root.removeEventListener("focusin",hide);
      root.removeEventListener("input",hide);
    };
  },[root, open, step, travel, minimized, tour?.note]);

  const selector = travel ? mobile && !menuHost ? '[data-guide-target="menu"]'
    : '[data-guide-page="'+CSS.escape(destination)+'"]'
    : confirmed ? null
    : report && !tour.note && index===5 && reportInfo?.hasSearch ? '[data-guide-target="report-search"]'
    : step ? tour.note ? null : step[2].split(" || ")
        .map(s=>s.startsWith("[data-guide-target=") ? s : "main "+s).join(" || ")+" || main h1"
    : mobile ? null : '[data-guide-target="guides"]';

  useEffect(() => {
    if (!open || minimized || menuHost && !travel) return;
    const control = travel && (menuHost ?? root).querySelector(selector);
    (control || heading.current)?.focus({preventScroll:true});
  }, [open, active, index, page, menuHost, travel, root, selector, minimized]);

  function close() {
    update({deferred:true});
    setMinimized(false);
    setActive(null);
    setIndex(0);
    setPermissions(null);
    onClose();
  }
  useEffect(() => {
    if (!open && !showWelcome) return;
    function escape(event) {
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector('dialog[open]:not(#mobile-navigation), [popover="auto"]:popover-open')) return;
      if (menuHost && !event.target.closest?.(".coach-layer")) return;
      event.preventDefault();
      close();
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  });

  function showStep(item, i) {
    setIndex(i);
    setActive(item.id);
    const target = item.steps[i][3] || item.page;
    if (!item.note && page!==target) navigate(target);
    if (!progress[item.id]?.complete) update({deferred:true,[item.id]:{step:i,complete:false}});
  }
  function start(item) {
    initialReceipt.current = receipt;
    const saved = progress[item.id];
    if (welcome) onOpen();
    showStep(item,saved?.complete ? 0 : Math.min(item.steps.length-1,saved?.step ?? 0));
  }
  function library() {
    update({deferred:true});
    setMinimized(false);
    setActive(null);
    setIndex(0);
    onOpen();
  }

  if (welcome && !showWelcome) return null;
  if (menuHost && (!travel || minimized)) return null;

  if (minimized && step && !confirmed) return <CoachMark root={root} stepKey="minimized" minimized>
    <button type="button" onClick={()=>setMinimized(false)}><BookOpen size={16}/>Resume guide</button>
  </CoachMark>;

  const title = welcome ? "What do you need to do?" : travel ? "Open "+pageLabel(destination)
    : confirmed ? (report ? "Attendance submitted" : "Request submitted")
    : step?.[0] ?? "Getting started";
  const instruction = confirmed
    ? <><span>{receipt.message}</span>{!report && " Check My excusals for your Squadron Commander’s decision."}</>
    : report ? reportInstruction(index,reportInfo,mobile,step[1]) : step?.[1];
  return <CoachMark root={root} host={menuHost} selector={selector} stepKey={active+"/"+index+"/"+page}
    dock={mobile && !travel && (confirmed || (report && index>=1) || (active==="request-excusal" && (index===2 || index===5)))} library={!welcome && !step} scrollTarget={!!step}>
    <div className="guide-header">
      <h2 id="getting-started-title" tabIndex={open ? -1 : undefined} ref={heading}>{title}</h2>
      {step && !confirmed && <span className="guide-progress">{extraHelp ? "Help" : number+" of "+count}</span>}
      <button className="guide-close" type="button" aria-label={step && last ? "Dismiss guide" : "Close guide"} onClick={close}><X size={17} aria-hidden="true"/></button>
    </div>
    {welcome ? <>
      <p id="getting-started-instruction">{awaiting
        ? "Waiting for a Flight? You can read the guides now. Attendance and excusals open when you join a Flight."
        : "You can always return to these guides in Getting started."}</p>
      <ul className="guide-list">{tours.slice(0,2).map(item=><li key={item.id}>
        <button type="button" onClick={()=>start(item)}>{item.title}<ArrowRight size={16}/></button>
      </li>)}</ul>
      <div className="guide-actions">
        <button onClick={close}><span>Dismiss</span></button>
        <button className="primary" onClick={library}><span>All guides</span></button>
      </div>
    </> : step ? <>
      {tour.note && <p className="guide-note">{tour.note}</p>}
      <p id="getting-started-instruction">{travel
        ? (mobile && !menuHost ? "Open Menu, then go to " : "Go to ")+pageLabel(destination)+" to continue."
        : mobile || confirmed ? instruction : instruction.replace(/\bTap\b/g,"Click").replace(/\btap\b/g,"click")}</p>
      {report && index===2 && !confirmed && !travel && <div className="report-guide-help">
        <button onClick={()=>showStep(tour,3)}>Missing someone?</button>
        <button onClick={()=>showStep(tour,4)}>Finish later?</button>
      </div>}
      <div className="guide-actions">
        <button className="guide-all" aria-label="All guides" onClick={library}><BookOpen size={18}/></button>
        {!tour.note && !confirmed && <button className="guide-minimize" onClick={()=>setMinimized(true)}><span>Hide guide</span></button>}
        {index > 0 && !confirmed && <button onClick={()=>showStep(tour,report && index>=3 ? 2 : index-1)}><span>Back</span></button>}
        {!travel && (!last
          ? <button className="primary" onClick={()=>showStep(tour,report && index>=2 ? 5 : index+1)}><span>Next</span></button>
          : <button className="primary" onClick={()=>{
            update({[tour.id]:{step:0,complete:true}});
            close();
          }}><span>Close guide</span></button>)}
      </div>
    </> : <GuideLibrary {...{tours,progress,start,page,wing}} unavailable={permissions?.error}/>}
  </CoachMark>;
}
