export const signInSteps = [
  ["Which email should I use?", "Use the school email on your SHAMROCK profile. If your school gave you a Google account for that address, you can sign in with Google. Otherwise, choose Sign in with Email."],
  ["New to SHAMROCK?", "Choose Create account on the sign-in page. If your school gave you a Google account, choose Continue with Google. If you don’t have one or aren’t sure, choose Verify school email and set a SHAMROCK password. If you don’t know your Flight, ask the person who invited you."],
  ["Already have a profile?", "On Create profile, choose Use my existing profile. Enter your original school email and check it for a code. If you can’t access that inbox, ask a SHAMROCK administrator."],
  ["Forgot your password?", "Under Sign in with Email, choose “Forgot password?” and follow the instructions in your school inbox. You can also sign in without a password if you see Send email code."],
  ["Sharing a computer?", "Leave Remember me unchecked. Sign out of SHAMROCK when you’re done, even if you used Google to sign in."],
  ["Awaiting Flight assignment?", "You can use My profile, Cadet directory and Leadership now. Attendance and excusals open when you join a Flight. If you need an excusal sooner, contact your chain of command."],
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
      ["Request an excusal", "Submit your request by 1700 on Sunday for events the following week. If you attended but were marked absent, request a correction in My attendance.", ".cadet-compose h3"],
      ["Choose an event", "Choose the event you’ll miss, such as LLAB. Open the same list again to choose the training week. If the event is missing, ask your Flight Commander.", '.excusal-event-input'],
      ["Missing more than one event?", "Use + to add another event if the reason and code are the same. If either is different, submit a separate request. Use × to remove an event.", '.excusal-event-input button[aria-label="Add event"] || .excusal-event-input'],
      ["Choose a code", "For an excused absence, choose E. Use ES for a sport or MED for a medical reason. If you’re unsure, ask your Flight Commander.", 'select[name="outcome"]'],
      ["Explain why you’ll be absent", "Give a short reason, like “I have a required chemistry exam during LLAB.” If the deadline has passed, ask your Flight Commander whether you need a memorandum for record (MFR).", '.cadet-compose textarea[name="reason"]'],
      ["Send your request", "Tap Submit. Look above the form for each event you requested. Submitted means your Squadron Commander still needs to decide. Come back to My excusals to see the decision.", ".cadet-compose button.primary"],
    ],
  },
  {
    id:"report-attendance", title:"Submit attendance", page:"Submit attendance",
    steps:[
      ["Choose an event", "Choose the event you’re taking attendance for, such as LLAB. Then choose the training week. If the event is missing, ask your Flight Commander.", reportEvent],
      ["Check the roster", "Choose an event to see which cadets are on the roster.", ".report-roster-heading || " + reportEvent],
      ["Mark attendance", "Search by first or last name and only check off cadets who are present. If a cadet is absent or excused, do not mark them as present.", '.cadet-form input[type="search"] || .cadet-form .empty || ' + reportEvent],
      ["Can’t find someone?", "Tap All cadets. Look for their Flight under their name. If you still can’t check the name, tell your Flight Commander.", '[data-guide-target="report-roster"] || ' + reportEvent],
      ["Need to finish later?", "Save draft keeps your work on this device without sending it. Come back in the same browser to finish. You can keep one draft at a time.", '[data-guide-target="report-draft"] || ' + reportEvent],
      ["Submit attendance", "Clear the search and check the names one last time. Tap Submit. Check the event and number of cadets in your confirmation.", '[data-guide-target="report-checked"][aria-expanded="false"] || .attendance-report-actions button.primary || ' + reportEvent],
    ],
  },
  {
    id:"track-excusal", title:"Check an excusal request", page:"My excusals",
    steps:[
      ["Did my request go through?", "Look above the form for the event and training week. If you asked to miss several events, look for each one. If any are missing, ask your Flight Commander before sending another request.", ".personal-excusals tbody td:first-child || .queue-empty"],
      ["What does my status mean?", "Submitted means your Squadron Commander still needs to decide. Approved means your request was granted. If you see Denied, plan to attend. Read any instructions with the decision.", requestStatus],
      ["Did the request change?", "Withdrawn means the request no longer applies. Superseded means a newer request replaced it. Look for the latest one. If the event is coming up and you’re unsure, ask your Flight Commander.", ".personal-excusals .personal-decision || " + requestStatus],
    ],
  },
  {
    id:"check-attendance", title:"Check my attendance", page:"My attendance",
    steps:[
      ["What do my percentages mean?", "Overall includes every kind of event. LLAB covers Leadership Laboratory only. A dash means there’s nothing to count yet. Check back later if the list is empty.", '[data-guide-target="attendance-credit"] || .empty'],
      ["Which events count?", "Find the event and training week, including Secondary PT if you went. You get credit for P, T, E, ES and MED. Each code has its meaning beside it.", ".personal-events tbody th || .empty"],
      ["Why did my percentage drop?", "A means an absence is still unresolved. U means it was unexcused. Both lower your percentage. Unmarked, N/A, R and D don’t affect it.", attendanceMark],
      ["Something look wrong?", "If you attended, tap the mark to ask for a correction. For a decision on an excusal, open My excusals. If the event is missing, ask your Flight Commander.", attendanceMark],
    ],
  },
  {
    id:"request-correction", title:"Request an attendance correction", page:"My attendance",
    steps:[
      ["Which event needs a correction?", "Find the training week and event. You can ask for a correction even if it says Unmarked. If the event is missing, ask your Flight Commander to check the roster.", ".personal-events tbody th || .empty"],
      ["What happened?", "Tap the attendance mark you want to correct. If you were there, choose P and explain where you checked in. Check the event names before you choose Send for Flight review.", attendanceMark],
      ["Has anyone reviewed it?", "Look under My correction requests below the events. If you see Awaiting review, check back later. Once you get a reply, read it and check your mark again.", ".personal-events + section h2 || " + attendanceMark],
    ],
  },
  {
    id:"account", title:"Set up or access my account", page:"My profile",
    steps:[
      ["Which email do I sign in with?", "Use the school email under your name. Your contact email is the address other cadets see in the directory.", ".profile-identity p:last-of-type || .profile-identity h2"],
      ["Add another school email", "In Account settings, choose Add another school email. Confirm your current address if asked. Check your new inbox for a code. Your new address will appear under Other sign-in emails.", accountSettings],
      ["Set or change your password", "Open Account settings to choose a new password. If you can’t sign in, choose Sign in with Email and use the “Forgot password?” link.", accountSettings],
    ],
  },
  {
    id:"profile", title:"Update my information", page:"My profile",
    steps:[
      ["How can other cadets reach you?", "Check the phone number and contact email you want other cadets to see in the directory. Leave Contact email blank to show your school email.", '[data-guide-target="contact-email"] input'],
      ["Check your school and major", "Your Mando PT roster depends on your school. If you changed majors, open Find your major’s CIP code. Enter all six digits with a period after the first two.", '[data-guide-target="university"] input'],
      ["Check your AS year and rank", "You can also update your Flight position under Role. If your Flight or command assignment is wrong, ask the Directory manager to change it.", '[data-field="role"] select'],
      ["Save your changes", "Tap Save changes. If the button is gray, you haven’t changed anything yet. Look for “Your profile has been updated.”", ".profile-actions button.primary"],
    ],
  },
  {
    id:"find-people", title:"Find someone in the Wing", page:"Cadets",
    steps:[
      ["Who are you looking for?", "Type part of their name in Find a cadet. You can narrow the list by Squadron, Flight or AS year. If you don’t see those choices, open Filters.", '[data-guide-target="cadet-search"]'],
      ["Find their email or phone number", "Scroll across their row to see Email and Phone. If either is missing, open Columns to show it. If you can’t find the person, clear the search and filters.", 'button[aria-label="Columns"]'],
      ["Who holds a position?", "In Leadership, search by name or office. Tap a name for contact details. Tap the position title to see who reports to that person.", '.org-search input', "Leadership"],
    ],
  },
  {
    id:"feedback-received", title:"View my feedback", page:"My feedback",
    steps:[
      ["Find your LLAB feedback", "If you see several tabs, open Received. Your newest feedback appears first. If the list is empty, no one has shared feedback with you yet this semester.", received],
      ["Who wrote the comment?", "Look below the comment for your evaluator’s name. Each training objective, labeled TO, describes a skill they watched you practice. Ask your evaluator if you’d like an example.", ".fb-week article small || " + received],
      ["What will you practice next?", "Pick one skill from the feedback to work on at your next LLAB. If someone else’s feedback shows up here, send a private message to OGV, the Wing’s Operations Group Evaluations team.", ".fb-topics p || " + received],
    ],
  },
  {
    id:"signature", title:"Create my signature block", page:"Signature Block",
    steps:[
      ["Check your name and contact details", "Check your name, rank, phone and email. SHAMROCK remembers your middle name or initial. Other changes here last only until you leave this page.", '.signature-details input[autocomplete="given-name"]'],
      ["What’s your duty title?", "Leave Duty title blank if you don’t have an assigned position. Look up your office symbol in Leadership. If your position has no symbol, use your Flight’s.", ".signature-details input[list]:not([name])"],
      ["Choose a format", "Find the preview you need, like Email or Memorandum for record. If you can’t copy it yet, fill in the missing details listed under its heading.", ".signature-output h2"],
      ["Copy your signature", "Tap Copy beside the format you want, then paste it into your message or document. If the text is highlighted instead, use your device’s Copy command first.", ".signature-output button"],
    ],
  },
  {
    id:"overview", title:"Explore the Wing overview", page:"Overview",
    steps:[
      ["How many cadets are in the Wing?", "Check the Wing total and the GMC and POC counts. The crosstown total includes Trine and Valparaiso. “Far crosstowns” counts just those two schools.", '[data-guide-target="wing-roster"]'],
      ["How’s Wing attendance?", "Compare the Wing’s Overall and LLAB averages. The change since last semester is in percentage points, shown as pp. Open My attendance for your own marks.", "#wing-attendance"],
      ["Whose birthday is coming up?", "Choose a Flight to see its birthdays. Tap a numbered week on the calendar to see everyone celebrating that week. Tap Reset to return to the current list.", '[aria-label="Birthday flight"]'],
      ["Compare semesters", "Under Wing attendance by semester, switch between Overall and LLAB to see how attendance has changed. The other charts let you compare Flights and AS years.", 'select[aria-label="Attendance measure"] || #wing-attendance'],
    ],
  },
];
