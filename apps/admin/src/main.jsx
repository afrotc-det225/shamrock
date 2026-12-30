import {downloadJson} from "./download-json";
import React, { lazy, Suspense, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {leadershipPages, pageLabel} from "./site-navigation";
import {wingAccess} from "./onboarding";
import { api, cachedWorkspaceState, startSession, label, logout, displayDate, eventTypes } from "./api";
import { Drawer, DismissEditorError, EditorError, EditorSuspended, Heading } from "./components";
import Events from "./Events";
import People, {cadetBrowseProfile} from "./People";
import CadetWorkspace from "./CadetWorkspace";
import Excusals from "./Excusals";
import AttendancePage from "./AttendancePage";
import Semester from "./Semester";
import SemesterReview from "./SemesterReview";
import Mail from "./Mail";
import { Overview } from "./Secondary";
import SystemTools from "./SystemTools";
import "@fontsource/libre-franklin/latin-400.css";
import "@fontsource/libre-franklin/latin-500.css";
import "@fontsource/libre-franklin/latin-600.css";
import "@fontsource/libre-franklin/latin-700.css";
import "@fontsource/barlow-condensed/latin-600.css";
import Brand from "./Brand";
import LoginScreen, {SignInSkeleton} from "./LoginScreen";
import AccountSettings from "./AccountSettings";
import WorkspaceNotice, { useWorkspaceNotice } from "./WorkspaceNotice";
import {workspaceFromUrl, pageFromUrl, writePageUrl, rememberSignInPage, restoreSignInPage} from "./page-url";
import WorkspaceShell from "./WorkspaceShell";
import WorkspaceStartup from "./WorkspaceStartup";
import { ViewAsSelector, changeView, previewEnded, previewUnavailable, viewAsStatus } from "./ViewAs";
import { retryWorkspaceRequest } from "./workspace-retry";
import "./style.css";
import {PageSkeleton} from "./LoadingSkeleton";

const ResourceManager = lazy(() => import("./ResourceManager"));
const Feedback = lazy(() => import("./Feedback"));
const Assistant = lazy(() => import("./Assistant").catch(() => ({
  default: function AssistantUnavailable() {
    return <section><Heading title="Assistant"/><p role="alert">Assistant could not load.</p>
      <button type="button" onClick={() => location.reload()}>Reload SHAMROCK</button></section>;
  },
})));

const profileFor = page => page === "Cadets" ? cadetBrowseProfile() : ({
  Leadership:"leadership", Attendance:"attendance", Excusals:"excusals",
  "Semester planning":"semester", Overview:"overview", Events:"events",
  Resources:"access", "Flight assignments":"access", History:"access", Feedback:"access", Assistant:"access", System:"access", Mail:"access",
}[page] || "full");
function App() {
  const [page, setPage] = useState(() => pageFromUrl("leadership") || "Overview"),
    [archiveVersion, setArchiveVersion] = useState(() => new URL(location.href).searchParams.get("semester") || "latest"),
    [data, setData] = useState(null),
    [error, setError] = useState(""),
    [errorSource, setErrorSource] = useState("read"),
    [notice, setNotice] = useWorkspaceNotice(),
    [busy, setBusy] = useState(false),
    [proposal, setProposal] = useState(null),
    [preparingSemester, setPreparingSemester] = useState(false),
    [signIn, setSignIn] = useState(false),
    [sessionInfo, setSessionInfo] = useState(null),
    [readOutage, setReadOutage] = useState(null),
    [sync, setSync] = useState("");
  const [workspaceDocument] = useState(() => !!document.querySelector(".workspace-start"));
  const [routeFamily, setRouteFamily] = useState(workspaceFromUrl);
  const [destination, setDestination] = useState(null);
  const [openedMail, setOpenedMail] = useState(page === "Mail");
  const [preview, setPreview] = useState(null);
  const [readProgress, setReadProgress] = useState({stage: "Checking access"});
  const pendingAbort = useRef(null);
  const pendingActions = useRef(0);
  const readIntent = useRef(0);
  const bootstrap = useRef(null);
  const initialize = () => {
    if (!bootstrap.current) bootstrap.current = startSession().then(async value => {
      if (value.viewAs?.status === "starting") {
        const interrupted = value.viewAs;
        try {
          const resumed = await changeView(interrupted.personId, interrupted.entryAuditId);
          value = {...value, viewAs:resumed.viewAs};
          if (resumed.directoryWorkspace && resumed.viewAs?.status === "ready" && workspaceFromUrl() !== "cadet")
            location.replace("/me");
        } catch (error) {
          if (error.code === "SIGN_IN_REQUIRED") throw error;
          if (error.code === "VIEW_AS_CANCELLED") {
            value = await startSession();
            if (!value.viewAs) location.replace("/overview");
          }
        }
      }
      if (!value.viewAs && value.administratorView===false && workspaceFromUrl()==="leadership") {
        const page=pageFromUrl("leadership");
        writePageUrl("cadet",["Flight assignments","Leadership","Cadets","Overview","Resources"].includes(page) ? page :
          page==="Feedback" ? "My feedback" : "My attendance",true);
        setRouteFamily("cadet");
      }
      setSessionInfo(value); setSignIn(false);
      setPreview(value.viewAs || null); return value;
    }).catch(error => { bootstrap.current = null; throw error; });
    return bootstrap.current;
  };
  const pendingRead = useRef(null),
    lastRead = useRef(0),
    readFailures = useRef(0),
    capacityRetryAt = useRef(0),
    live = useRef({});
  const pauseAtServiceLimit = (error) => {
    if (error.code !== "SERVICE_LIMIT_REACHED") return false;
    const reset = new Date(); reset.setUTCHours(24, 0, 0, 0);
    capacityRetryAt.current = error.retryAfterSeconds
      ? Date.now() + error.retryAfterSeconds * 1000 : reset.getTime();
    setReadOutage({limited:true, retryAt:capacityRetryAt.current});
    setSync("SHAMROCK has reached its daily limit. Updates will resume automatically.");
    return true;
  };
  const recordsUnavailable = (error) => {
    if (pauseAtServiceLimit(error)) return true;
    if (error.status >= 500 || error instanceof TypeError) {
      readFailures.current = Math.min(readFailures.current + 1, 4);
      const delay = Math.max((error.retryAfterSeconds || 0) * 1000,
        Math.min(300000, 60000 * 2 ** (readFailures.current - 1)));
      capacityRetryAt.current = Date.now() + delay;
      setReadOutage({limited:false, retryAt:capacityRetryAt.current});
      return true;
    }
    return false;
  };
  const requireSignIn = () => {
    bootstrap.current = null;
    setSessionInfo(null); setData(null); setReadOutage(null); setSignIn(true);
  };
  live.current = { busy, proposal, data, preview, page, sessionInfo, readOutage };
  const reload = async (force = false, profile, nextPage) => {
    if (!force && pendingRead.current) return pendingRead.current;
    const intent = ++readIntent.current;
    const currentSession = await initialize();
    if (workspaceFromUrl()==="cadet" ||
        !currentSession.viewAs && (currentSession.schoolLogin || currentSession.cadetWorkspace && workspaceFromUrl()!=="leadership")) return;
    if (intent !== readIntent.current)
      throw Object.assign(new Error("A newer view is loading."), {code:"SUPERSEDED"});
    if (pendingRead.current) {
      if (force && pendingAbort.current) { pendingAbort.current.superseded = true; pendingAbort.current.abort(); }
      await pendingRead.current.catch(() => null);
    }
    if (intent !== readIntent.current)
      throw Object.assign(new Error("A newer view is loading."), {code:"SUPERSEDED"});
    const controller = new AbortController();
    pendingAbort.current = controller;
    setReadProgress({stage: "Checking access"});
    profile ||= profileFor(live.current.page);
    const readState = () => api("/state", undefined, {profile, signal: controller.signal, onProgress: value => {
      if (!controller.signal.aborted && pendingAbort.current === controller) setReadProgress(value);
    }});
    const activePreview = currentSession.viewAs;
    const task = (activePreview ? retryWorkspaceRequest(readState, controller.signal) : readState()).then((value) => {
      if (controller.signal.aborted || pendingAbort.current !== controller || intent !== readIntent.current)
        throw Object.assign(new Error("A newer view is loading."), {code:"SUPERSEDED"});
      setData(value);
      setReadOutage(null); setError(""); capacityRetryAt.current = 0; readFailures.current = 0;
      setPreview(value.viewAs || null);
      bootstrap.current = Promise.resolve({...currentSession, viewAs:value.viewAs || null});
      if (
        (value.snapshot?.access || value.manifest?.access) &&
        (nextPage || live.current.page)!=="Flight assignments" &&
        !(value.snapshot?.access || value.manifest.access).capabilities.fullSnapshot
      ) {
        const allowed = profile === "excusals" ? "Excusals" : "Attendance";
        setPage(allowed);
        writePageUrl("leadership", allowed, true);
      } else {
        const resolved = nextPage || live.current.page;
        if (resolved === "Assistant" && (!value.meta?.assistantAvailable || value.viewAs)) {
          location.replace("/overview");
          return value;
        }
        if (nextPage) setPage(nextPage);
        writePageUrl("leadership", resolved, true);
      }
      lastRead.current = Date.now();
      setSync("");
      return value;
    }).catch(async error => {
      if (!controller.signal.aborted && activePreview && previewEnded(error)) {
        const ended = await changeView(null, activePreview.entryAuditId).catch(() => null);
        if (ended) { location.replace("/overview"); return; }
      }
      if(error.code==="CADET_WORKSPACE"){location.replace("/me");return;}
      controller.abort();
      if (controller.superseded) throw Object.assign(new Error("A newer view is loading."), {code:"SUPERSEDED"});
      if (error.name === "AbortError") throw new Error("Loading stopped.");
      // A failed read never creates a change receipt. Do not surface the generic
      // mutation recovery message returned by an upstream INTERNAL_ERROR.
      error.recordReadFailure = true;
      error.recordReadUnavailable = recordsUnavailable(error);
      if (activePreview && error.code !== "SIGN_IN_REQUIRED" && error.code !== "SERVICE_LIMIT_REACHED") {
        error.message = previewUnavailable;
      } else if (error.code !== "SIGN_IN_REQUIRED" && error.status !== 403) {
        error.message = error.code === "SERVICE_LIMIT_REACHED"
          ? "SHAMROCK will try loading cadet records again when the daily limit resets."
          : "SHAMROCK couldn’t load cadet records. Please try again in a few minutes.";
      }
      throw error;
    });
    pendingRead.current = task;
    try {
      return await task;
    } finally {
      if (pendingRead.current === task) pendingRead.current = null;
      if (pendingAbort.current === controller) pendingAbort.current = null;
    }
  };
  useEffect(() => {
    reload()
      .catch((e) => {
        if (e.code === "SUPERSEDED") return;
        if (!e.recordReadFailure) pauseAtServiceLimit(e);
        if (e.code === "SIGN_IN_REQUIRED") requireSignIn();
        else { setErrorSource("read"); setError(e.message); }
      });
  }, []);
  useEffect(() => {
    let timer,
      stopped = false,
      failures = 0;
    const schedule = () => {
      clearTimeout(timer);
      if (!stopped) {
        const remaining = capacityRetryAt.current - Date.now();
        timer = setTimeout(tick, remaining > 0 ? remaining : Math.min(300000, 60000 * 2 ** failures));
      }
    };
    const tick = async () => {
      const current = live.current;
      if (
        document.visibilityState === "visible" &&
        navigator.onLine &&
        Date.now() >= capacityRetryAt.current &&
        (current.data || (current.sessionInfo && current.readOutage)) &&
        !current.busy &&
        (!current.proposal || current.readOutage) &&
        (current.readOutage || !document.querySelector('dialog[open], form[data-dirty="true"]')) &&
        (current.readOutage || !["INPUT", "TEXTAREA", "SELECT"].includes(
          document.activeElement?.tagName,
        )) &&
        Date.now() - lastRead.current >= 15000
      ) {
        try {
          await reload();
          failures = 0;
        } catch (e) {
          if (e.code === "SUPERSEDED") { schedule(); return; }
          if (e.recordReadUnavailable) { schedule(); return; }
          failures = Math.min(failures + 1, 3);
          if (e.code === "SIGN_IN_REQUIRED" || e.status === 403) {
            setData(null);
            if (!current.preview) requireSignIn();
          } else setSync("Updates interrupted. Retrying automatically.");
        }
      }
      schedule();
    };
    const resume = () => {
      if (!stopped) void tick();
    };
    window.addEventListener("focus", resume);
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    schedule();
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener("focus", resume);
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, []);
  const reportFailure = e => {
    if (e.code === "SUPERSEDED") return;
    if (!e.recordReadFailure) pauseAtServiceLimit(e);
    if (e.code === "SIGN_IN_REQUIRED") requireSignIn();
    const deniedEdit = ["PERMISSION_MANAGER_REQUIRED","EXCUSAL_DECISION_NOT_AUTHORIZED"].includes(e.code) && !e.recordReadFailure;
    if (e.code === "SIGN_IN_REQUIRED" || (e.status === 403 && !deniedEdit)) {
      setData(null);
      setProposal(null);
    }
    if (deniedEdit || ["NATIVE_DROP_REVIEW_REQUIRED","PERMISSION_REFRESH_PENDING"].includes(e.code)) setProposal(null);
    setErrorSource(e.recordReadFailure ? "read" : "action");
    setError(e.message);
  };
  const run = async (fn) => {
    pendingActions.current++;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      reportFailure(e);
    } finally {
      if (--pendingActions.current === 0) setBusy(false);
    }
  };
  const propose = (operation, payload, close, reviewContext) =>
    run(async () => {
      const p = await api("/proposals", { operation, payload, ...(preview?{viewEntry:preview.entryAuditId}:{}) });
      setProposal({...p, operation, reviewContext, plan:operation==="transition.prepare" ? payload.plan : null});
      close?.();
    });
  const decisionReceipt = useRef(null);
  const decideExcusal = (payload, close) => run(async () => {
    const context = preview ? {viewEntry:preview.entryAuditId} : {};
    const key = JSON.stringify([context, payload]);
    if (decisionReceipt.current?.key !== key) {
      const receipt = await api("/proposals", {operation:"excusal.decide", payload, ...context});
      decisionReceipt.current = {key, id:receipt.id};
    }
    const saved = await api(`/proposals/${decisionReceipt.current.id}/apply`, {approved:true, ...context});
    decisionReceipt.current = null;
    close();
    setNotice(saved.message);
    await reload(true);
  });
  const apply = (entry, onConflict) =>
    run(async () => {
      try {
        const {id} = entry;
        let result = await api(`/proposals/${id}/apply`, { approved: true, ...(preview?{viewEntry:preview.entryAuditId}:{}) });
        // The capture journal allows 512 archive pages and 20 training weeks.
        // Stop on stalled progress instead of starting a second preparation.
        let lastSequence=0;
        for (let step=0; result.state==="continuing" && step<532; step++) {
          if (!Number.isInteger(result.sequence) || result.sequence<=lastSequence) break;
          lastSequence=result.sequence;
          setPreparingSemester(lastSequence);
          result = await api(`/proposals/${id}/apply`, { approved: true, ...(preview?{viewEntry:preview.entryAuditId}:{}) });
        }
        if (result.state==="permission-review") {
          setNotice("");
          setProposal({...entry, providerReview:result.command});
          return;
        }
        setNotice(result.message, result.state === "continuing" ? "info" : "success");
        setProposal(null);
        await reload(true);
      } catch (error) {
        if (error.status === 409 && onConflict) await onConflict();
        throw error;
      } finally {
        setPreparingSemester(false);
      }
    });
  const navigate = (value, fromHistory = false, semester = "latest") => {
    if (value === "Mail") setOpenedMail(true);
    if (value === "History") setArchiveVersion(fromHistory ? new URL(location.href).searchParams.get("semester") || "latest" : semester);
    if (!fromHistory) writePageUrl("leadership", value, false, semester);
    readIntent.current++;
    if (pendingAbort.current) { pendingAbort.current.superseded = true; pendingAbort.current.abort(); }
    setError("");
    setNotice("");
    const profile = profileFor(value);
    const cached = data && !readOutage && !pendingActions.current &&
      cachedWorkspaceState(profile, preview?.entryAuditId);
    if (cached) {
      setDestination(null);
      setData(cached);
      setPage(value);
      void reload(true, profile, value).catch(reportFailure);
      return;
    }
    // A tab switch can supersede an in-flight refresh.
    const needsRefresh = !data?.snapshot || pendingRead.current || pendingActions.current > 0;
    const needsSystemHistory = value === "System" && !data?.receiptsDeferred && !Array.isArray(data?.history);
    if (needsRefresh && (!["History", "Assistant", "System", "Mail", "Feedback", "Flight assignments", "Resources"].includes(value) || !data || needsSystemHistory)) {
      const next = {page:value};
      setDestination(next);
      setReadProgress(null);
      if (!data) setPage(value);
      void reload(true, profile, value).catch(reportFailure).finally(() =>
        setDestination(current => current === next ? null : current));
    } else {
      setDestination(null);
      setPage(value);
    }
  };
  useEffect(() => {
    const restore = () => {
      setRouteFamily(workspaceFromUrl());
      if (workspaceFromUrl() === "cadet") {
        readIntent.current++;
        if (pendingAbort.current) { pendingAbort.current.superseded = true; pendingAbort.current.abort(); }
        setDestination(null);
        return;
      }
      if (sessionInfo && !preview && (sessionInfo.schoolLogin || sessionInfo.administratorView===false)) return;
      navigate(pageFromUrl("leadership") || "Overview", true);
    };
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  });
  const cancelRead = () => {
    readIntent.current++;
    pendingAbort.current?.abort();
    setErrorSource("read");
    setError("Loading stopped.");
  };
  const viewAs = (person) => run(async () => {
    readIntent.current++;
    if (pendingAbort.current) {pendingAbort.current.superseded=true; pendingAbort.current.abort();}
    let result;
    try { result = await changeView(person?.personId || null, person ? null : preview?.entryAuditId); }
    catch (error) {
      if (error.code === "SIGN_IN_REQUIRED") throw error;
      const current = await api("/session",{}).catch(()=>null);
      if (current && current.viewAs?.entryAuditId !== preview?.entryAuditId) {
        if (!current.viewAs || current.viewAs.status === "ready") { location.replace("/overview"); return; }
        bootstrap.current = Promise.resolve(current);
        setPreview(current.viewAs); setData(null); setProposal(null);
      }
      setNotice(person ? "SHAMROCK couldn’t open this workspace. Please try again."
        : "SHAMROCK couldn’t return to your account. Please try Exit view again.", "info");
      return;
    }
    if (person && result.viewAs && result.viewAs.status !== "ready") {
      const status = result.viewAs.status;
      const ended = await changeView(null, result.viewAs.entryAuditId).catch(() => null);
      if (ended && !ended.viewAs) {
        setNotice(viewAsStatus[status] || "This account cannot be previewed.", "info");
        return;
      }
    }
    if (!person && result.viewAs) { location.replace("/overview"); return; }
    bootstrap.current = Promise.resolve({...sessionInfo, viewAs:result.viewAs});
    if(result.directoryWorkspace && result.viewAs?.status==="ready"){location.replace("/me");return;}
    if(person && result.viewAs?.status==="ready" && ["Assistant","System","Semester planning","Mail","Feedback"].includes(page)){
      location.assign("/attendance");return;
    }
    setPreview(result.viewAs);
    setProposal(null); setData(null); setNotice("");
    await reload(true);
  });
  const blockedPreview = preview && preview.status !== "ready";
  const access = data?.snapshot?.access || data?.manifest?.access;
  const scoped = access && !access.capabilities.fullSnapshot;
  const browseReady = page === "Cadets" ? ["cadets","cadet-details"].includes(data?.browse?.profile) : data?.browse?.profile === profileFor(page);
  const mailAvailable = !preview && (access?.capabilities.canViewAs === true || data?.meta.environment === "local");
  const feedbackAvailable = !preview && access?.capabilities.canViewAs === true && data?.meta.feedbackAvailable === true;
  const resourcesAvailable = !preview && access?.capabilities.canViewAs === true && data?.meta.hosted;
  const visiblePages = blockedPreview || (sessionInfo?.hosted && !access) ? [] : leadershipPages(!scoped, preview, data?.meta.assistantAvailable, mailAvailable, feedbackAvailable, resourcesAvailable);
  const navigationPage = destination?.page ?? page;
  const switchingPage = !!(destination && data && !blockedPreview);
  const guideAccount = !preview && access && sessionInfo?.guideAccount;
  const guides = guideAccount ? {
    account:guideAccount, legacyAccount:"administrator." + (sessionInfo.legacyGuideAccount || guideAccount),
    remoteProgress:sessionInfo.guideProgress, wing:true,
    gates:wingAccess(data,access.capabilities,mailAvailable),
    feedbackPath:feedbackAvailable ? "/feedback/admin" : null,
  } : null;
  const common = { ...data, propose, busy, readOnly: !!preview && !data?.meta.delegatedEdits, notify: setNotice, refresh: reload, run };
  useEffect(() => {
    if (!signIn) return;
    document.title = "Sign in | SHAMROCK";

  }, [signIn]);
  if (!sessionInfo && !signIn && !error && !readOutage) {
    if (!["cadet","leadership"].includes(routeFamily)) return workspaceDocument ? <WorkspaceStartup/> : <SignInSkeleton/>;
    const landing=pageFromUrl(routeFamily) || (routeFamily==="cadet" ? "My attendance" : "Overview");
    return <WorkspaceStartup workspace={routeFamily} page={landing}/>;
  }
  if (signIn) {
    const code = new URLSearchParams(location.search).get("signin");
    const message =
      code === "SCHOOL_EMAIL_REQUIRED"
        ? "Use your school email to sign in or create an account."
        : code === "EMAIL_VERIFICATION_REQUIRED"
        ? "Use an email code to verify your school address."
        : code === "EMAIL_NOT_CONFIGURED"
        ? "School email sign-in is temporarily unavailable. Please contact your SHAMROCK administrator."
        : code === "MICROSOFT_NOT_CONFIGURED"
        ? "Microsoft sign-in is unavailable. Try another sign-in option with the same school email."
        : code === "SERVICE_LIMIT_REACHED"
        ? "SHAMROCK couldn’t sign you in. Wait a few minutes and try again."
        : code === "AUTH_STORE_UNAVAILABLE"
        ? "Sign-in is temporarily unavailable. Please try again later."
        : code === "ACCESS_NOT_GRANTED"
        ? "This account does not have SHAMROCK access. Contact your administrator."
        : code === "SIGN_IN_LIMIT"
          ? "Please wait a few minutes before trying again."
          : code
            ? "Sign-in did not complete. Please try again."
            : "";
    return <LoginScreen message={message}/>;
  }

  // Account links belong to the signed-in user, even when roster reads are slow.
  const accountSettings = sessionInfo?.hosted && !preview ? <AccountSettings/> : null;
  let outageScreen = null;
  if(sessionInfo && (routeFamily==="cadet" ||
    !preview && (sessionInfo.schoolLogin || sessionInfo.administratorView===false || sessionInfo.cadetWorkspace && routeFamily!=="leadership")))
    return <>{accountSettings}<CadetWorkspace key={preview?.entryAuditId || "self"} session={{...sessionInfo,viewAs:preview}} requireSignIn={requireSignIn}/></>;
  if (sessionInfo && readOutage) {
    const retryTime = new Intl.DateTimeFormat(undefined, {
      hour:"2-digit", hourCycle:"h23", minute:"2-digit", timeZoneName:"short",
    }).format(new Date(readOutage.retryAt));
    outageScreen = <div className="login records-unavailable">
      <section className="login-brand"><Brand /></section>
      <main className="login-form">
        <span className="session-confirmed">Signed in securely</span>
        <h1>You're signed in</h1>
        <p role="status">Cadet records are temporarily unavailable.</p>
        <p>{readOutage.limited
          ? `SHAMROCK has reached its daily limit. We'll check again after ${retryTime}.`
          : `SHAMROCK could not load cadet records. We'll try again after ${retryTime}. You can stay on this page.`}</p>

        {error && errorSource === "action" && <div className="error" role="alert">{error}</div>}
        {busy && <small role="status">Checking records…</small>}
        <div className="outage-actions">
          <button disabled={busy || Date.now() < capacityRetryAt.current}
            onClick={() => run(() => reload(true))}>Retry records</button>
          {preview ? <button disabled={busy} onClick={() => viewAs(null)}>Exit view</button>
            : <button disabled={busy} onClick={() => run(logout)}>Sign out</button>}
        </div>
      </main>
    </div>;
  }

  return (
    <>
    {accountSettings}
    <div hidden={!!outageScreen} inert={outageScreen ? true : undefined}>
    <EditorSuspended.Provider value={!!outageScreen}>
    <DismissEditorError.Provider value={()=>{if(errorSource==="action")setError("");}}>
    <EditorError.Provider value={error}>
      <WorkspaceShell navigationPending={!access && !data?.snapshot && !blockedPreview && !error} fullWing={access?.capabilities.fullSnapshot} session={sessionInfo} preview={preview} guides={guides} onExitView={() => viewAs(null)} exitingView={busy}
        onSignOut={data?.meta.hosted ? () => run(logout) : undefined} tabTitle={outageScreen ? "Records unavailable" : navigationPage === "History" ? "Attendance history" : pageLabel(navigationPage)} pages={visiblePages} page={navigationPage === "History" ? "Attendance" : navigationPage} navigate={navigate}
        accountActions={!preview && !scoped && data?.meta.viewAsEnabled &&
              <ViewAsSelector people={data.snapshot?.people ?? (["cadets","leadership","cadet-details","semester"].includes(data.browse?.profile) ? data.list.people : null)} onSelect={viewAs} busy={busy} />}
        account={access && <p>{scoped ? "Flight or Squadron access" : "Administrator"}</p>} drawer={proposal?.plan ? (
          <SemesterReview plan={proposal.plan} roster={proposal.reviewContext} summary={proposal.summary}
            busy={busy} preparing={preparingSemester} error={error} apply={()=>apply(proposal)}
            close={()=>{if(!busy) {setProposal(null);setError("");}}}
            cancel={()=>run(async()=>{
              if(proposal.id) await api(`/proposals/${proposal.id}/cancel`,{});
              setProposal(null);
            })}/>
        ) : proposal && (
          <Drawer modal title="Review change" onClose={() => setProposal(null)}>
            <div className="fields">
              <h3>{proposal.summary.title}</h3>
              <p>{proposal.reviewContext?.attendanceTarget || displayTarget(proposal.summary.target, data?.snapshot || data?.list)}</p>
              <dl className="review">
                {proposal.summary.changes.map((c, i) => (
                  <React.Fragment key={i}>
                    <dt>{label(c.field)}</dt>
                    <dd>{displayValue(c.value, proposal.reviewContext || data?.snapshot || data?.list, c.field)}</dd>
                  </React.Fragment>
                ))}
              </dl>
              {proposal.providerReview && <p>Download the activation file and ask a SHAMROCK permission manager to apply it in Google Sheets. Then return here to check whether the semester is active.</p>}
              {proposal.summary.consequence && (
                <p className="notice">{proposal.summary.consequence}</p>
              )}
              {error && (
                <p role="alert" className="error">
                  {error}
                </p>
              )}
            </div>
            <footer className="actions">
              <button
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await api(`/proposals/${proposal.id}/cancel`, preview?{viewEntry:preview.entryAuditId}:{});
                    setProposal(null);
                  })
                }
              >
                {proposal.operation?.startsWith("transition.") ? "Back" : "Cancel change"}
              </button>
              {proposal.providerReview && <button type="button" disabled={busy}
                onClick={()=>downloadJson("shamrock-semester-activation.json",proposal.providerReview)}>
                Download reviewed command
              </button>}
              <button
                className="primary"
                disabled={busy}
                onClick={() => apply(proposal)}
              >
                {busy ? preparingSemester ? "Preparing semester…" : "Saving…" : proposal.providerReview ? "Check activation" :
                  proposal.operation==="transition.cancel" ? "Cancel preparation" :
                  proposal.operation==="transition.accept" ? "Activate semester" : "Apply change"}
              </button>
            </footer>
          </Drawer>
        )}>

            {sync && (
              <small className="sync-status" role="status">
                {sync}
              </small>
            )}

            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}
            <WorkspaceNotice notice={notice} onClear={setNotice}/>
            {switchingPage && <PageSkeleton page={navigationPage} progress={readProgress}/>}
            <div hidden={switchingPage} inert={switchingPage || undefined}>
              {!preview && mailAvailable && openedMail && (
                <div hidden={navigationPage !== "Mail"} inert={navigationPage !== "Mail" || undefined}>
                  <Mail key={JSON.stringify([data.manifest?.scope, data.manifest?.revision?.access])} visible={navigationPage === "Mail" && !outageScreen} />
                </div>
              )}
            {blockedPreview ? <section><Heading title="View as unavailable"/><p role="status">{viewAsStatus[preview.status] || "This account cannot be previewed."}</p></section> : !data || (!data.snapshot && !browseReady && !["History", "Assistant", "System", "Mail", "Feedback", "Flight assignments", "Resources"].includes(page) && !(page === "Events" && data.eventsList)) ? (
              error ? <button onClick={() =>
                run(() => { bootstrap.current = null; return reload(true); })
              }>Retry connection</button> : <PageSkeleton page={navigationPage}
                progress={readProgress} onCancel={cancelRead}/>
            ) : (
              <React.Fragment key={preview?.entryAuditId || "own-account"}>
                {!scoped && page === "Events" && <Events {...common} />}{" "}
                {!scoped && page === "Cadets" && (
                  <People key="cadets" {...common} />
                )}{" "}
                {!scoped && page === "Leadership" && (
                  <People key="leadership" leadership {...common} />
                )}{" "}
                {(page === "Attendance" || page === "History") && <AttendancePage
                  key={JSON.stringify([data.manifest?.generation, data.manifest?.revision?.access, preview?.entryAuditId])}
                  {...common} viewEntry={preview?.entryAuditId} archivesAllowed={Boolean(access?.capabilities.fullSnapshot && data.meta.hosted)}
                  archiveVersion={page === "History" ? archiveVersion : null}
                  onSemester={version => navigate(version ? "History" : "Attendance", false, version)} />}
                {page === "Excusals" && <Excusals {...common} onDecide={decideExcusal} />}{" "}
                {!scoped && page === "Resources" && <>
                  <Heading title="Resources"/>
                  {resourcesAvailable
                    ? <Suspense fallback={<PageSkeleton page="Resources"/>}><ResourceManager notify={setNotice}/></Suspense>
                    : <p>Open Resources in your cadet workspace.</p>}
                </>}
                {!preview && !scoped && page === "Feedback" && <>
                  <h1 className="page-title">Feedback</h1>
                  {feedbackAvailable
                    ? <Suspense fallback={<PageSkeleton page="Feedback"/>}><Feedback administrator notify={setNotice}/></Suspense>
                    : <p>Feedback management is unavailable for this account.</p>}
                </>}
                {!preview && !scoped && page === "Semester planning" && <Semester {...common} snapshot={data.snapshot || data.list} />}{" "}
                {!scoped && page === "Overview" && (
                  <Overview key={JSON.stringify([data.captureKey,data.viewAsRevision])} {...common} />
                )}{" "}
                {page === "Mail" && !preview && !mailAvailable &&
                  <><h1 className="page-title">Mail</h1><p>Mail is available to Wing administrators.</p></>}
                {!preview && !scoped && page === "System" && (
                  <SystemTools {...common} navigate={navigate} canMonitor={mailAvailable}
                    retry={apply} />
                )}{" "}
                {!preview && !scoped && data?.meta.assistantAvailable && page === "Assistant" && (
                  <Suspense fallback={<PageSkeleton page="Assistant"/>}><Assistant meta={data.meta} /></Suspense>
                )}
                {preview && ["Semester planning", "System", "Assistant", "Mail", "Feedback"].includes(page) && <p>Exit View as to use this page.</p>}
              </React.Fragment>
            )}
            </div>
      </WorkspaceShell>
    </EditorError.Provider>
    </DismissEditorError.Provider>
    </EditorSuspended.Provider>
    </div>
    {outageScreen}
    </>
  );
}
function displayTarget(target, s) {
  if (!s) return target;
  const request = s.requests?.find((r) => r.requestId === target);
  if (request)
    return `${
      request.personDisplayName ||
      s.people
        .filter((p) => p.personId === request.personId)
        .map((p) => `${p.firstName} ${p.lastName}`)
        .join("")
    } for ${s.events.find((e) => e.eventId === request.eventId)?.label || "Excusal"}`;
  return s.events?.find((e) => e.eventId === target)?.label || target;
}
function displayValue(value, s, key) {
  if (key === "Attendance code" && s?.attendanceMark) return s.attendanceMark;
  if (key === "startAt" || key === "endAt") return displayDate(value);
  if (key === "eventType") return eventTypes[value] || value;
  if (key === "status" && typeof value==="string") return value.charAt(0).toUpperCase()+value.slice(1);
  if (key === "name") {
    const person = s.people.find((p) => p.personId === value);
    if (person) return `${person.firstName} ${person.lastName}`;
  }
  if (key === "flightId")
    return s.flights.find((f) => f.flightId === value)?.label || "Unassigned";
  if (key === "termId")
    return s.terms.find((t) => t.termId === value)?.label || "New semester";
  if (key === "flightIds")
    return value
      .map(
        (id) =>
          s.flights.find((f) => f.flightId === id)?.label || "Unknown Flight",
      )
      .join(", ");
  if (key === "eligiblePersonIds")
    return value === null
      ? "Unknown historical roster"
      : `${value.length} ${value.length===1 ? "cadet" : "cadets"}`;
  if (value === null || value === "") return "Blank";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value))
    return value.length
      ? value.map((v, i) => <div key={i}>{displayValue(v, s, "")}</div>)
      : "None";
  if (typeof value === "object")
    return (
      <dl>
        {Object.entries(value).map(([k, v]) => (
          <React.Fragment key={k}>
            <dt>{label(k)}</dt>
            <dd>{displayValue(v, s, k)}</dd>
          </React.Fragment>
        ))}
      </dl>
    );
  return String(value);
}
restoreSignInPage();
createRoot(document.getElementById("root")).render(<App />);
