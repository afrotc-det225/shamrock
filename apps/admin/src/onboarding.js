import {CADET_SCHOOLS, schoolForEmail} from "../../../packages/domain/src/school-account";

const campusNames = Object.values(CADET_SCHOOLS).filter(school => school !== "Notre Dame");
const tour = (id, title, steps) => ({id, title, steps});
const step = (page, target, title, instruction) => ({page, target, title, instruction});

const cadet = tour("cadet", "Cadet essentials", [
  step("My attendance", "attendance-credit", "Check your attendance", "Overall and LLAB show your attendance credit. Find an event below to see its recorded mark."),
  step("My attendance", "attendance-mark", "Request a correction", "Select an event’s mark to open the correction form. Choose the requested code and enter a reason. You can close the form to practice without sending a request."),
  step("My excusals", "excusal-event", "Request an excusal", "Choose an event type and event, then enter the requested outcome and your reason. Previous requests and decisions are above this form."),
  step("My profile", "contact-email", "Update your profile", "Contact email is the address other cadets see in the Directory. Update your profile here and use Save changes when you’re ready."),
  step("Submit attendance", "report-event", "Report who was present", "Choose an event type and event. Check the cadets who were present and select Submit attendance. Unchecked names keep their existing marks. Use Save for later to keep a draft in this browser."),
]);

const crosstown = tour("crosstown", "Crosstown attendance", [
  step("My profile", "university", "Check your school", "Check that University shows your school. Use Contact email to share the address you check most often in the Cadet directory."),
  step("Submit attendance", "report-event", "Find the right PT roster", "For Mando PT, Trine and Valparaiso each report their own school across Flights. Saint Mary’s and Holy Cross report with their Flights. Secondary PT can include eligible cadets across Flights. Check the event and roster before reporting."),
]);

const flight = tour("flight", "Flight Commander and Deputy Flight Commander", [
  step("My Flight", "flight-event", "Follow your Flight’s attendance", "Open the Flight roster for the current or next scheduled event. Choose a different event from the event selector, or use Follow current event to switch back."),
  step("My Flight", "flight-flags", "Review attendance flags", "Look below the roster for Flagged attendance. Resolve requests assigned to Flight review. Requests for a specific code go to the Squadron Commander for a decision."),
  step("Excusals", "excusal-search", "Check the status of Flight excusals", "Use the Excusal queue to check the requests and decisions visible to your Flight. The Squadron Commander handles decisions."),
]);

const squadron = tour("squadron", "Squadron Commander", [
  step("Attendance reviews", "correction-detail", "Decide attendance corrections", "Use Attendance corrections to review the event, requested code, and cadet’s reason. Approve or deny the request. Approval updates the attendance record."),
  step("Excusals", "excusal-search", "Decide excusal requests", "Open the Excusal queue and start with Needs a decision. Check the cadet, event, and reason before choosing a decision and confirming it."),
]);

const administrator = tour("administrator", "SHAMROCK administration", [
  step("Overview", "wing-roster", "Check Wing activity", "Wing overview summarizes Wing attendance, roster counts, and birthdays. Open Attendance records when you need to inspect individual marks or choose a past semester."),
  step("Events", "change-schedule", "Manage the event schedule", "Use Events to add an event or open Change schedule. Check the semester, training week, and affected events before approving a schedule change."),
  step("Cadets", "cadet-search", "Manage cadet records", "Search or filter the Cadet directory. Select a field or use the pencil to open the cadet’s profile. Review the selected record before saving."),
  step("Excusals", "excusal-search", "Find pending excusals", "Open the Excusal queue to find pending requests. Use the Squadron and Flight filters when available. Decision buttons appear where your account has permission."),
  step("System", "check-catalog", "Find system and semester tools", "Use Check catalog to look for configuration problems and Change history to find receipts. Open Semester planning for the next semester and review the proposed changes before applying them."),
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
