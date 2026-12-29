// Keep the way into a task highlighted until the user opens its tab or picks an LLAB.
// Empty queues and read-only views are valid places to finish a guide.
const flightEvent = '[data-guide-target="flight-event"] || .flight-roll .empty || .flight-roll h2';
const flightMark = '.flight-roll button.flight-mark || ' + flightEvent;
const flag = '.flight-flags form strong || .flight-flags .empty || [data-guide-target="flight-flags"]';
const search = '[data-guide-target="excusal-search"]';
const decisionFilter = 'select[aria-label="Decision status"] || button[aria-label="Filters"]';
const excusal = '.excusal-cadet button || .queue-empty';
const correction = '[data-guide-target="correction-detail"] || .queue-empty';

const flightFeedback = '.fb-title button[aria-label="My Flight"]';
const submit = '.fb-title button[aria-label="Submit feedback"]';
const plans = '.fb-title button[aria-label="LLAB plans"]';
const staff = '.fb-title button[aria-label="Staffing"]';
const records = '.fb-title button[aria-label="OGV records"]';
const demo = '.fb-demo-start || .fb-demo-bar strong';
const demoRole = '.fb-demo-bar select[aria-label="Demo role"] || ' + demo;
const demoEditor = '.fb-demo-bar ~ .fb-submit';
const assignedLab = '.fb-submit .fb-toolbar select || .fb-submit .fb-toolbar h3 || ' + submit;
const review = '.fb-progress button.primary || .fb-progress strong || .fb-draft-state || ' + assignedLab;
const roster = '.fb-assignment textarea || .fb-row textarea || .fb-tools button[aria-label="Type feedback"] || ' + assignedLab;
const matrix = '.to-matrix th[data-selected="true"] button || button[aria-label="LLAB matrix"] || ' + plans;
const staffingFilter = '.staff-tools select || ' + staff;
const staffingWeek = '.staff-table th[data-gap="true"] button || .staff-table th button || ' + staffingFilter;
const groups = 'button[aria-label="Evaluation groups"] || ' + plans;
const groupWeek = '.eval-groups .to-lab select || .eval-groups .to-lab strong || ' + groups;

export const dutyGuides = [
  {
    id:"flight-roll", title:"Check Flight attendance", page:"My Flight", gate:"flight",
    steps:[
      ["Check the event", "My Flight follows the current or next event. Check the date and time. To review an earlier event, select it by name.", flightEvent],
      ["Read the roster", "Check each mark beside the cadet’s name. Unmarked means there’s no recorded mark yet. Only cadets eligible for this event appear.", flightMark],
      ["Follow up on gaps", "Select a name for contact details. Check with whoever took attendance before changing a mark. Reload to see recent submissions.", ".flight-roll .flight-contact-name || " + flightEvent],
      ["Return to the live roster", "If you chose a specific event, select Follow current event to switch back to the automatic view.", flightEvent],
    ],
  },
  {
    id:"flight-correct", title:"Correct a Flight attendance mark", page:"My Flight", gate:"flight",
    steps:[
      ["Verify the event", "Choose the event and confirm what happened with the cadet or attendance taker. For a submitted correction request, use Flagged attendance instead.", flightEvent],
      ["Find the incorrect mark", "Check the cadet’s name. Select their mark to open Correct attendance. If the cadet is missing, check the event before asking Squadron leadership for help.", flightMark],
      ["Save a verified correction", "Choose the accurate code and give a reason. Clear attendance removes the mark. Save correction applies your change immediately. Close the editor to leave it unchanged.", flightMark],
      ["Verify the new mark", "Check the same cadet and event again. If the record changed while you were editing, reload and review the latest mark first.", flightMark],
    ],
  },
  {
    id:"flight-flags", title:"Review Flight correction requests", page:"My Flight", gate:"flight",
    steps:[
      ["Find open requests", "Flagged attendance lists unresolved requests for your Flight. If none appear, you’re caught up. Leave requests marked Awaiting Squadron review to the Squadron Commander.", '[data-guide-target="flight-flags"]'],
      ["Check the requested change", "Select the same event in the roster above. Compare the requested code and reason with the recorded mark. Select the cadet’s name for contact details if you need clarification.", flag],
      ["Decide the request", "Approve correction applies the requested mark immediately. Deny request leaves the mark unchanged. For a text-only flag, enter a resolution and select Mark reviewed.", '.flight-flags form .section-actions || .flight-flags form input || ' + flag],
      ["Check the result", "The resolved request leaves this list. Reload the event roster to verify an approved change. The cadet can check My correction requests.", flag],
    ],
  },
  {
    id:"flight-excusals", title:"Check Flight excusal decisions", page:"Excusals", gate:"flight",
    steps:[
      ["Find a cadet or event", "Search the Excusal queue by name or event. It opens to Needs a decision, so a blank list can mean requests have already been decided.", search],
      ["Include past decisions", "Set Decision status to All decisions. On smaller screens, open Filters first. Clear the search to see all matching requests.", decisionFilter],
      ["Read the decision", "Select the cadet’s name to check the event, status and decision reason. Submitted means the request is pending. The Squadron Commander decides excusals.", excusal],
    ],
  },
  {
    id:"squadron-excusals", title:"Decide Squadron excusal requests", page:"Excusals", gate:"squadron",
    steps:[
      ["Find pending requests", "Needs a decision shows the oldest requests first. Search by cadet or event. Use Filters on smaller screens to narrow the list by Flight.", search],
      ["Review each event", "Select the cadet’s name to check the event, submission time, requested code and reason. A cadet may have separate requests for several events.", excusal],
      ["Choose a decision", "Approve grants the requested code. Deny means attendance is required. Use Withdraw for a retracted request or Supersede for a replaced one. On wider screens, look under More.", '.excusal-controls .excusal-actions || ' + excusal],
      ["Confirm only when ready", "You can add a reason the cadet will see. Verify the cadet, event and decision before selecting Confirm decision. Cancel leaves the request unchanged.", '.excusal-controls .excusal-actions || ' + excusal],
      ["Verify the outcome", "Set Decision status to All decisions to check the result. If the request changed while you reviewed it, reopen it and read the latest details.", decisionFilter],
    ],
  },
  {
    id:"squadron-corrections", title:"Review Squadron attendance corrections", page:"Attendance reviews", gate:"squadron",
    steps:[
      ["Check the open requests", "Attendance corrections lists pending changes across your Squadron. If the list is empty, there’s nothing to review.", correction],
      ["Verify what happened", "Check the cadet, event, requested code and reason. Ask the Flight to confirm attendance if needed. Decide absence requests separately in Excusal queue.", '.form-section .code-label || ' + correction],
      ["Decide once", "Approve correction changes the mark immediately. Deny request leaves it unchanged. The request drops off the list and the cadet can see the result.", '.form-section .section-actions || ' + correction],
    ],
  },
  {
    id:"flight-feedback", title:"Review feedback for my Flight", page:"My feedback", gate:"flightFeedback",
    steps:[
      ["Open My Flight", "Select My Flight here to read your cadets’ LLAB feedback. Received shows only comments addressed to you.", flightFeedback],
      ["Find a cadet", "Open the Cadet field and search by name or AS year. The count beside each name covers the semester. When available, use LLAB to narrow the results.", '.fb-filters .fb-cadet button || ' + flightFeedback],
      ["Prepare for a conversation", "Read the evaluator’s observations and Training Objectives with the cadet. If no comments appear, clear filters. A blank record says nothing about performance.", '.fb-week h3 || .feedback .empty || ' + flightFeedback],
    ],
  },
  {
    id:"evaluator-print", title:"Print an LLAB evaluation sheet", page:"My feedback", gate:"evaluator",
    steps:[
      ["Find your assignment", "Open Submit feedback (sometimes shortened to Submit). Choose the LLAB if you have several. If training objectives are missing, check with OGV before printing.", submit],
      ["Choose who to print", "Open Print sheets (Print on small screens). Search or filter by Flight or AS year and check names. Select matches adds only the filtered names. These choices apply only to this printout.", 'button[aria-label="Print sheets"] || ' + assignedLab],
      ["Check the roster", "Use Review selected to check everyone across filters, then Print selected. With no names checked, Print blank sheet gives you space to write them in.", 'button[aria-label="Print sheets"] || ' + assignedLab],
      ["Protect the sheets", "Confirm the LLAB and page count in print preview. Keep sheets and saved PDFs with authorized evaluators and OGV.", assignedLab],
    ],
  },
  {
    id:"evaluator-submit", title:"Write and publish LLAB feedback", page:"My feedback", gate:"evaluator",
    steps:[
      ["Check your LLAB", "Open Submit feedback (sometimes shortened to Submit) and verify the LLAB. A saved draft may open automatically. Ask OGV if the LLAB or Training Objectives (TOs) are missing.", submit],
      ["Choose the cadet", "Find the cadet in your assigned group. Use Add cadet or Type feedback to search for someone else. Confirm the name and Flight.", '.fb-assignment label || .fb-tools button[aria-label="Type feedback"] || ' + assignedLab],
      ["Describe what you observed", "Write a specific observation and select at least one matching TO. For example, “You repeated the instructions back and caught a missing task.” Leave unobserved cadets blank.", roster],
      ["Pause or resume safely", "Wait for Saved on this device before leaving. Reopen the same site in the same browser and account to resume. If Autosave unavailable appears, keep the page open.", '.fb-draft-state || ' + roster],
      ["Review the recipients", "Use Next incomplete comment to fix gaps. Select Review and check every name, Flight, TO and comment. Back to edit lets you make changes.", review],
      ["Publish only when ready", "Publish shares each comment immediately with the cadet and their Flight Commander. Check the published count. Contact OGV promptly if you spot an error.", '.fb-success || ' + review],
    ],
  },
  {
    id:"evaluator-photo", title:"Submit feedback from paper sheets", page:"My feedback", gate:"evaluator",
    steps:[
      ["Choose the LLAB", "Open Submit feedback (Submit on phones) and verify the LLAB. Choose Take photo or Upload photos. If neither appears, type your comments.", submit],
      ["Capture the whole page", "Include every name, Flight, Training Objective (TO) and comment. Choose up to ten photos, each 12 MB or smaller. Select a sheet only once.", 'button[aria-label="Upload photos"] || ' + assignedLab],
      ["Check each recipient", "Enlarge the sheet to compare every name with the original. For unclear names, open Cadet and check the full name, Flight and AS year before selecting.", '.fb-preview || ' + assignedLab],
      ["Check every comment", "If a scan stops, choose Retry scan or type the comments. Check wording and TOs against the sheet. Use Add comment for gaps and remove duplicates.", '.fb-row textarea || .fb-add-comment || ' + assignedLab],
      ["Review before sharing", "Fix incomplete entries and select Review. Publish sends comments to each cadet and their Flight Commander immediately. Check the published count.", '.fb-success || ' + review],
    ],
  },
  {
    id:"llab-staffing", title:"Assign the POCIC and LLAB staff", page:"My feedback", gate:"planner",
    steps:[
      ["Check the training plan", "In LLAB plans (Plans on phones), choose LLAB matrix to review the week’s objectives. Ask OGV about missing objectives.", plans],
      ["Find an open assignment", "Open Staffing. Under All LLABs, choose No POCIC to find weeks missing a lead. Select a week or a POC’s cell to edit one LLAB.", staffingFilter],
      ["Choose each duty", "Search for a POC and choose POCIC, Assistant, Walkthrough or Other. Name any Other duty. Each POC can hold one role per LLAB. Coordinate locked evaluator assignments with OGV.", staffingWeek],
      ["Verify the lead", "Check who will be POCIC before confirming a replacement. Select Save staffing, then check the week under All LLABs. A filled week leaves the No POCIC list.", staffingFilter],
    ],
  },
  {
    id:"ogv-plan", title:"Plan LLAB training objectives", page:"My feedback", gate:"ogv",
    steps:[
      ["Review the objectives", "Open LLAB plans (Plans on phones). Use AFROTCI table to look up a Training Objective (TO) and its target for each classification.", plans],
      ["Choose the training week", "Select LLAB matrix. Swipe across for later weeks. Dashed cells are suggestions awaiting confirmation. Select a week heading or cell to open its plan.", matrix],
      ["Set the opportunities", "Use Add objective to choose a TO. Set each participating classification to Planned. Leave the rest at None. Remove a TO if no classification will practice it.", matrix],
      ["Confirm the plan", "Check the LLAB and each classification before choosing Save LLAB plan. Look for LLAB plan saved and verify the week’s entries in the matrix.", '.fb-success || ' + matrix],
    ],
  },
  {
    id:"ogv-staffing", title:"Assign or replace LLAB evaluators", page:"My feedback", gate:"ogv",
    steps:[
      ["Find a week", "Open Staffing. Under All LLABs, choose No evaluator to find gaps. Select the week or a POC’s cell.", staff],
      ["Choose an evaluator", "Search for an eligible POC and choose Evaluator. A POC listed as a cadet in a group or assigned another duty needs that conflict resolved first.", staffingWeek],
      ["Replace an evaluator", "To end an assignment, choose Unassigned in Staffing. This also removes the evaluator from their group. Choose a replacement and check any affected groups.", staffingWeek],
      ["Verify staffing", "Select Save staffing. Under All LLABs, confirm the week’s evaluators. Check Evaluation groups before printing so each evaluator gets a sheet.", '.fb-success || ' + staffingFilter],
    ],
  },
  {
    id:"ogv-groups", title:"Build LLAB evaluation groups", page:"My feedback", gate:"ogv",
    steps:[
      ["Choose the LLAB", "In LLAB plans, open Evaluation groups (Groups on phones). Check the week before changing assignments.", groups],
      ["Build a group", "Select Add group, enter a unique name and check the cadets. Search by name, Flight or AS year. Open Evaluators to choose eligible POC for this group.", '.eval-groups .to-lab button:not(.primary) || ' + groupWeek],
      ["Save the assignments", "Save group updates the roster and assigns those evaluators in Staffing. Verify both lists. You can save a partial group and finish with the pencil later.", '.group-list button || ' + groupWeek],
      ["Move someone", "Remove them from the original group and save before adding them elsewhere. Removing an evaluator from a group leaves their LLAB assignment active in Staffing.", '.group-list button || ' + groupWeek],
    ],
  },
  {
    id:"ogv-print", title:"Print all evaluation group sheets", page:"My feedback", gate:"ogv",
    steps:[
      ["Check the week", "In LLAB plans, open Evaluation groups and choose the LLAB. Confirm every group has cadets and evaluators and the LLAB has training objectives.", groups],
      ["Check who gets a sheet", "Review Awaiting group assignment. Evaluators without a group get no sheet. If the roster changed, choose Clear unavailable assignments and fill any gaps before printing.", '.group-counts || ' + groupWeek],
      ["Print the packet", "Choose Print all sheets. Compare the total pages with print preview. Each evaluator gets a copy for their group. Keep completed sheets with authorized evaluators and OGV.", '.eval-groups .to-lab button.primary || ' + groupWeek],
    ],
  },
  {
    id:"ogv-debrief", title:"Record LLAB debrief and check coverage", page:"My feedback", gate:"ogv",
    steps:[
      ["Open the completed LLAB", "In LLAB plans, choose LLAB matrix and select the training week. Check which classifications had planned opportunities.", matrix],
      ["Record what happened", "For each planned classification, choose Yes if cadets could practice that objective or No if they couldn’t. This measures the opportunity to practice, regardless of individual performance.", matrix],
      ["Check semester coverage", "Select Save LLAB plan, then open Semester coverage. The fraction shows opportunities provided out of all confirmed plans, including those still awaiting debrief.", 'button[aria-label="Semester coverage"] || ' + plans],
      ["Find gaps", "No plan means that classification has a target but no confirmed opportunity. Return to LLAB matrix to plan another week or confirm a suggestion.", '.to-coverage thead th || button[aria-label="Semester coverage"] || ' + plans],
    ],
  },
  {
    id:"ogv-records", title:"Find and correct published feedback", page:"My feedback", gate:"records",
    steps:[
      ["Find the comment", "Open OGV records (Records on phones). Select Cadet to search by name. Filter by LLAB when available. If no comments match, clear filters.", records],
      ["Verify the source", "Check the evaluator, recipient, week and TOs. If Original sheet is available, compare the comment with the handwriting. Keep other cadets’ feedback private.", '.fb-week article a || .fb-filters .fb-cadet button || ' + records],
      ["Correct an error", "When editing is available, select the pencil. Verify the intended cadet, TOs and wording before choosing Save correction. Check the updated entry.", '.fb-week button[title="Correct feedback"] || ' + records],
      ["Withdraw a comment", "For an entry that should be removed, choose Withdraw and then Confirm withdrawal. A recipient may have already read it. Report misdirected feedback promptly.", '.fb-week button[title="Correct feedback"] || ' + records],
    ],
  },
  {
    id:"ogv-demo", title:"Practice feedback in Demo", page:"My feedback", gate:"demo",
    steps:[
      ["Start a practice session", "Select Demo. Look for the Demo bar, choose Evaluator and check that Practice LLAB is selected. Your practice edits won’t change anyone’s records.", demo],
      ["Try a sample sheet", "Choose Scan sample. Take photo and Upload photos use the same live scanner, so use only approved sheets. If AI unavailable appears, type a comment and select a training objective (TO).", '.fb-demo-actions > div button || ' + demoEditor + ' .fb-assignment textarea || ' + demoRole],
      ["Check the draft", "Compare the names, Flights, TOs and comments with the sheet. If the scan stops, choose Retry scan or fill in the missing details.", demoEditor + ' .fb-preview || ' + demoEditor + ' .fb-assignment textarea || ' + demoRole],
      ["Preview a cadet’s view", "Select Review, then Publish in demo. The Cadet view opens with the first recipient’s comments. No one receives the practice feedback.", demoEditor + ' .fb-progress button.primary || ' + demoRole],
      ["Switch roles", "Choose Flight Commander in the Demo bar and select a Flight. To practice a correction, choose OGV, then select the pencil beside a comment in OGV records.", demoRole],
      ["Finish practicing", "Choose Reset to start over or Exit demo to return to live feedback. Resetting, exiting or reloading clears all practice drafts and edits.", '.fb-demo-actions button[aria-label="Reset demo"] || ' + demo],
    ],
  },
];
