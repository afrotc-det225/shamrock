// Only reviewed source paths enter the assistant bundle. The build reads Git
// objects from the release commit, never local provider files or working data.
export const areas = {
  "Application architecture and request routing": "apps/admin/hosted/worker.mjs",
  "Wing reporting and historical comparisons": "apps/admin/hosted/wing-charts.mjs",
  "Google adapter entry points": "apps/google-adapter/src/index.ts",
  "Excusal queue": "apps/admin/src/attendance-events.mjs",
  "Birthday agenda": "apps/admin/src/birthday-agenda.mjs",
  "Wing overview": "apps/admin/src/OverviewInsights.jsx",
  "Wing charts": "apps/admin/src/WingCharts.jsx",
  "Cadet profile and submissions": "apps/admin/src/CadetWorkspace.jsx",
  "Cadet profile fields": "apps/admin/src/ProfileField.jsx",
  "Flight home": "apps/admin/src/FlightHome.jsx",
  "Cadet directory and Leadership": "apps/admin/src/People.jsx",
  "Directory roster views": "apps/admin/src/RosterViews.jsx",
  "Attendance matrix": "apps/admin/src/AttendanceMatrix.jsx",
  "Attendance page": "apps/admin/src/AttendancePage.jsx",
  "Excusals page": "apps/admin/src/Excusals.jsx",
  "Semester planner": "apps/admin/src/Semester.jsx",
  "Event management page": "apps/admin/src/Events.jsx",
  "Cadet sorting": "packages/domain/src/cadet-display-order.ts",
  "Attendance corrections": "apps/worker/src/corrections.ts",
  "Sunday closeout": "packages/domain/src/closeout.ts",
  "Excusal permissions": "apps/worker/src/excusal-scope.ts",
  "Semester transitions": "packages/domain/src/transitions.ts",
  "Panel caching": "apps/worker/src/panel-cache.ts",
  "Sheet protections": "apps/google-adapter/src/frontend-protections.ts",
  "Sheet edits": "apps/google-adapter/src/frontend-input.ts",
};
export const runnable = {
  "Sunday closeout": "closeoutCode",
  "Cadet sorting": "compareCadetsForDisplay",
  "Excusal queue": "currentExcusalRequests",
  "Birthday agenda": "birthdayGroups",
};
export function patchSourceArea(question, classifiedArea, files = {}) {
  const identifiers = new Set(question.match(/[A-Za-z0-9_./-]+/g) ?? []);
  const named = Object.entries(areas).filter(([area, path]) =>
    identifiers.has(path) || identifiers.has(path.split("/").pop()) || identifiers.has(runnable[area]));
  if (named.length === 1) return named[0][0];
  // Maintainers often identify a screen by the wording they see on it.
  for (const phrase of question.matchAll(/["“‘']([^"”’'\n]{4,120})["”’']/g)) {
    const matches=Object.keys(areas).filter(area=>files[area]?.includes(phrase[1]));
    if(matches.length===1) return matches[0];
  }
  return classifiedArea;
}

// Keep this policy identical in the Worker, test container and publisher.
// New modules can only be created directly in an existing source directory.
const names = new Map(Object.entries(areas).map(([name,path])=>[path,name]));
export const areaFor = path => names.get(path) ?? path;
export const pathFor = area => Object.hasOwn(areas,area) ? areas[area] : area;
const modulePath = /^apps\/admin\/src\/[A-Za-z][\w-]{0,79}\.(?:jsx|js|mjs|css|ts)$/;
const testPath = /^apps\/admin\/tests\/[A-Za-z][\w-]{0,79}\.test\.mjs$/;
const businessPath = /^(?:apps\/worker|packages\/domain)\/src\/(?:cadet-personal-attendance|event-rosters|flight-attendance|member-overview|organizational-catalog|reporting-context|frontend-reporting|profile-fields|wing-organization)\.ts$/;
// Explicit application modules. Entry points, auth, infrastructure, secrets,
// the queue, approval UI and the publisher stay outside generated changes.
const serverPath=/^apps\/admin\/hosted\/(?:chat-history|events-list|operational-reports|roster-questions|roster-query|semester-history|semester-draft|wing-charts|oplan|afrotc-context|browse)\.mjs$/;
const extraBusiness=/^(?:apps\/worker|packages\/domain)\/src\/(?:cadet-workspace|closeout|corrections|flight-roles|flight-role-assignment|frontend-transport|legacy-history|notifications|panel-browse|panel-cache|panel-delta|panel-read|profile-choices|retained-history-summary|system-monitor|transitions|transition-transport|wing-positions)\.ts$/;
const newBusiness=/^(?:apps\/worker|packages\/domain)\/src\/feature-[a-z][a-z0-9-]{0,63}\.ts$/;
const newServer=/^apps\/admin\/hosted\/feature-[a-z][a-z0-9-]{0,63}\.mjs$/;
const googlePath=/^apps\/google-adapter\/src\/(?:forms-layout|frontend-layout|frontend-views|frontend-dashboard|frontend-supplemental|frontend-catalog-legend|frontend-history-summary)\.ts$/;
const businessModule=path=>businessPath.test(path)||extraBusiness.test(path)||serverPath.test(path)||newBusiness.test(path)||newServer.test(path);
const guidance = ["docs/public/README.md","apps/admin/README.md"];
export function reviewedPath(path) {
  return typeof path==="string" && (names.has(path) || modulePath.test(path) ||
    testPath.test(path) || businessModule(path) || googlePath.test(path) || guidance.includes(path));
}
export function writable(path,exists) {
  if(!reviewedPath(path))return false;
  if(!exists)return modulePath.test(path) || testPath.test(path) || newBusiness.test(path) || newServer.test(path);
  return (modulePath.test(path) || businessModule(path) || googlePath.test(path) || guidance.includes(path)) && ![
    "apps/admin/hosted/worker.mjs","apps/admin/src/assistant-sandbox.js",
    "apps/admin/src/assistant-cases.mjs","apps/admin/src/MaintenanceProposal.jsx",
  ].includes(path);
}
export function validateEdits(edits,files){
  if(!Array.isArray(edits) || !edits.length || edits.length>24 ||
    new TextEncoder().encode(JSON.stringify(edits)).length>30000)throw Error("Limit the patch to 24 edits and 30 KB.");
  const changes=new Map();
  return edits.map(({area,path,before,after})=>{
    if(!reviewedPath(path) || area!==areaFor(path))throw Error("Use a path in the release catalog.");
    const exists=Object.hasOwn(files,area);
    if(!writable(path,exists))throw Error("Read-only or unknown file: "+path);
    if(typeof before!=="string" || typeof after!=="string" || before===after ||
       after.includes("\0") || /(?:sk-(?:proj-)?[\w-]{20,}|github_pat_|gh[pousr]_[\w]{24,}|-----BEGIN .*PRIVATE KEY|docs\.google\.com\/(?:forms|spreadsheets)\/d\/[\w-]{20,})/.test(after))
      throw Error("Invalid replacement or sensitive text in "+path);
    const key=path.toLowerCase();
    if(!changes.has(key))changes.set(key,[]);
    const existing=changes.get(key);
    if(changes.size>8)throw Error("Limit this proposal to eight files.");
    if(!exists){
      if(before!=="" || !after.trim() || existing.length || Object.keys(files).some(a=>pathFor(a).toLowerCase()===key))
        throw Error("New files need an unused name, an empty before and complete contents: "+path);
    }else{
      const source=files[area], start=source.indexOf(before);
      if(!before || start<0 || source.indexOf(before,start+1)>=0)throw Error("Match exactly one original excerpt in "+path);
      const end=start+before.length;
      if(existing.some(r=>start<r.end && end>r.start))throw Error("Combine overlapping edits in "+path);
      existing.push({start,end});
    }
    if(!exists)existing.push({start:0,end:0});
    return {area,path,before,after};
  });
}

// All offsets refer to the original bytes, even if a replacement introduces
// another edit's anchor. Never interpret dollar signs as replacement patterns.
export function applyEdits(edits,files){
  const outputs=new Map();
  for(const edit of validateEdits(edits,files)){
    if(!outputs.has(edit.path))outputs.set(edit.path,[]);
    outputs.get(edit.path).push(edit);
  }
  for(const [path,group] of outputs){
    const source=files[group[0].area] ?? "";
    let result=source;
    for(const {before,after} of group.sort((a,b)=>source.indexOf(b.before)-source.indexOf(a.before))){
      const start=source.indexOf(before);
      result=result.slice(0,start)+after+result.slice(start+before.length);
    }
    if(result===source || !result.trim())throw Error("Empty or unchanged file: "+path);
    outputs.set(path,result);
  }
  return outputs;
}

// Re-evaluated independently on the Worker, runner and trusted publisher.
export function deploymentTarget(edits){
  if(!Array.isArray(edits) || !edits.length || edits.length>24)return null;
  let application=false,google=false;
  for(const {path} of edits){
    if(testPath.test(path) || guidance.includes(path))continue;
    if(!writable(path,true))return null;
    if(googlePath.test(path))google=true;
    else if(modulePath.test(path) || businessModule(path))application=true;
    else return null;
  }
  if(google)return application ? null : "google";
  return application ? "website" : null;
}
export const websiteOnly=edits=>deploymentTarget(edits)==="website";

export function publicationSafe(edits){
  return Array.isArray(edits) && edits.length>0 && edits.every(({after})=>{
    if(typeof after!=="string")return false;
    return !/(?:[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b(?:\+?1[ .-]?)?\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}\b|(?:drive|docs)\.google\.com\/(?:[^\s]+\/d\/|open\?id=)[\w-]{18,}|\b(?:school|google)\.[a-f0-9]{64}|(?:api[_-]?key|secret|token|password|cookie|authorization)\s*[:=]\s*["'][^"']{8,}|\b[a-zA-Z0-9_-]{48,}\b)/i.test(after);
  });
}
