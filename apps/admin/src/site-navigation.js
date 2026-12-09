import {CalendarDays, ChevronsUp, ClipboardList, FileCheck2, Home, Layers, Mail, Settings, Signature, Sparkles, UserRound, Users} from "lucide-react";

const wingPages = [
  ["Overview", Home], ["Events", CalendarDays], ["Attendance", ClipboardList],
  ["Excusals", FileCheck2], ["Cadets", Users], ["Leadership", ChevronsUp],
  ["Semester planning", Layers], ["Signature Block", Signature], ["System", Settings],
];
export function leadershipPages(full, preview, assistantAvailable = false, mailAvailable = false) {
  if (!full) return wingPages.filter(([page]) => page === "Attendance" || page === "Excusals" || (!preview && page === "Signature Block"));
  if (preview) return wingPages.filter(([page]) => page !== "Semester planning" && page !== "System" && page !== "Signature Block");
  return [...wingPages, ...(mailAvailable ? [["Mail", Mail]] : []), ...(assistantAvailable ? [["Assistant", Sparkles]] : [])];
}

export function personalPages(state) {
  if (!state || state.registration) return [];
  return [
    ...(state.flightCommander ? [["My Flight", Users]] : []),
    ["My excusals", ClipboardList], ["My attendance", ClipboardList], ["Submit attendance", ClipboardList],
    ...(state.squadron || state.flightCommander ? [["Excusals", FileCheck2]] : []),
    ["Cadets", Users], ["Leadership", ChevronsUp], ["Overview", Home],
    ...(state.squadron ? [["Attendance reviews", FileCheck2]] : []),
    ["Signature Block", Signature], ["My profile", UserRound],
  ];
}
