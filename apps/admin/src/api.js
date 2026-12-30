import { eventZone } from "./time";
import { workspaceFromUrl } from "./page-url";
import { decodeBrowse } from "./browse";
import { hydrateReporting } from "./reporting";
import { loadSnapshot, loadEventsList } from "../snapshot-client";
let csrf;
let workspaceEntry;
const adminKey="shamrock.administratorView";
export async function switchAdministratorView(active) {
  const {id}=await api("/administrator-view",{active});
  clearWorkspaceReads();
  if (active && id) sessionStorage.setItem(adminKey,id);
  else sessionStorage.removeItem(adminKey);
}
let retainedCapture;
let retainedEvents;
let retainedState;
let retainedWingCharts;
const retainedViews = new Map();
function clearWorkspaceReads() {
  retainedCapture = undefined;
  retainedEvents = undefined;
  retainedState = undefined;
  retainedWingCharts = undefined;
  retainedViews.clear();
}

export function cachedWingCharts(captureKey, viewAsRevision, revision) {
  if (retainedWingCharts?.captureKey === captureKey &&
      retainedWingCharts?.viewAsRevision === viewAsRevision &&
      JSON.stringify(retainedWingCharts?.revision) === JSON.stringify(revision)) return retainedWingCharts;
}

const revisionOf = data => JSON.stringify([data?.captureKey,data?.manifest?.scope,data?.manifest?.generation,data?.manifest?.revision,data?.viewAsRevision]);
export function cachedWorkspaceState(profile, viewEntry) {
  const cached = retainedViews.get(profile);
  if (cached && (cached.viewAs?.entryAuditId || null) === (viewEntry || null)) return cached;
}

export async function api(path, body, options = {}) {
  const profile = options.profile || "full";
  const previous = path === "/state" ? retainedViews.get(profile) || retainedState : null;
  const wantsBrowse = ["cadets","cadet-details","leadership","overview","attendance","excusals","semester"].includes(profile);
  const matchingProfile = previous?.browse ? (previous.browse.profile === profile || (profile === "events" && previous.browse.profile === "event-list")) : !wantsBrowse;
  const conditional = previous?.transport === "paged-v1" && matchingProfile &&
    (profile !== "events" || previous.eventsList || previous.snapshot);
  const sheet = ["/feedback","/feedback/admin","/feedback/demo/scan"].includes(path) && options.sheet;
  const adminView=typeof location!=="undefined" && workspaceFromUrl()==="leadership" && sessionStorage.getItem(adminKey);
  const response = await fetch(`/api${path}${path === "/state" ? `?profile=${encodeURIComponent(profile)}` : ""}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      ...(adminView ? {"x-shamrock-view":adminView} : {}),
      ...(workspaceEntry && workspaceEntry!=="self" && ["/semester/current","/feedback","/feedback/demo/scan"].includes(path.split("?")[0]) ? {"x-shamrock-workspace":workspaceEntry} : {}),
      ...(workspaceEntry && body===undefined && path.split("?")[0]==="/cadet" ? {"x-shamrock-workspace":workspaceEntry} : {}),
      ...(body === undefined ? {} : { "content-type": sheet ? "application/octet-stream" : "application/json", "x-shamrock-csrf": csrf || "" }),
      ...(conditional && previous.browse?.profile==="attendance" && !previous.viewAs ? {"x-shamrock-delta":"corrections-v1"} : {}),
      ...(sheet ? {"x-shamrock-sheet":encodeURIComponent(JSON.stringify(body))} : {}),
      ...(conditional ? {"x-shamrock-capture": encodeURIComponent(JSON.stringify({
        captureKey:previous.captureKey,revision:previous.manifest.revision,viewAsRevision:previous.viewAsRevision??null,
      }))} : {}),
    },
    ...(body === undefined ? {} : { body: sheet || JSON.stringify(body) }),
    signal: options.signal,
    keepalive: options.keepalive,
  });
  let data = await response.json();
  options.signal?.throwIfAborted();
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) clearWorkspaceReads();
    const detail = data.error?.message;
    const message = detail === "Expected a stable identifier."
      ? "Choose an item from the list and try again."
      : detail === "Expected bounded, trimmed text."
      ? "Check for blank fields or text that’s too long, then try again."
      : detail;
    const error = new Error(message || "SHAMROCK couldn’t complete your request. Please try again.");
    error.code = data.error?.code;
    if(error.code==="ADMINISTRATOR_VIEW_REQUIRED" && adminView) {
      sessionStorage.removeItem(adminKey);
      location.replace("/me");
    }
    if(error.code==="WORKSPACE_SWITCHED" && body===undefined) location.replace(data.error.workspace==="personal" ? "/me" : "/overview");
    error.status = response.status;
    const retryAfter = response.headers.get("retry-after");
    if (/^\d+$/.test(retryAfter || "") && Number(retryAfter) >= 1 && Number(retryAfter) <= 86400)
      error.retryAfterSeconds = Number(retryAfter);
    throw error;
  }
  if (path === "/state") {
    if (data.attendanceDelta) {
      const delta=data.attendanceDelta, base=previous?.browse;
      if (base?.profile!=="attendance" || previous.viewAs || data.captureKey!==previous.captureKey ||
          delta.from!==base.revision.operations || delta.revision.access!==base.revision.access ||
          delta.revision.administration!==base.revision.administration || !Array.isArray(delta.rows) ||
          delta.rows.length!==delta.revision.operations-delta.from || delta.rows.length>64 ||
          delta.rows.some((r,i)=>!Array.isArray(r) || r.length!==5 || r[3]!==delta.from+i+1))
        throw Object.assign(new Error("Reload the attendance matrix."),{code:"SNAPSHOT_CHANGED"});
      const corrections=JSON.parse(base.tables.corrections).concat(delta.rows);
      const browse={...base,revision:delta.revision,tables:{...base.tables,corrections:JSON.stringify(corrections)}};
      data={...previous,reportingTime:data.reportingTime,browse,list:undefined,reporting:undefined,
        manifest:{...previous.manifest,revision:delta.revision}};
    }
    if (data.captureUnchanged) {
      if (!previous || previous.captureKey !== data.captureKey ||
          (previous.viewAsRevision??null) !== (data.viewAsRevision??null))
        throw Object.assign(new Error("Reload SHAMROCK with current account access."), {code:"SNAPSHOT_CHANGED"});
      data = {...previous,reportingTime:data.reportingTime,viewAs:data.viewAs,viewAsRevision:data.viewAsRevision};
    }
    if (revisionOf(retainedState) !== revisionOf(data)) retainedViews.clear();
    if (data.browse) {
      const loaded = data.list || data.overview || data.eventsList ? data : await decodeBrowse(data);
      options.signal?.throwIfAborted();
      retainedState=loaded;
      retainedViews.set(profile, loaded);
      return loaded;
    }
    if (data.viewAs && data.viewAs.status !== "ready") {
      clearWorkspaceReads();
      return data;
    }
    if (data.transport === "paged-v1") {
      retainedState = data;
      // Section counts differ between lightweight state and a complete capture.
      // Cache identity is the authenticated capture, authority, scope and revision.
      const key = JSON.stringify([data.captureKey, data.manifest.environment, data.manifest.generation,
        data.manifest.revision, data.manifest.access, data.manifest.scope, data.viewAsRevision]);
      if (options.profile === "access" && data.manifest.access.capabilities.fullSnapshot) return data;
      if (options.profile === "events" && !data.viewAs && data.manifest.access.capabilities.fullSnapshot && retainedCapture?.key !== key) {
        data.eventsList = data.eventsList ?? (retainedEvents?.key === key ? retainedEvents.eventsList :
          await loadEventsList(data, (nextPath,nextBody)=>api(nextPath,nextBody,{signal:options.signal}),options.onProgress));
        options.signal?.throwIfAborted();
        retainedEvents = {key,eventsList:data.eventsList};
        retainedViews.set(profile, data);
        return data;
      }
      if (retainedCapture?.key === key)
        data.snapshot = retainedCapture.snapshot;
      else {
        data.snapshot = await loadSnapshot(data,
          (nextPath, nextBody) => api(nextPath, nextBody, {signal: options.signal}), options.onProgress);
        options.signal?.throwIfAborted();
        retainedCapture = { key, snapshot: data.snapshot };
      }
    }
    const loaded = hydrateReporting(data);
    if (loaded.snapshot) retainedViews.set(profile, loaded);
    return loaded;
  }
  if(path==="/session" || path==="/view-as") workspaceEntry=data.viewAs?.entryAuditId || "self";
  if (path === "/view-as") clearWorkspaceReads();
  if (path === "/wing-charts") retainedWingCharts = data;
  return data;
}
let activityListeners;
function trackSessionActivity(result) {
  activityListeners?.abort();
  if (!result.idleSession) return;
  const controller = new AbortController();
  activityListeners = controller;
  let next = 0;
  // Only foreground visits and real interactions count. No heartbeat or polling.
  function record(event) {
    if (document.visibilityState !== "visible" || (event && !event.isTrusted)) return;
    const now = Date.now();
    if (now < next) return;
    next = now + 60000;
    fetch("/api/session/activity", {
      method: "POST", headers: { "x-shamrock-csrf": result.csrf },
      keepalive: true, signal: controller.signal,
    }).then(response => {
      if (response.status === 401 || response.status === 403) controller.abort();
      else if (!response.ok) next = Date.now() + 10000;
    }).catch(() => { next = Date.now() + 10000; });
  }
  for (const type of ["pointerdown", "keydown", "wheel", "touchmove", "visibilitychange", "pageshow"])
    window.addEventListener(type, record, { capture: true, passive: true, signal: controller.signal });
  record();
}

export async function startSession() {
  clearWorkspaceReads();
  const result = await api("/session", {});
  if (!result.viewAs && result.administratorView===false) sessionStorage.removeItem(adminKey);
  csrf = result.csrf;
  trackSessionActivity(result);
  return result;
}
export const name = (p) =>
  p ? [p.firstName, p.lastName].filter(Boolean).join(" ") : "Unknown cadet";
export const label = (key) =>
  ({
    asYear: "AS year",
    flightPathStatus: "Flight Path",
    cipBroadArea: "CIP broad area",
    cipCode: "CIP code",
    afsc: "AFSC",
    dateOfBirth: "Date of birth",
    photoLink: "Photo link",
    columnLabel: "Attendance header",
    startAt: "Starts",
    endAt: "Ends",
    expectedGroup: "Expected attendees",
    trainingWeek: "Training week",
    displayOrder: "Display order",
    flightId: "Flight",
    eligiblePersonIds: "Expected cadets",
    flightIds: "Flights",
    termId: "Semester",
    eventType: "Type",
    reportsTo: "Reports to",
    cellPhone: "Cell phone",
    officePhone: "Office phone",
    officeLocation: "Office location",
  })[key] ||
  (key.includes(" ") ? key : key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (s) => s.toUpperCase()));
export const eventTypes = {
  mando: "Mando PT",
  secondary: "Secondary PT",
  llab: "LLAB",
  other: "Other",
};
export const years = [
  "AS100",
  "AS150",
  "AS200",
  "AS250",
  "AS300",
  "AS400",
  "AS500",
  "AS700",
  "AS800",
  "AS900",
  "AF Civ",
];
export const statuses = [
  "Participating 1/4",
  "Enrolled 2/4",
  "Active 3/4",
  "Ready 4/4",
  "Inactive",
  "Commissioned",
  "Dropped",
];
export const profileFields = [
  "lastName",
  "firstName",
  "asYear",
  "rank",
  "role",
  "university",
  "email",
  "phone",
  "dorm",
  "cipBroadArea",
  "cipCode",
  "afsc",
  "homeTown",
  "homeState",
  "classYear",
  "dateOfBirth",
  "flightPathStatus",
  "photoLink",
];
export const displayDate = (value, timeZone = eventZone) =>
  value
    ? new Intl.DateTimeFormat("en-US", {
        year: "numeric", month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
        timeZone, timeZoneName: "short",
      }).format(new Date(value))
    : "Not scheduled";

export async function logout() {
  const response = await fetch("/auth/logout", {
    method: "POST",
    headers: { "x-shamrock-csrf": csrf || "" },
  });
  if (!response.ok) {
    const failure = await response.json().catch(() => null);
    throw new Error(failure?.error?.message || "Sign-out did not complete. Please reload.");
  }
  clearWorkspaceReads();
  activityListeners?.abort();
  location.assign("/");
}
