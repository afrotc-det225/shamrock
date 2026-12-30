import {Library, MessageSquareText, CalendarDays, ChevronsUp, ClipboardCheck, ClipboardList, FileCheck2, Home, Layers, Mail, Send, Settings, Signature, Sparkles, UserRound, Users, UsersRound} from "lucide-react";

const labels = {
  Overview: "Wing overview",
  Cadets: "Cadet directory",
  Attendance: "Attendance records",
  Excusals: "Excusal queue",
  "Attendance reviews": "Attendance corrections",
  System: "System tools",
};

export const personalHome = "My attendance";
export const pageLabel = page => labels[page] ?? page;

const wingGroups = [
  ["Wing", [
    ["Overview", Home], ["Events", CalendarDays], ["Attendance", ClipboardList],
    ["Excusals", FileCheck2], ["Feedback", MessageSquareText], ["Cadets", Users], ["Leadership", ChevronsUp], ["Resources", Library], ["Assistant", Sparkles],
  ]],
  ["Administration", [["Semester planning", Layers], ["Mail", Mail], ["System", Settings]]],
];
const wingPages = wingGroups.flatMap(([, pages]) => pages);

export function leadershipPages(full, preview, assistantAvailable = false, mailAvailable = false, feedbackAvailable = false, resourcesAvailable = false) {
  if (!full) return wingPages.filter(([page]) => page === "Attendance" || page === "Excusals");
  return wingPages.filter(([page]) => {
    if (page === "Assistant") return !preview && assistantAvailable;
    if (page === "Feedback") return !preview && feedbackAvailable;
    if (page === "Resources") return !preview && resourcesAvailable;
    if (page === "Mail") return !preview && mailAvailable;
    return !preview || !["Semester planning", "System"].includes(page);
  });
}

export function personalPages(state) {
  if (!state || state.registration) return [];
  if (state.awaitingFlight) return [
    ["Overview", Home], ["Cadets", Users], ["Leadership", ChevronsUp],
    ...(state.feedback ? [["My feedback", MessageSquareText]] : []),
    ["My profile", UserRound], ["Signature Block", Signature], ["Resources", Library], [personalHome, ClipboardList],
  ];
  return [
    [personalHome, ClipboardList], ["My excusals", FileCheck2],
    ...(state.feedback ? [["My feedback", MessageSquareText]] : []), ["My profile", UserRound],
    ...(state.flightCommander ? [["My Flight", Users]] : []),
    ...(state.squadron ? [["Attendance reviews", ClipboardCheck]] : []),
    ...(state.squadron || state.flightCommander ? [["Excusals", FileCheck2]] : []),
    ["Submit attendance", Send],
    ["Overview", Home], ["Cadets", Users], ["Leadership", ChevronsUp], ["Signature Block", Signature], ["Resources", Library],
  ];
}

const personalGroups = [
  ["My records", [personalHome, "My excusals", "My feedback", "My profile"]],
  ["Attendance operations", ["My Flight", "Attendance reviews", "Excusals", "Submit attendance", "Attendance"]],
  ["Wing resources", ["Overview", "Cadets", "Leadership", "Signature Block", "Resources"]],
];

export function navigationGroups(workspace, fullWing, leadership, personal, flights=false) {
  const entries = new Map();
  const sources = workspace === "cadet" ? [["leadership", leadership], ["cadet", personal]]
    : [["cadet", personal], ["leadership", leadership]];
  for (const [source, pages] of sources) {
    for (const [page, Icon] of pages) entries.set(page, [page, Icon, source]);
  }

  const groups = workspace === "leadership" && fullWing !== false
    ? wingGroups.map(([label, pages]) => [label, pages.map(([page]) => page)])
    : personalGroups;
  return groups.map(([label, pages]) => {
    const links=pages.map(page => entries.get(page)).filter(Boolean);
    if (flights && pages.includes("Leadership")) {
      const at=links.findIndex(([title])=>title==="Leadership");
      links.splice(at<0 ? links.length : at+1,0,["Flight assignments",UsersRound,workspace]);
    }
    return [label,links];
  })
    .filter(([, links]) => links.length);
}
