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
    id:"review-records", title:"Look up a cadet’s attendance", page:"Attendance", gate:"review",
    steps:[
      ["Find a cadet", "Search by first or last name. If no names match, clear the Flight and AS year filters. If you can choose a semester, check that too.", findRecord],
      ["Find an event", "For this semester, narrow the list to one training week or one kind of event, like LLAB. Open Filters if you don’t see those choices.", filters("Training week")],
      ["What does the mark mean?", "Follow the cadet’s row to the event. Open the key beside Cadet to see what each code means. A dot means no one has recorded attendance for that cadet yet.", key],
      ["See more weeks", "Scroll sideways to see other events. Use Table zoom to fit more weeks on the screen or make the marks easier to read.", filters("Table zoom")],
    ],
  },
  {
    id:"past-records", title:"Check attendance from a past semester", page:"Attendance", gate:"history",
    steps:[
      ["Choose a semester", "Pick the term you need under Archived semesters. If the list won’t load, tap Retry.", semester],
      ["Can’t find someone?", "Search for the name the cadet used that semester. Historical record means SHAMROCK couldn’t match that record to a current profile.", findRecord],
      ["Return to this semester", "You can check earlier marks and percentages here, but you can’t change them. Choose the current semester to return to today’s roster.", semester],
    ],
  },
  {
    id:"correct-records", title:"Correct an attendance mark", page:"Attendance", gate:"correct",
    steps:[
      ["Check the training week", "Find the cadet on this semester’s roster. Ask whoever took attendance what the mark should be for that event.", findRecord],
      ["Which marks need to change?", "Tap the mark you want to change. To give several marks the same code, tap each one. On a computer, hold Ctrl or Command as you click.", '.mark-cell:not([data-mark="excluded"]) button || .empty || ' + key],
      ["Explain what happened", "Choose a code and give a reason. Clear to blank removes a mark. If you can’t change a mark, check the event roster and which Flights you can edit.", '.mark-cell:not([data-mark="excluded"]) button || .empty || ' + key],
      ["Check the names before saving", "Choose Review change and check each name and event. Use Apply change or Apply corrections, then look up the cadet again to check the new mark.", findRecord],
    ],
  },
  {
    id:"review-queue", title:"Look up an excusal decision", page:"Excusals", gate:"queue",
    steps:[
      ["Find a request", "Search by name or event. You’ll see requests that still need a decision, starting with the oldest.", excusalSearch],
      ["Already decided?", "Choose All decisions under Decision status. On a phone, open Filters first. If you still can’t find the request, clear the Flight and Squadron filters.", filters("Decision status")],
      ["Check each event", "Open the request to see the code, reason and decision. If the cadet asked to miss several events, check each one separately.", request],
    ],
  },
  {
    id:"decide-excusal", title:"Decide an excusal in the Wing queue", page:"Excusals", gate:"decide",
    steps:[
      ["Find a pending request", "Under Needs a decision, search by name or event. You’ll only see Approve and Deny on requests you can decide.", excusalSearch],
      ["Read the request", "Tap the cadet’s name and check the event date, requested code and reason. Use Decision reason to tell the cadet what to do next.", request],
      ["What should happen next?", "Approve gives the cadet the code they requested. Deny means they should attend. Use Withdraw if they take it back or Supersede if they replace it. If you don’t see those choices, open More.", '.excusal-actions button[data-decision="Approved"] || ' + request],
      ["Save your decision", "Choose Confirm decision. Look under All decisions to check the result. If the request changed while you had it open, reopen it and read the latest decision first.", filters("Decision status")],
    ],
  },
  {
    id:"flight-assignments", title:"Assign cadets to Flights", page:"Flight assignments", gate:"assign",
    steps:[
      ["Who needs a Flight?", "Check the semester above the rosters. Open Unassigned to see who still needs a Flight, or search for a cadet by name.", 'button[aria-label="Unassigned cadets"] || .flight-page h1'],
      ["Move or swap cadets", "Choose a name, then a Flight. To swap two cadets, choose Swap and pick the second name. You can also drag a name to a Flight. On a phone, hold the name until it lifts.", '.planner-tools input || .flight-page h1'],
      ["Save a draft", "Check Flight sizes and AS years. Undo reverses the last move. Save shared draft lets others continue your work without changing the current rosters.", '.flight-page > footer button:not(.primary) || .flight-page h1'],
      ["Publish the rosters", "Open Review changes and check each move. Choose Publish Flight assignments, then check the updated rosters. These moves apply to upcoming events.", '.flight-page > footer button.primary || .flight-page h1'],
    ],
  },
  {
    id:"add-event", title:"Add a one-time event", page:"Events", gate:"admin",
    steps:[
      ["Is the event already listed?", "Search for the event and check the semester. If you find it, tap its name to make changes.", 'input[aria-label="Find an event"]'],
      ["Name the event", "Choose Add event and check the semester. Enter a name cadets will recognize and a short heading for the attendance table. For events outside LLAB and PT, choose Other.", addEvent],
      ["Who should attend?", "Enter the start and end times. Open Attendance roster & schedule details to choose the training week and Flights. Under Expected cadets, add groups or individual cadets.", addEvent],
      ["Check the roster", "If you added a group, check the individual names too. Choose Review change, then Apply change. Reopen the event to check the time and roster.", addEvent],
    ],
  },
  {
    id:"change-schedule", title:"Reschedule training events", page:"Events", gate:"admin",
    steps:[
      ["One event or several?", "To move one event, tap its name and change the date and time. For a recurring change, start by choosing one semester.", filters("Semester")],
      ["Set the new schedule", "Open Change schedule. Pick the kind of event and the first date to change. Your new weekday, time and duration apply to all active events of that kind for the rest of the semester.", schedule],
      ["Check the dates", "Choose Review schedule to compare the old and new dates. Check the first and last events before you choose Save schedule.", schedule],
      ["Did the save stop partway through?", "Events marked Saved already have their new dates. Choose Retry remaining changes, then check the dates in Events.", 'input[aria-label="Find an event"]'],
    ],
  },
  {
    id:"edit-cadet", title:"Update a cadet’s profile", page:"Cadets", gate:"admin",
    steps:[
      ["Find the cadet", "Search by name. If you don’t see them, change the roster to All cadets before adding a profile. Look under Filters if needed.", cadetSearch],
      ["Open the profile", "Check the cadet’s AS year and Flight. Open the profile with the pencil, or tap the detail you want to change to go straight to it.", cadetEdit],
      ["What needs to change?", "Flight is their assignment. Flight Path is their status. Open Academic, personal & photo details to change school information or a photo. Use Leadership for command roles.", cadetEdit],
      ["Save the changes", "Choose Review change. Check the cadet’s name and the edits before you choose Apply change. If their new status takes them off the current roster, look under All cadets.", filters("Roster")],
    ],
  },
  {
    id:"help-account", title:"Help a cadet who can’t sign in", page:"Cadets", gate:"admin",
    steps:[
      ["Find their original profile", "Search All cadets and check the cadet’s name and school email. Changing their contact email won’t change how they sign in.", cadetSearch],
      ["Which email did they use?", "Open the profile with the pencil and check SHAMROCK sign-in. If the cadet can still open that inbox, have them choose Use my existing profile during setup.", cadetEdit],
      ["Need to change their sign-in email?", "Change only the Email field. Double-check the new address under Review change. Once you save, the cadet loses access through the old account.", cadetEdit],
      ["Can they sign in now?", "Ask the cadet to confirm the new email and check for their records. If access is restricted or another account is linked, ask a Wing permission manager for help.", cadetSearch],
    ],
  },
  {
    id:"leadership-roles", title:"Assign a cadet to a Wing position", page:"Leadership", gate:"admin",
    steps:[
      ["Who holds the position now?", "Search by name or office. The Job roster shows the duty title, office symbol and who holds each position.", officeSearch],
      ["Find the position", "Open Edit organization. Look under Positions or Vacant and check who the office reports to. If you can’t edit the chart, ask a Wing administrator.", organization],
      ["Try the new assignment", "Choose Assign cadet or Replace. Check the cadet’s name, AS year and Flight. Choose Apply changes to preview the new assignment.", organization],
      ["Save the assignment", "Open Review assignments and check who’s taking over each job. Choose Save assignments, then check the roster. Ask a Wing permission manager about changes in access.", 'button[aria-label="Job roster"] || button[aria-label="Organization chart"]'],
    ],
  },
  {
    id:"plan-semester", title:"Prepare the next semester", page:"Semester planning", gate:"admin",
    steps:[
      ["Open the draft", "Choose Next semester. If someone already started the plan, choose Resume draft. The tab marked Active shows this semester.", nextSemester],
      ["Who’s assigned where?", "Open Import OPLAN and assignments with your Word document or roster spreadsheet. Check the names, match any missing cadets and add the assignments to the plan.", '.semester-wing .section-actions button.primary || ' + nextSemester],
      ["Check the training weeks", "Enter the semester name, the Sunday that starts the first training week, its TW number and the number of weeks. Compare event days and times with the OPLAN.", '.semester-schedule h2 || ' + nextSemester],
      ["Share the draft", "Check who’s moving up or commissioning. If a cadet is staying an extra semester, add them under Individual exceptions. Check their AS year, Flight Path and Flight. Choose Save draft.", '.draft-actions button:last-child || ' + nextSemester],
      ["Review the plan", "Open Review semester plan. Check the changes, anyone still unassigned and the full roster. Choose Prepare semester to lock the plan. You’ll decide separately when to start it.", '.semester-switch button:last-child || .semester-setup-title'],
    ],
  },
  {
    id:"start-semester", title:"Start the next semester", page:"Semester planning", gate:"admin",
    steps:[
      ["Is the plan ready?", "Open Next semester and look for Prepared. Make sure the OPLAN is approved and check the dates and roster. Cadets without a Flight won’t appear on attendance rosters.", nextSemester],
      ["Need to make a change?", "Choose Review cancellation, then Cancel preparation. Your saved draft and the current semester stay in place. Update the draft and prepare it again.", '.current-semester .term-line button:not(.primary) || ' + nextSemester],
      ["Start the semester", "Choose Start for one last check. Choose “Back up and activate” to start the new semester for the whole Wing. Choose Back if you want to wait.", prepared],
      ["Did the semester change?", "Refresh and look for Active beside the new semester. Let updates finish. If you see Backup verified and the old semester is still active, choose Start again, then Activate semester.", '.current-semester .term-line[role] button || .semester-switch button:first-child'],
    ],
  },
  {
    id:"check-system", title:"Find out why an update is late", page:"System", gate:"admin",
    steps:[
      ["Check for alerts", "Choose Refresh status. Look at the time and read any alerts before trying the same change again.", '.system-heading button'],
      ["What hasn’t updated?", "For a spreadsheet or Form, check Google sync for waiting updates and the last confirmation time. For a roster, look under Semester and Flights.", '#system-sync-title || ' + health],
      ["Still waiting?", "Check Your change history to see if the edit saved. If you need help, give the SHAMROCK maintainer the page, time and alert text. Leave out cadet details.", '#change-history'],
    ],
  },
  {
    id:"check-changes", title:"Check whether my change saved", page:"System", gate:"changes",
    steps:[
      ["Find your edit", "Look under Your change history for the name or event and the time you made the change. If you see “Preview only,” the edit hasn’t taken effect. Saved means it went through.", '#change-history'],
      ["Did a save stop partway through?", "Turn on Needs follow-up only. Choose Retry save to finish the original change. For a semester plan, choose Continue preparation if you see it.", '.system-follow-up || #change-history'],
      ["What does Needs review mean?", "Someone may have changed the record since you opened it. Look at it again before making another edit. After you save, check the record itself.", '.system-entry-outcome || #change-history'],
    ],
  },
  {
    id:"find-mail", title:"Check whether a notice went out", page:"Mail", gate:"mail",
    steps:[
      ["Find the message", "Search for the subject or an email address in To or CC. For an excusal, check the cadet and event. The request and the decision have separate notices.", 'input[aria-label="Find mail"]'],
      ["Narrow the search", "Use Dates or Filters to choose when the status changed. Pick the kind of notice you need. To find delivery problems, choose Needs attention.", filters("Status")],
      ["Did it arrive?", "If you see Accepted by mail service, ask the recipient if it arrived. For Blocked or Delivery uncertain, read the reason and refresh before following up.", '.mail-table .status || button[aria-label="Refresh"]'],
    ],
  },
  {
    id:"ask-assistant", title:"Ask a question about Wing records", page:"Assistant", gate:"assistant",
    steps:[
      ["What do you need to know?", "Include the semester and event. Try “How many cadets from each Flight attended TW-22 LLAB?” Messages may go to OpenAI, so leave out personal details you don’t need.", question],
      ["Check what Assistant will open", "Read which records Assistant wants to open and what it will share. Choose Allow once for a single search. Choose Deny if it asks for more than you need.", '.tool-request strong || ' + send],
      ["Do you want help interpreting the results?", "If you see “Ask about these results,” open the preview. Choose “Send to OpenAI once” to share your question and every row shown, or Cancel to keep them private.", '.tool-analysis button || ' + question],
      ["Come back to a question", "Open Recent chats to find the conversation. To get current results, choose Ask again and send the question. You’ll get another chance to review the request.", 'button[aria-label="Recent chats"]'],
    ],
  },
  {
    id:"check-access", title:"Find who can manage Wing access", page:"Assistant", gate:"assistant",
    steps:[
      ["Ask for the administrator list", "Ask “Who has admin access?” Check that Assistant is asking for names and access roles before you choose Allow once.", question],
      ["Who can change permissions?", "Under Wing administrator accounts, look for Manages permissions. Find that person in the Cadet directory. Workbook editors may appear in a separate list.", '.tool-table strong || ' + send],
      ["Check a change in access", "Ask a permission manager to handle requests for Wing access. Check the cadet’s name and school email first. After the change, ask for the administrator list again.", question],
    ],
  },
  {
    id:"view-cadet", title:"See what a cadet sees", page:"Overview", gate:"viewAs",
    steps:[
      ["Before you switch", "Use View as to see the pages a cadet can open. Any changes you make can affect their actual records. This guide closes when you switch.", viewAs],
      ["Find the cadet", "Open View as near the bottom of the sidebar or phone Menu. Search by name and check the cadet’s role or AS year before opening their account.", viewAs],
      ["Return to your account", "Look at the page the cadet asked about. Avoid sending test entries. When you’re done, choose Exit view and check that you see your own name again.", viewAs],
    ],
  },
];
