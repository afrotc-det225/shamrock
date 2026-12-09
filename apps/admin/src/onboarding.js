import {CADET_SCHOOLS, schoolForEmail} from "../../../packages/domain/src/school-account";

const campusNames = Object.values(CADET_SCHOOLS).filter(school => school !== "Notre Dame");
const tour = (id, title, steps) => ({id, title, steps});
const step = (page, title, instruction) => ({page, title, instruction});

const cadet = tour("cadet", "Cadet essentials", [
  step("My attendance", "Check your attendance", "Start with your Overall and LLAB percentages. Find an event in the list to see the attendance recorded for it."),
  step("My attendance", "Request a correction", "Select the event’s attendance mark, including an Unmarked entry. Choose the correct code, explain what happened, and select Send for Squadron review. Check My correction requests on this page for the outcome."),
  step("My excusals", "Request an excusal", "Find Request an excusal below your previous requests. Choose the event, select the requested outcome, and explain the conflict. Return to this page to see the decision."),
  step("My profile", "Update your profile", "Edit your Directory information and select Save changes. Use Contact email for the address you want other cadets to see. Your school email is used for sign-in and official notices."),
  step("Submit attendance", "Report who was present", "Choose an event type and event. Check the cadets who were present and select Submit attendance. Unchecked names keep their existing marks. Use Save for later to keep a draft in this browser."),
]);

const crosstown = tour("crosstown", "Crosstown attendance", [
  step("My profile", "Check your school", "Check that University shows your school. Use Contact email to share the address you check most often in the Cadet directory."),
  step("Submit attendance", "Find the right PT roster", "For Mando PT, Trine and Valparaiso each report their own school across Flights. Saint Mary’s and Holy Cross report with their Flights. Secondary PT can include eligible cadets across Flights. Check the event and roster before reporting."),
]);

const flight = tour("flight", "Flight Commander and Deputy Flight Commander", [
  step("My Flight", "Follow your Flight’s attendance", "Open the Flight roster for the current or next scheduled event. Choose a different event from the event selector, or use Follow current event to switch back."),
  step("My Flight", "Review attendance flags", "Look below the roster for Flagged attendance. Resolve requests assigned to Flight review. Requests for a specific code go to the Squadron Commander for a decision."),
  step("Excusals", "Check the status of Flight excusals", "Use the Excusal queue to check the requests and decisions visible to your Flight. The Squadron Commander handles decisions."),
]);

const squadron = tour("squadron", "Squadron Commander", [
  step("Attendance reviews", "Decide attendance corrections", "Use Attendance corrections to review the event, requested code, and cadet’s reason. Approve or deny the request. Approval updates the attendance record."),
  step("Excusals", "Decide excusal requests", "Open the Excusal queue and start with Needs a decision. Check the cadet, event, and reason before choosing a decision and confirming it."),
]);

const administrator = tour("administrator", "SHAMROCK administration", [
  step("Overview", "Check Wing activity", "Wing overview summarizes Wing attendance, roster counts, and birthdays. Open Attendance records when you need to inspect individual marks or choose a past semester."),
  step("Events", "Manage the event schedule", "Use Events to add an event or open Change schedule. Check the semester, training week, and affected events before approving a schedule change."),
  step("Cadets", "Manage cadet records", "Search or filter the Cadet directory. Select a field or use the pencil to open the cadet’s profile. Review the selected record before saving."),
  step("Excusals", "Find pending excusals", "Open the Excusal queue to find pending requests. Use the Squadron and Flight filters when available. Decision buttons appear where your account has permission."),
  step("System", "Find system and semester tools", "Use Check catalog to look for configuration problems and Change history to find receipts. Open Semester planning for the next semester and review the proposed changes before applying them."),
]);

export function cadetTours(state) {
  if (!state?.profile?.personId || state.registration) return [];
  const schools = [state.profile.university?.trim(), schoolForEmail(state.profile.email || "")];
  return [
    cadet,
    ...(schools.some(school => campusNames.includes(school)) ? [crosstown] : []),
    ...(state.flightCommander ? [flight] : []),
    ...(state.squadron ? [squadron] : []),
  ];
}

export const administratorTours = [administrator];
