const viewAs = '[data-guide-target="view-as"] || [data-guide-target="menu"] || .wing-overview h1';
// Use the same control on wide and narrow layouts, including collapsed filters.
const filters = label => `select[aria-label="${label}"] || button[aria-label="Filters"]`;
const findRecord = '.attendance-toolbar input[aria-label="Find a cadet"]';
const semester = '.semester-picker select';
const key = 'button[aria-label="Attendance code key"]';
const excusalSearch = '[data-guide-target="excusal-search"]';
const request = '.excusal-cadet button || .queue-empty';
const addEvent = 'button[aria-label="Add event"]';
const schedule = '[data-guide-target="change-schedule"]';
const cadetSearch = '[data-guide-target="cadet-search"]';
const cadetEdit = '.editable-cadet .text-button || .editable-cadet .edit-cadet || .empty';
const officeSearch = 'input[aria-label="Find a person or office"]';
const organization = 'button[aria-label="Edit organization"] || ' + officeSearch;
const nextSemester = '.semester-switch button:last-child || .semester-setup-title || .current-semester .term-line strong';
const prepared = '.current-semester .term-line button.primary || ' + nextSemester;
const health = '[data-guide-target="system-health"]';
const question = 'textarea[aria-label="Ask SHAMROCK"]';
const send = 'button[aria-label="Send question"]';

export const wingGuides = [
  {
    id:"review-records", title:"Find a cadet’s attendance", page:"Attendance", gate:"review",
    steps:[
      ["Find the cadet", "Enter a first or last name. If nobody matches, clear the Flight and AS year filters and check the semester if shown.", findRecord],
      ["Find the event", "For this semester, narrow the columns by Event type or Training week. On smaller screens, open Filters first.", filters("Training week")],
      ["Read the mark", "Follow the cadet’s row across to the event. Open the key beside Cadet to check a code. A dot means the event is still unmarked.", key],
      ["See more of the roster", "Use Table zoom to fit more weeks on screen or enlarge the marks. You can also scroll sideways through events.", filters("Table zoom")],
    ],
  },
  {
    id:"past-records", title:"Check a previous semester", page:"Attendance", gate:"history",
    steps:[
      ["Choose the semester", "Open Semester and choose an archived term. If the list fails to load, select Retry.", semester],
      ["Find the original record", "Search by the name used that semester. A Historical record label means SHAMROCK could not link the row to a current profile.", findRecord],
      ["Return to current attendance", "Archived marks are read-only. Check the event and percentage in that term, then choose the current semester to see today’s roster.", semester],
    ],
  },
  {
    id:"correct-records", title:"Correct attendance records", page:"Attendance", gate:"correct",
    steps:[
      ["Verify the event", "Find the cadet in the current semester and check the training week. Verify the correct mark with the person who took attendance.", findRecord],
      ["Choose the exact cells", "Select a mark. For several identical corrections, tap additional cells or hold Ctrl or Command while selecting. Every cell must be eligible and within your access.", '.mark-cell:not([data-mark="excluded"]) button || .empty || ' + key],
      ["Explain the correction", "Choose Attendance code and enter a reason. Clear to blank removes the mark. Review change lists the affected cadets and events.", '.mark-cell:not([data-mark="excluded"]) button || .empty || ' + key],
      ["Check the result", "Check each name and event before Apply change or Apply corrections. After saving, look up the cadet again to verify the mark.", findRecord],
    ],
  },
  {
    id:"review-queue", title:"Look up an excusal decision", page:"Excusals", gate:"queue",
    steps:[
      ["Find the request", "Search by cadet or event. The queue opens to Needs a decision, with the oldest submissions first.", excusalSearch],
      ["Include earlier decisions", "Choose All decisions under Decision status. On a phone, open Filters first. Clear any Flight or Squadron filters if the request is missing.", filters("Decision status")],
      ["Check each event", "Select a request to read its code, reason and decision. Check each event separately when a cadet requested several excusals.", request],
    ],
  },
  {
    id:"decide-excusal", title:"Decide an excusal in the Wing queue", page:"Excusals", gate:"decide",
    steps:[
      ["Check the pending queue", "Use Needs a decision and search for the cadet or event. Only requests you can decide show decision controls.", excusalSearch],
      ["Read the request", "Select the cadet’s name. Verify the event, requested code and reason. Include any next steps for the cadet in Decision reason.", request],
      ["Choose the outcome", "Approve grants the requested code. Deny means attendance is required. Use Withdraw for a withdrawn request or Supersede if a newer request replaces it. On wide screens, check More.", '.excusal-actions button[data-decision="Approved"] || ' + request],
      ["Verify the decision", "Confirm decision saves the result. Find it in All decisions. If the request changed while open, reopen it and check the latest decision first.", filters("Decision status")],
    ],
  },
  {
    id:"flight-assignments", title:"Assign cadets to Flights", page:"Flight assignments", gate:"assign",
    steps:[
      ["Check the active semester", "Verify the semester above the rosters. Choose Unassigned to see who still needs a Flight, or search for a cadet by name.", 'button[aria-label="Unassigned cadets"] || .flight-page h1'],
      ["Move or swap a cadet", "Select a cadet and choose a destination or Swap. You can also drag a name onto a Flight. On a phone, hold the name until it lifts.", '.planner-tools input || .flight-page h1'],
      ["Keep a shared draft", "Check Flight sizes and AS years. Undo reverses the last move. Save shared draft lets others continue without changing the published rosters.", '.flight-page > footer button:not(.primary) || .flight-page h1'],
      ["Review before publishing", "Review changes lists every move. Publish Flight assignments updates upcoming rosters. Check the new placements after processing finishes.", '.flight-page > footer button.primary || .flight-page h1'],
    ],
  },
  {
    id:"add-event", title:"Add a one-time event", page:"Events", gate:"admin",
    steps:[
      ["Check for an existing event", "Search for the event and check Semester. If it already exists, open its name to edit it instead of adding a duplicate.", 'input[aria-label="Find an event"]'],
      ["Name the event", "Choose Add event. Enter a recognizable Event name and short Attendance header. Use Other for a special event outside LLAB or PT.", addEvent],
      ["Set the time and roster", "Check the start and end times. Expand Attendance roster & schedule details to verify the semester, training week, Flights and Expected cadets.", addEvent],
      ["Verify the roster", "Check individual names after using group shortcuts. Review change and Apply change save the event. Reopen it to verify the schedule and roster.", addEvent],
    ],
  },
  {
    id:"change-schedule", title:"Reschedule training events", page:"Events", gate:"admin",
    steps:[
      ["Choose one event or a series", "For one event, search for it and select its name to edit the date and time. For a recurring change, first choose a single semester.", filters("Semester")],
      ["Set the new schedule", "Open Change schedule. Choose Event type, the first date affected, the new weekday, start time and duration. This affects all active events of that type from that date onward in the semester.", schedule],
      ["Check all affected dates", "Review schedule compares the old and new dates. Check the first and last events before using Save schedule.", schedule],
      ["Recover an interrupted save", "Events marked Saved keep their new dates. Choose Retry remaining changes for pending events, then check the updated schedule in Events.", 'input[aria-label="Find an event"]'],
    ],
  },
  {
    id:"edit-cadet", title:"Update a cadet’s Directory record", page:"Cadets", gate:"admin",
    steps:[
      ["Find the existing profile", "Search by name. If someone is missing, open Filters if needed and change Roster to All cadets before creating a new profile.", cadetSearch],
      ["Check the right person", "Verify the cadet’s AS year and Flight. Select their name to open their profile or select the field you need to change.", cadetEdit],
      ["Update the record", "Check Flight and Flight Path separately. For academic details or a photo, expand Academic, personal & photo details. Use Leadership for command appointments.", cadetEdit],
      ["Verify the change", "Choose Review change. Check the person and changed fields before Apply change. Search All cadets again if their new status hides them from the current roster.", filters("Roster")],
    ],
  },
  {
    id:"help-account", title:"Help a cadet who can’t sign in", page:"Cadets", gate:"admin",
    steps:[
      ["Find the original profile", "Search All cadets before adding a profile. Confirm the cadet’s identity and school address. A change to Contact email alone won’t change sign-in.", cadetSearch],
      ["Check SHAMROCK sign-in", "Select the cadet’s name or the pencil. Check the linked addresses. If the cadet can still access the original inbox, they can choose Use my existing profile during setup.", cadetEdit],
      ["Replace an address carefully", "If a replacement is needed, change only Email. Check Review change carefully. Applying it removes access through the previous verified account.", cadetEdit],
      ["Confirm access", "Have the cadet verify the new school inbox and check that their original records appear. If another account is linked or access is restricted, contact a permission manager.", cadetSearch],
    ],
  },
  {
    id:"leadership-roles", title:"Assign or replace a Wing position", page:"Leadership", gate:"admin",
    steps:[
      ["Check the current appointment", "Search by name or office. Job roster shows the duty title, office symbol and current occupant. Check whether the position is vacant.", officeSearch],
      ["Select the position", "Open Edit organization and choose Positions or Vacant. Select the office and check who it reports to. If editing is unavailable, ask the Wing administrator.", organization],
      ["Preview the new assignment", "Choose Assign cadet or Replace. Check the cadet’s name, AS year and Flight. Apply changes updates the preview.", organization],
      ["Check both duty titles", "Review assignments shows outgoing and incoming duties. Check both before Save assignments. If access changes need verification, involve a permission manager and recheck the roster.", 'button[aria-label="Job roster"] || button[aria-label="Organization chart"]'],
    ],
  },
  {
    id:"plan-semester", title:"Prepare the next semester", page:"Semester planning", gate:"admin",
    steps:[
      ["Start with the shared draft", "Select Next semester. Use Resume draft if another administrator has started work. The Active tab shows the current semester.", nextSemester],
      ["Check appointments and Flights", "Import OPLAN and assignments accepts a Word document or roster spreadsheet. Preview assignments, resolve missing matches and add the reviewed assignments to the plan.", '.semester-wing .section-actions button.primary || ' + nextSemester],
      ["Check training weeks", "Check New semester name, First training-week Sunday, the TW number and the number of weeks. Compare event days and times with the OPLAN.", '.semester-schedule h2 || ' + nextSemester],
      ["Save work for others", "Check AS year changes, commissioning cadets and individual exceptions. Save draft shares this plan without changing the active semester.", '.draft-actions button:last-child || ' + nextSemester],
      ["Review the proposed roster", "Open Review semester plan. Check Changes, Unassigned and All. Prepare semester freezes the plan for a separate activation decision.", '.semester-switch button:last-child || .semester-setup-title'],
    ],
  },
  {
    id:"start-semester", title:"Activate a prepared semester", page:"Semester planning", gate:"admin",
    steps:[
      ["Verify the approved plan", "Open Next semester and look for Prepared. Confirm authorization, dates and roster before switching the Wing. Unassigned cadets stay off attendance rosters.", nextSemester],
      ["Correct a plan before starting", "If details changed, use Review cancellation and Cancel preparation. This keeps the draft and current semester. Update the draft and prepare it again.", '.current-semester .term-line button:not(.primary) || ' + nextSemester],
      ["Know when the switch happens", "Start opens a final review. Back up and activate starts the switch for the entire Wing. Choose Back to leave the prepared plan in place.", prepared],
      ["Check progress", "Refresh and verify the new semester is Active. Let ongoing updates finish. If stopped at Backup verified with the old semester still active, reopen Start and review Activate semester.", '.current-semester .term-line[role] button || .semester-switch button:first-child'],
    ],
  },
  {
    id:"check-system", title:"Investigate a delayed update", page:"System", gate:"admin",
    steps:[
      ["Check the latest status", "Choose Refresh status. Check the time and read any alerts before trying the same action again.", '.system-heading button'],
      ["Locate the delay", "For a missing spreadsheet or Form update, check Google sync for waiting items and the latest confirmation time. For a roster change, check Semester and Flights.", '#system-sync-title || ' + health],
      ["Follow up on an alert", "Check Your change history to see whether your edit saved. If a delay continues, give the maintainer the affected page, time and alert text without sharing cadet details.", '#change-history'],
    ],
  },
  {
    id:"check-changes", title:"Check whether my change saved", page:"System", gate:"changes",
    steps:[
      ["Locate your change", "Your change history lists changes you prepared for review. Check the action, person or event and time. Preview only means nothing changed. Saved confirms the edit.", '#change-history'],
      ["Find interrupted changes", "Use Needs follow-up only to narrow the list. Retry save continues the original change. For an interrupted semester plan, use Continue preparation if offered.", '.system-follow-up || #change-history'],
      ["Resolve a conflict", "For Needs review, reopen the affected record and check the latest values before preparing a fresh change. Verify the result in the record itself.", '.system-entry-outcome || #change-history'],
    ],
  },
  {
    id:"find-mail", title:"Check whether a notice went out", page:"Mail", gate:"mail",
    steps:[
      ["Find the message", "In Find mail, enter a subject or a To or CC address. For an excusal, check the cadet, event and whether you need the request or the decision.", 'input[aria-label="Find mail"]'],
      ["Narrow the results", "Use Dates or Filters to set the range when the status changed. Filter by notice Type and choose Needs attention for delivery issues.", filters("Status")],
      ["Read the delivery status", "Accepted by mail service confirms handoff. Check receipt with the recipient. For Blocked or Delivery uncertain, review the listed reason and refresh before following up.", '.mail-table .status || button[aria-label="Refresh"]'],
    ],
  },
  {
    id:"ask-assistant", title:"Ask Assistant about records", page:"Assistant", gate:"assistant",
    steps:[
      ["Ask a focused question", "Specify the semester, event and information needed. For example, ask for attendance by Flight for one LLAB. Messages may go to OpenAI, so leave out unnecessary personal details.", question],
      ["Review access first", "For a record lookup, check the listed records and fields. Allow once permits that lookup. Choose Deny if the scope is wrong.", '.tool-request strong || ' + send],
      ["Protect the results", "If offered, Ask about these results lets you review what you’ll send. Send to OpenAI once shares every displayed row. Cancel if you only needed the lookup.", '.tool-analysis button || ' + question],
      ["Return to a question", "Use Recent chats to reopen a conversation. Ask again to request fresh results. Earlier approval does not carry over.", 'button[aria-label="Recent chats"]'],
    ],
  },
  {
    id:"check-access", title:"Find who can manage Wing access", page:"Assistant", gate:"assistant",
    steps:[
      ["Check administrator access", "Ask “Who has admin access right now?” Review the names and access roles requested before choosing Allow once.", question],
      ["Identify a permission manager", "Look for Manages permissions under Wing administrator accounts. Workbook editors may be listed separately. Use the Directory to contact a permission manager about restricted changes.", '.tool-table strong || ' + send],
      ["Verify any new access", "Only an authorized permission manager should approve a Wing access grant. Check the exact cadet and school email first, then request a fresh administrator list to confirm.", question],
    ],
  },
  {
    id:"view-cadet", title:"Check what a cadet can see", page:"Overview", gate:"viewAs",
    steps:[
      ["Know what View as does", "View as opens the cadet’s workspace with their permissions. This guide closes when you switch. Actions can change the cadet’s actual records.", viewAs],
      ["Choose the right cadet", "Find View as near the bottom of the sidebar or phone Menu. Search by name and verify the role or AS year before selecting anyone.", viewAs],
      ["Return to your account", "Check the page the cadet asked about. Avoid test submissions. Choose Exit view when finished and verify you’re back in your own workspace.", viewAs],
    ],
  },
];
