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
    id:"flight-roll", title:"Check attendance for my Flight", page:"My Flight", gate:"flight",
    steps:[
      ["Choose an event", "My Flight opens to the current or next event. Check the date and time before you read the roster. You can also choose a past event from the list.", flightEvent],
      ["Read the roster", "Check the mark beside each name. If a cadet is unmarked, no one has recorded their attendance yet. Check with the person who took attendance before treating them as absent.", flightMark],
      ["Need to reach someone?", "Tap a cadet’s name for their contact details. Check with the person who took attendance before changing a mark. Refresh the page to see new reports.", ".flight-roll .flight-contact-name || " + flightEvent],
      ["Follow the current event", "After looking up another event, choose Follow current event. The roster will switch to the next event automatically.", flightEvent],
    ],
  },
  {
    id:"flight-correct", title:"Fix an attendance mark for my Flight", page:"My Flight", gate:"flight",
    steps:[
      ["Choose an event", "Choose the event and check with the cadet or the person who took attendance. If the cadet already asked for a correction, review it under Flagged attendance.", flightEvent],
      ["Find the cadet", "Tap the mark beside the cadet’s name. If they’re missing, check the event and training week before asking your Squadron Commander for help.", flightMark],
      ["Make the correction", "Choose a code and give a reason. Only use Clear attendance to remove a mark. Choose Save correction to apply the change immediately, or close the form to cancel.", flightMark],
      ["Check the new mark", "Look beside the cadet’s name for the new code. If someone else changed the mark while you were working, refresh the page and read their change first.", flightMark],
    ],
  },
  {
    id:"flight-flags", title:"Review correction requests from my Flight", page:"My Flight", gate:"flight",
    steps:[
      ["Who needs a correction?", "Look under Flagged attendance for open requests. Leave requests marked Awaiting Squadron review for your Squadron Commander.", '[data-guide-target="flight-flags"]'],
      ["Compare the two marks", "Read the cadet’s reason and compare the current mark with the one they requested. If you have questions, tap their name for contact information.", flag],
      ["Approve or deny the change", "Choose Approve correction or Deny request. Check the name, event and marks before you confirm. If there’s no requested code, explain what you did under Resolution and choose Mark reviewed.", '.flight-flags form .section-actions || .flight-flags form input || ' + flag],
      ["Did the change go through?", "Check that the request is off the list. If you approved it, refresh the roster and check the mark. The cadet can read your decision under My correction requests.", flag],
    ],
  },
  {
    id:"flight-excusals", title:"Look up an excusal for my Flight", page:"Excusals", gate:"flight",
    steps:[
      ["Find a request", "Search the Excusal queue by cadet or event. Needs a decision shows open requests. If the list is empty, check past decisions.", search],
      ["Looking for a past decision?", "Choose All decisions under Decision status. Open Filters first if you don’t see that choice. Clear the search to see the whole list.", decisionFilter],
      ["Has the request been approved?", "Tap the cadet’s name to see the event, status and reason for the decision. Submitted means the Squadron Commander still needs to decide.", excusal],
    ],
  },
  {
    id:"squadron-excusals", title:"Decide an excusal for my Squadron", page:"Excusals", gate:"squadron",
    steps:[
      ["Find a request", "Search by cadet or event. The oldest open requests appear first.", search],
      ["Which event will the cadet miss?", "Tap the cadet’s name to see when they asked, which event they’ll miss and why. Check the code they requested. Each event needs its own decision.", excusal],
      ["Decide the request", "Approve gives the cadet the requested code. Deny means they must attend. Use Withdraw if they took back the request or Supersede if a newer one replaced it. If you don’t see those choices, open More.", '.excusal-controls .excusal-actions || ' + excusal],
      ["Explain your decision", "Add a reason if you want the cadet to know why. Check the name and event before you choose Confirm decision. Choose Cancel to leave the request unchanged.", '.excusal-controls .excusal-actions || ' + excusal],
      ["Check the result", "Choose All decisions under Decision status to find the request again. If the request changed while you were reading it, reopen it before you decide.", decisionFilter],
    ],
  },
  {
    id:"squadron-corrections", title:"Review correction requests for my Squadron", page:"Attendance reviews", gate:"squadron",
    steps:[
      ["Who asked for a change?", "Review the open requests from each Flight in your Squadron. If the list is empty, there’s nothing to do.", correction],
      ["Check what happened", "Compare the current mark with the one the cadet requested. Read their reason and check with their Flight Commander if you have questions. Use the Excusal queue for excusals.", '.form-section .code-label || ' + correction],
      ["Approve or deny the change", "Choose Approve correction or Deny request. Check the name, Flight, event and marks before you confirm. If you approve, the mark changes immediately. If you deny, the mark stays the same.", '.form-section .section-actions || ' + correction],
    ],
  },
  {
    id:"flight-feedback", title:"Read LLAB feedback for my Flight", page:"My feedback", gate:"flightFeedback",
    steps:[
      ["Whose feedback am I seeing?", "Open My Flight to read comments about your cadets. Received shows comments about you.", flightFeedback],
      ["Find a cadet", "Under Cadet, search by first or last name or AS year. The number beside each name counts comments this semester. Choose an LLAB to narrow the list.", '.fb-filters .fb-cadet button || ' + flightFeedback],
      ["Talk it over", "Discuss the comments and objectives with the cadet. If no comments appear, try Clear filters. Don’t judge a cadet’s performance by the number of comments.", '.fb-week h3 || .feedback .empty || ' + flightFeedback],
    ],
  },
  {
    id:"evaluator-print", title:"Print a sheet for my LLAB", page:"My feedback", gate:"evaluator",
    steps:[
      ["Choose your LLAB", "Open the Submit tab and pick your LLAB if you have more than one. If training objectives are missing, ask OGV before printing.", submit],
      ["Who goes on the sheet?", "Tap the printer. Search by first or last name, Flight or AS year. Check off the cadets you want to print. The checkbox above the list adds everyone who matches your search.", 'button[aria-label="Print sheets"] || ' + assignedLab],
      ["Check the names", "Use Review selected to check the full list, then Print selected. To write names in by hand, leave everyone unchecked and choose Print blank sheet.", 'button[aria-label="Print sheets"] || ' + assignedLab],
      ["Before you print", "Check the LLAB and page count in the print preview. Share sheets and saved PDFs only with authorized evaluators and OGV.", assignedLab],
    ],
  },
  {
    id:"evaluator-submit", title:"Write and share LLAB feedback", page:"My feedback", gate:"evaluator",
    steps:[
      ["Choose your LLAB", "Open the Submit tab. A draft may open automatically, so check the week. If your LLAB or training objectives (TOs) are missing, ask OGV.", submit],
      ["Who did you observe?", "Find the cadet in your group. If they’re missing, tap the plus button and search by first or last name. Check their full name and Flight before you write your comment.", '.fb-assignment label || .fb-tools button[aria-label="Type feedback"] || ' + assignedLab],
      ["Describe what you saw", "For example, “You repeated the instructions back and caught a missing task.” Choose at least one matching TO. Leave the row blank if you didn’t observe that cadet.", roster],
      ["Need to finish later?", "Wait for “Saved on this device” before you leave. Return with the same account, browser and device. If your changes don’t save, keep the page open and copy your comments.", '.fb-draft-state || ' + roster],
      ["Check who will receive each comment", "Use Next incomplete to find missing details. Choose Review and check the names, Flights, TOs and comments. To make changes, choose Back to edit.", review],
      ["Share your feedback", "Choose Publish when you’re ready. Each cadet and their Flight Commander can read that cadet’s comments immediately. Tell OGV if you find a mistake.", '.fb-success || ' + review],
    ],
  },
  {
    id:"evaluator-photo", title:"Send feedback from paper sheets", page:"My feedback", gate:"evaluator",
    steps:[
      ["Choose your LLAB", "Open the Submit tab and check the week. Take a photo or upload one you already have. If neither option appears, type your comments.", submit],
      ["Photograph the whole sheet", "Include every name, Flight, training objective (TO) and comment. Add each sheet once. You can attach up to ten photos per LLAB, each 12 MB or smaller.", 'button[aria-label="Upload photos"] || ' + assignedLab],
      ["Who should get each comment?", "Tap the photo to enlarge it. Check each name against the sheet. If you need to change a name, open Cadet and search by first or last name. Check the Flight and AS year.", '.fb-preview || ' + assignedLab],
      ["Check the wording", "If a scan stops, choose Retry scan or type the comments. Compare each comment and TO with the sheet. Use Add comment for anything missing and remove duplicates.", '.fb-row textarea || .fb-add-comment || ' + assignedLab],
      ["Publish the comments", "Choose Review and check the names, Flights and comments. Once you publish, each cadet and their Flight Commander can read that cadet’s comments.", '.fb-success || ' + review],
    ],
  },
  {
    id:"llab-staffing", title:"Choose a POCIC and staff for LLAB", page:"My feedback", gate:"planner",
    steps:[
      ["What’s planned for the week?", "Open the matrix in LLAB plans to see the week’s training objectives. Ask OGV if any are missing.", plans],
      ["Who’s leading each LLAB?", "Open Staffing and choose No POCIC to see which LLABs need one. Swipe across the table or use the arrows to find a week. Tap the week to assign duties.", staffingFilter],
      ["Give each POC one duty", "Find the POC and choose POCIC, Assistant or Walkthrough. For another duty, choose Other and give it a name. Ask OGV to change a locked evaluator assignment.", staffingWeek],
      ["Check who’s in charge", "Replacing the POCIC leaves the previous POCIC unassigned. Check both names before you confirm. Choose Save staffing, then return to All LLABs to see the week.", staffingFilter],
    ],
  },
  {
    id:"ogv-plan", title:"Plan what cadets will practice at LLAB", page:"My feedback", gate:"ogv",
    steps:[
      ["Look up an objective", "Find the AFROTCI table under Plans. Look up a training objective (TO) to see the target for each classification.", plans],
      ["Choose a week", "In the LLAB matrix, swipe across the table or use the arrows to find your week. Tap the week to open the plan. Dashed outlines mark suggestions.", matrix],
      ["Who will practice each skill?", "Pick a TO under Add objective. Choose Planned for each classification that will practice it. Leave the rest at None. Remove any TO no one will practice.", matrix],
      ["Save the plan", "Check the week and the classifications for each TO. Choose Save LLAB plan. When you see “LLAB plan saved,” check the week in the matrix.", '.fb-success || ' + matrix],
    ],
  },
  {
    id:"ogv-staffing", title:"Assign or replace an LLAB evaluator", page:"My feedback", gate:"ogv",
    steps:[
      ["Which week needs an evaluator?", "Open Staffing and choose No evaluator to see which LLABs need one. Swipe across the table or use the arrows to find a week. Tap the week to assign an evaluator.", staff],
      ["Who will evaluate?", "Find the POC and choose Evaluator. If they have another duty or are in a group as a cadet, resolve that assignment before making them an evaluator.", staffingWeek],
      ["Replacing someone?", "Choose Unassigned beside the outgoing evaluator. This also removes them from their group. Assign the new evaluator and check which group needs a replacement.", staffingWeek],
      ["Check the assignments", "Choose Save staffing. Return to All LLABs to check the names for that week. Before printing, make sure each evaluator has a group in Evaluation groups.", '.fb-success || ' + staffingFilter],
    ],
  },
  {
    id:"ogv-groups", title:"Set up LLAB evaluation groups", page:"My feedback", gate:"ogv",
    steps:[
      ["Choose a week", "Open Evaluation groups under LLAB plans. On a phone, look for Groups under Plans. Check the training week before you change a group.", groups],
      ["Who’s in the group?", "Choose Add group and give it a name no other group uses. Find cadets by name, Flight or AS year and check their names. Open Evaluators to choose the POC who’ll evaluate them.", '.eval-groups .to-lab button:not(.primary) || ' + groupWeek],
      ["Save the group", "Choose Save group. Check the roster and look in Staffing for the evaluators you just assigned. You can save a group now and use the pencil to finish it later.", '.group-list button || ' + groupWeek],
      ["Moving someone?", "Remove them from the first group and save before adding them to another. To take an evaluator off duty for that LLAB, also remove them in Staffing.", '.group-list button || ' + groupWeek],
    ],
  },
  {
    id:"ogv-print", title:"Print sheets for every LLAB group", page:"My feedback", gate:"ogv",
    steps:[
      ["Is the roster ready?", "Open the groups tab in LLAB plans and pick the week. Each group needs cadets and evaluators. The LLAB also needs training objectives.", groups],
      ["Who still needs a group?", "Check Awaiting group assignment. Evaluators without a group won’t get a sheet. If the roster changed, choose Clear unavailable assignments and fill the gaps.", '.group-counts || ' + groupWeek],
      ["Print the sheets", "Choose Print all sheets and compare the page count with the print preview. Each evaluator gets a copy for their group. Share completed sheets only with authorized evaluators and OGV.", '.eval-groups .to-lab button.primary || ' + groupWeek],
    ],
  },
  {
    id:"ogv-debrief", title:"Record what cadets practiced at LLAB", page:"My feedback", gate:"ogv",
    steps:[
      ["Which LLAB just ended?", "Open the matrix in LLAB plans and choose the week. Check which classifications planned to practice each objective.", matrix],
      ["Did they get a chance to practice?", "For each classification, choose Yes if cadets had a chance to practice the skill or No if they didn’t. Don’t grade their performance here.", matrix],
      ["Check the semester totals", "Choose Save LLAB plan, then open Semester coverage. The first number counts chances cadets had to practice. The second counts all confirmed plans, even if you haven’t debriefed them yet.", 'button[aria-label="Semester coverage"] || ' + plans],
      ["Where do we need more practice?", "No plan means a classification has a target but no confirmed chance to practice it. Return to the matrix to plan the objective for another week or confirm a suggestion.", '.to-coverage thead th || button[aria-label="Semester coverage"] || ' + plans],
    ],
  },
  {
    id:"ogv-records", title:"Fix or withdraw published feedback", page:"My feedback", gate:"records",
    steps:[
      ["Find the comment", "Open OGV records, called Records on some phones. Search by first or last name and choose an LLAB if needed. Try Clear filters if the comment is missing.", records],
      ["Check the original", "Check the evaluator, cadet, week and training objectives. If you see Original sheet, open it and compare the comment with the handwriting. Keep other cadets’ comments private.", '.fb-week article a || .fb-filters .fb-cadet button || ' + records],
      ["Fix a mistake", "Use the pencil beside the comment if you see one. Check who should receive it, the objectives and the wording. Choose Save correction and reread the comment.", '.fb-week button[title="Correct feedback"] || ' + records],
      ["Should the comment come down?", "Choose Withdraw, then Confirm withdrawal. The cadet may already have read it. If feedback went to the wrong person, report it promptly.", '.fb-week button[title="Correct feedback"] || ' + records],
    ],
  },
  {
    id:"ogv-demo", title:"Practice giving feedback in Demo", page:"My feedback", gate:"demo",
    steps:[
      ["Start with Practice LLAB", "Open Demo. Choose Evaluator in the Demo bar and check that you’re on Practice LLAB. Your practice changes won’t affect anyone’s records.", demo],
      ["Try a sample sheet", "Choose Scan sample. Demo uses the live scanner, so only take or upload photos of approved sheets. If scanning is unavailable, type a comment and choose a training objective (TO).", '.fb-demo-actions > div button || ' + demoEditor + ' .fb-assignment textarea || ' + demoRole],
      ["Check what the scanner read", "Compare the names, Flights, TOs and comments with the sheet. If the scan stops, choose Retry scan or fill in what’s missing.", demoEditor + ' .fb-preview || ' + demoEditor + ' .fb-assignment textarea || ' + demoRole],
      ["See what the cadet sees", "Choose Review, then Publish in demo. Read the comments as the first cadet would see them. No one receives your practice feedback.", demoEditor + ' .fb-progress button.primary || ' + demoRole],
      ["Try another role", "Choose Flight Commander in the Demo bar and pick a Flight. To practice a correction, switch to OGV and use the pencil beside a comment on the Records tab.", demoRole],
      ["Finish practicing", "Choose Reset to start over or Exit demo to return to live feedback. Both clear your practice work. Reloading the page clears it too.", '.fb-demo-actions button[aria-label="Reset demo"] || ' + demo],
    ],
  },
];
