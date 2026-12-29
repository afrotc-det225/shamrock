export const signInSteps = [
  ["Already in the Directory?", "Use the school email listed in SHAMROCK. Choose Sign in with Google for that account, or Sign in with Email to use a password or an email code."],
  ["Joining for the first time?", "Choose Sign in with Email, then Create account. If your invitation opens Create account, use Continue with Google or Verify school email. Complete your profile. If you don’t know your Flight, ask whoever sent your invitation."],
  ["Seeing Create profile again?", "If you already have a profile, choose Use my existing profile and verify your original school email. If you can’t access that inbox, ask a SHAMROCK administrator for help."],
  ["Forgot your password?", "Under Sign in with Email, choose Forgot password? and verify your school inbox. If available, choose Send email code to sign in without a password."],
  ["Using a shared computer?", "Leave Remember me unchecked and sign out when you finish. Google sign-in can keep you signed in on this device."],
  ["Awaiting Flight assignment?", "You can check My profile, Cadet directory and Leadership now. Attendance and excusals open when you join a Flight. If you need an excusal sooner, contact your chain of command."],
];

const eventType = '[data-guide-target="report-event"]';
const reportEvent = 'select[name="event"] || ' + eventType;
const attendanceMark = '[data-guide-target="attendance-mark"] || .empty';
const requestStatus = '.personal-excusals [data-status] || .queue-empty';
const accountSettings = '.profile-account-settings || .profile-identity h2';
const received = '.feedback button[aria-label="Received"] || .fb-week h3 || .feedback .empty';

export const personalGuides = [
  {
    id:"request-excusal", title:"Request an excusal", page:"My excusals",
    steps:[
      ["Planning to miss an event?", "Request an excusal by 1700 Sunday for the coming week. If you attended but were marked absent, request a correction in My attendance instead.", ".cadet-compose h3"],
      ["Choose the event", "Select an event type, then reopen the same field to choose the event. Check the training week. If the event is missing, contact your Flight leadership.", '[data-guide-target="excusal-event"]'],
      ["Missing several events?", "Use + to add events that share the same reason and code. Use × to remove an extra event. Submit separate requests for different reasons or codes.", '.excusal-event-input button[aria-label="Add event"] || .excusal-event-input'],
      ["Choose the requested code", "E means excused, ES means excused for sport and MED means medical. P means present and T means tardy. Ask your Flight leadership if you’re unsure.", 'select[name="outcome"]'],
      ["Explain the conflict", "Briefly explain why you’ll miss the event. Past the deadline or already absent? Ask your Flight leadership whether you need a memorandum for record (MFR).", '.cadet-compose textarea[name="reason"]'],
      ["Check that it went through", "When ready, select Submit. Look above the form for each event. Submitted means your Squadron Commander still needs to decide. Check back here for the decision.", ".cadet-compose button.primary"],
    ],
  },
  {
    id:"report-attendance", title:"Submit attendance", page:"Submit attendance",
    steps:[
      ["Choose the right event", "Select Event type, then choose the Attendance event. Verify the training week before checking names. If the event is missing, confirm the week and event type with your Flight leadership.", reportEvent],
      ["Check the roster", "LLAB and Other start with your Flight. Secondary PT includes all Flights. For Mando PT, Trine and Valparaiso each use their own school roster. Other schools, including local crosstowns, use Flight rosters.", ".cadet-form h2 || " + reportEvent],
      ["Mark who was present", "Search by first or last name and check each cadet you saw. Searching keeps earlier selections. Unchecked cadets keep their existing marks.", '.cadet-form input[type="search"] || .cadet-form .empty || ' + reportEvent],
      ["Missing someone?", "Choose Show all cadets (All cadets on a phone). Check the Flight under each name. If you still can’t select someone, tell your Flight leadership.", '.attendance-report-actions button[aria-label^="Show"] || ' + reportEvent],
      ["Need to pause?", "Save for later (Save on a phone) keeps one draft without sending it. Return here in the same browser on this device. Save again after edits.", '.attendance-report-actions button:is([aria-label^="Save"],[aria-label="Replace saved draft"]) || ' + reportEvent],
      ["Send the report", "Clear the search and review your selections. With at least one cadet checked, choose Submit attendance (Submit on a phone). The event picker resets and “Saved.” appears.", '.attendance-report-actions button.primary || ' + reportEvent],
    ],
  },
  {
    id:"track-excusal", title:"Check an excusal request", page:"My excusals",
    steps:[
      ["Find your event", "Look above the form for the event and training week. Each event has its own decision. If a request is missing, check with your Flight leadership before submitting it again.", ".personal-excusals tbody td:first-child || .queue-empty"],
      ["Read the status", "Submitted means a decision is pending. Approved means the requested code was granted. If denied, you’re expected to attend. Read the decision reason for any instructions.", requestStatus],
      ["Follow up on a change", "Withdrawn or Superseded means that request no longer applies. Check for another entry for the same event. If the result is unclear or the event is near, contact your Flight leadership.", ".personal-excusals .personal-decision || " + requestStatus],
    ],
  },
  {
    id:"check-attendance", title:"Check my attendance", page:"My attendance",
    steps:[
      ["Read your percentages", "Overall covers all event types. LLAB covers Leadership Laboratory only. A dash means no marks count yet. Check back if no events are listed.", '[data-guide-target="attendance-credit"] || .empty'],
      ["Check the event and week", "Find the training week and event, including Secondary PT if you attended. P (present), T (tardy), E (excused), ES (excused for sport) and MED (medical) count toward your percentage.", ".personal-events tbody th || .empty"],
      ["Understand missing credit", "A (unresolved absence) and U (unexcused absence) lower your percentage. Unmarked, N/A, R (request pending) and D (request denied) are left out of the calculation.", attendanceMark],
      ["Resolve a discrepancy", "If you attended and the mark is wrong, select it to request a correction. For an excusal decision, check My excusals. If the event itself is missing, contact your Flight leadership.", attendanceMark],
    ],
  },
  {
    id:"request-correction", title:"Request an attendance correction", page:"My attendance",
    steps:[
      ["Find the incorrect entry", "Check the training week and event. You can request a correction even for Unmarked. If the event is missing, ask your Flight leadership to check the roster.", ".personal-events tbody th || .empty"],
      ["Explain what happened", "Select the mark and choose the correct code. For example, choose P if you attended and explain where you checked in. Select Send for Flight review when ready.", attendanceMark],
      ["Check for a response", "After sending, check My correction requests below the event list. Awaiting review means your request is still open. Once reviewed, check the response and event mark.", ".personal-events + section h2 || " + attendanceMark],
    ],
  },
  {
    id:"account", title:"Set up or access my account", page:"My profile",
    steps:[
      ["Find your sign-in email", "Use the school email under your name next time you sign in. Contact email is the address other cadets see in the Directory.", ".profile-identity p:last-of-type || .profile-identity h2"],
      ["Add a school email", "In Account settings, choose Add another school email and verify that inbox. Confirm your current address first if asked. Check Other sign-in emails for the new address.", accountSettings],
      ["Set or reset a password", "Open Account settings to set or change your password. If you’re signed out, choose Sign in with Email, then Forgot password? or Send email code.", accountSettings],
    ],
  },
  {
    id:"profile", title:"Update my information", page:"My profile",
    steps:[
      ["Update your contact details", "Check your phone and Contact email. Other cadets see these in the Directory. Leave Contact email blank to display your school address.", '[data-guide-target="contact-email"] input'],
      ["Check your school and major", "University affects your Mando PT roster. Select a matching school. To update your major, follow Find your major’s CIP code and enter the six digits with a period after the first two.", '[data-guide-target="university"] input'],
      ["Check your cadet information", "Update your AS year, rank or Flight position. If your Flight or command assignment is wrong, ask the Directory manager to correct it.", '[data-field="role"] select'],
      ["Verify the update", "Select Save changes after editing and look for “Saved.” Reopen My profile to check the result. If a field is flagged, correct it and save again.", ".profile-actions button.primary"],
    ],
  },
  {
    id:"find-people", title:"Find someone in the Wing", page:"Cadets",
    steps:[
      ["Search the Cadet directory", "Enter part of a name in Find a cadet. Narrow the list by Squadron, Flight or AS year. On smaller screens, open Filters for those choices.", '[data-guide-target="cadet-search"]'],
      ["Find contact details", "Scroll across the row for Email and Phone. Use Columns to show any hidden fields. If you see no matches, clear the search and filters.", 'button[aria-label="Columns"]'],
      ["Find an office or commander", "In Leadership, search by name or office. Select a name for contact details. To see who reports to a position, select its title in the chart.", '.org-search input', "Leadership"],
    ],
  },
  {
    id:"feedback-received", title:"View my feedback", page:"My feedback",
    steps:[
      ["Find your LLAB", "Choose Received if you see several views. Your newest LLAB feedback appears first. An empty list means no evaluator comments are available for you yet this semester.", received],
      ["Read the observation", "Check the evaluator’s name below the comment. Each Training Objective (TO) lists the skill the evaluator observed. Ask the evaluator about anything you’d like to clarify.", ".fb-week article small || " + received],
      ["Plan your next practice", "Choose one skill to practice at the next LLAB. If a comment belongs to someone else, contact Operations Group Evaluations (OGV) privately.", ".fb-topics p || " + received],
    ],
  },
  {
    id:"signature", title:"Create my signature block", page:"Signature Block",
    steps:[
      ["Check your details", "Verify your name, rank, phone and email. SHAMROCK saves your middle name or initial automatically. Other edits are temporary.", '.signature-details input[autocomplete="given-name"]'],
      ["Check your duty title", "Leave Duty title blank if you have no assigned position. Use your Flight’s office symbol if your position has none. You can look up office symbols in Leadership.", ".signature-details input[list]:not([name])"],
      ["Choose the right format", "Find the preview for your document, such as Email or Memorandum for record. If Copy is unavailable, fill in the details listed under that heading.", ".signature-output h2"],
      ["Copy and paste", "Select Copy beside the format you need, then paste into your message or document. If the text is highlighted instead, use your device’s Copy command first.", ".signature-output button"],
    ],
  },
  {
    id:"overview", title:"Explore the Wing overview", page:"Overview",
    steps:[
      ["Check the active roster", "See the current Wing size and the GMC and POC counts. The Crosstowns total includes Far crosstowns (Trine and Valparaiso).", '[data-guide-target="wing-roster"]'],
      ["Read Wing attendance", "Compare the Wing’s Overall and LLAB averages. Any change shown is in percentage points (pp) since last semester. For your own marks, open My attendance.", "#wing-attendance"],
      ["Look up birthdays", "Choose a Flight to narrow the list. Select a numbered calendar row to see birthdays that week. Reset returns to the current list.", '[aria-label="Birthday flight"]'],
      ["Compare semesters", "In Wing attendance by semester, switch between Overall and LLAB. Use the other charts to compare Flights and AS years.", 'select[aria-label="Attendance measure"] || #wing-attendance'],
    ],
  },
];
