import {CADET_SCHOOLS, schoolForEmail} from "../../../packages/domain/src/school-account";

const campusNames = Object.values(CADET_SCHOOLS).filter(school => school !== "Notre Dame");
const tour = (id, title, steps) => ({id, title, steps});
const step = (page, target, title, instruction) => ({page, target, title, instruction});

const cadet = tour("cadet", "Cadet essentials", [
  step("My attendance", "attendance-credit", "Check your attendance", "Check your Overall and LLAB percentages. Each event below shows its recorded mark."),
  step("My attendance", "attendance-mark", "Request a correction", "Select a mark, choose the requested code, and enter a reason. You can close the form before sending."),
  step("My excusals", "excusal-event", "Request an excusal", "Choose an event, then enter the outcome and reason. Check previous requests and decisions above."),
  step("My profile", "contact-email", "Update your profile", "Other cadets see your Contact email in the Directory. Select Save changes after editing."),
  step("Submit attendance", "report-event", "Report who was present", "Choose the event and check who was present. Unchecked marks stay as recorded. Use Save for later to keep a draft in this browser."),
]);

const crosstown = tour("crosstown", "Crosstown attendance", [
  step("My profile", "university", "Check your school", "Verify your University. Your Contact email is the address cadets see in the Directory."),
  step("Submit attendance", "report-event", "Find the right PT roster", "For Mando PT, Trine and Valparaiso each use their school roster. Saint Mary’s and Holy Cross use their Flight roster. Secondary PT can span Flights."),
]);

const flight = tour("flight", "Flight Commander and Deputy Flight Commander", [
  step("My Flight", "flight-event", "Check Flight attendance", "See the roster for the current or next event. To check another event, use the selector. Choose Follow current event to return."),
  step("My Flight", "flight-flags", "Review attendance flags", "Review flags below the roster. Approve or deny eligible correction requests from your Flight. Squadron Commanders can also review requests."),
  step("Excusals", "excusal-search", "Check Flight excusals", "Search the queue for your Flight’s requests. The Squadron Commander makes the decisions."),
]);

const squadron = tour("squadron", "Squadron Commander", [
  step("Attendance reviews", "correction-detail", "Review corrections", "Check the event, requested code, and reason. Approve or deny the request. Approval updates the attendance record."),
  step("Excusals", "excusal-search", "Decide excusal requests", "Start with Needs a decision. Check the cadet, event, and reason before you confirm a decision."),
]);

const administrator = tour("administrator", "SHAMROCK administration", [
  step("Overview", "wing-roster", "Check Wing activity", "See Wing attendance, roster counts, and birthdays. Use Attendance records for individual marks and past semesters."),
  step("Events", "change-schedule", "Manage the event schedule", "Use Change schedule to adjust events. Check the semester, training week, and affected events before approving."),
  step("Cadets", "cadet-search", "Manage cadet records", "Find a cadet by search or filter. Select a field or the pencil to edit the profile."),
  step("Excusals", "excusal-search", "Find pending excusals", "Search pending requests or filter by Squadron or Flight. Decision buttons appear where you have permission."),
  step("System", "check-catalog", "Find system tools", "Run a record check to find missing profiles, event information, or Flight assignments. Your change history shows which edits you prepared and whether they were saved."),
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
