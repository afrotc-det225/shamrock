// Short labels for the AY 2026–27 AFROTCI 36-2011 Vol 1 objectives.
export const objectives = {
  "1.1": "Honor Code", "1.2": "Reporting violations", "1.3": "Followership and leadership",
  "1.4": "Leading activities", "1.5": "Mentoring", "1.6": "Feedback sessions",
  "1.7": "Airman Leadership Qualities", "1.8": "Officer Performance Briefs",
  "2.1": "Ranks and insignia", "2.2": "Chain of command", "2.3": "Customs and courtesies",
  "2.4": "Flag protocol", "2.5": "Ceremonies", "2.6": "Dress and appearance", "2.7": "Drill",
  "3.1": "Clear communication", "3.2": "Official writing", "3.3": "Active listening",
  "3.4": "Strategic communication", "3.5": "Inspiring teams", "3.6": "Communication goals",
  "3.7": "Communication channels", "4.1": "DAF mission", "4.2": "Physical and mental readiness",
  "4.3": "Wargaming", "4.4": "Operational orders", "4.5": "Operating environments",
  "4.6": "Responding to threats", "5.1": "National security", "5.2": "Risk management",
};
export const levels = ["BC", "BCL", "ICL", "SCL"];

// AFROTCI 36-2011 Vol 1, AY 2026–27, Table 2 (26 October 2026 interim update).
// A missing proficiency cell is blank in Table 2. OGV's local LLAB targets
// are independent of the guide's academic-year proficiency levels.
export const objectiveGroups = {
  1: "Leader of Character", 2: "Disciplined Professional", 3: "Effective Communicator",
  4: "Warfighter", 5: "Strategic Minded Officer",
};
export const objectiveDetails = {
  "1.1": "Demonstrates adherence to the Honor Code during simulated or real ethical situations.",
  "1.2": "Identify Honor Code violations and know how to notify proper chain of command.",
  "1.3": "Demonstrate effective followership and leadership through small team building exercises.",
  "1.4": "Execute medium scale activities (physical training or other special events) that include an effective debrief.",
  "1.5": "Implement the Cadet mentoring program.",
  "1.6": "Practice leadership and management skills by illustrating the proper use and writing of the Airman Comprehensive Assessment (ACA).",
  "1.7": "Illustrate the proper use and writing of Airman Leadership Quality (ALQ) narrative statements.",
  "1.8": "Practice elements and mechanics of Officer Performance Briefs (OPB), Enlisted Performance Briefs (EPB), awards, and decorations.",
  "2.1": "Identify rank structure by insignia and grade for AFROTC, DAF enlisted, warrant officer, and officer, and joint services officer corps.",
  "2.2": "List and explain the chain of command from POTUS through the DAF to the individual cadet.",
  "2.3": "Practice DAF customs and courtesies in respect to peers, superiors, and subordinates through proper saluting, reporting procedures, and informal and formal activities.",
  "2.4": "Describe proper procedures for display of the flag, outdoor and indoor ceremonies, folding the flag, retreat, and reveille.",
  "2.5": "Discuss official ceremonies (award, change of command, retirement, commissioning, and promotion), protocol, and procedures to include dining-in and dining-out activities.",
  "2.6": "Demonstrate proper DAF grooming, dress, and appearance standards.",
  "2.7": "Demonstrate drill fundamentals and drill of the flight and squadron at the basic, intermediate, and advanced levels through marching, open ranks inspection, and road guard procedures.",
  "3.1": "Demonstrate clear and concise communication throughout all ROTC training and education events IOT accomplish a given mission.",
  "3.2": "Describe the appropriate usage of the official memorandum and AF E-Publishing.",
  "3.3": "Demonstrate the ability to actively listen to understand diverse perspectives, articulate their own ideas clearly and respectfully, and facilitate collaborative discussions to achieve shared goals.",
  "3.4": "Demonstrate the ability to apply purposeful and strategic communication skills to effectively persuade stakeholders, negotiate favorable outcomes, and build consensus on critical issues.",
  "3.5": "Demonstrate the ability to communicate effectively to inspire teams, align them with organizational goals, and effectively manage change.",
  "3.6": "Demonstrate the ability to define clear and measurable communication objectives aligned with broader organizational goals.",
  "3.7": "Demonstrate the ability to select and utilize appropriate communication channels (e.g., email, social media, presentations, reports) to maximize reach and impact.",
  "4.1": "Summarize the DAF mission, purpose, core competencies, and warfighting assets.",
  "4.2": "The human body and mind must be trained with the same precision as kinetic platforms. By demonstrating relentless physical capability and maintaining cognitive composure, cadets earn the trust required to guide their peers through chaos, ultimately maximizing the lethality and survivability of the entire human performance system.",
  "4.3": "Apply wargaming principles to analyze and solve a tactical problem, through mission planning, COA development, execution, and debriefing.",
  "4.4": "Differentiate the types of operational orders and their uses.",
  "4.5": "Discuss the considerations for operating in secured and/or hostile environments.",
  "4.6": "Utilize basic TTPs to respond to attacks and threats that include UXO/IED, sUAS, base defense procedures, and active shooter response.",
  "5.1": "Explain how U.S. values, government, and global issues affect national security decisions.",
  "5.2": "Employ risk management principles and execute operations safely.",
};
export const proficiency = {
  "1.1": {BC:"Kb"},
  "1.2": {BC:"Ka", BCL:"Kb"},
  "1.3": {BC:"P1", BCL:"P2", ICL:"P3"},
  "1.4": {BCL:"P1", ICL:"P2", SCL:"P3"},
  "1.5": {ICL:"P1", SCL:"P2"},
  "1.6": {BCL:"P1", ICL:"P2", SCL:"P2"},
  "1.7": {ICL:"P1", SCL:"P2"},
  "1.8": {ICL:"P1"},
  "2.1": {BC:"Ka"},
  "2.2": {BCL:"Kb"},
  "2.3": {BC:"P1", BCL:"P2", ICL:"P3"},
  "2.4": {BC:"P1", BCL:"P2", ICL:"P3"},
  "2.5": {BC:"Ka", BCL:"Ka", ICL:"Kb"},
  "2.6": {BC:"P1", BCL:"P2", ICL:"P3"},
  "2.7": {BC:"P1", BCL:"P2", ICL:"P3"},
  "3.1": {BCL:"P1", ICL:"P2", SCL:"P3"},
  "3.2": {ICL:"Kb"},
  "3.3": {BC:"P1", BCL:"P2", ICL:"P3"},
  "3.4": {BCL:"P1", ICL:"P2", SCL:"P3"},
  "3.5": {BC:"P1", BCL:"P2", ICL:"P3"},
  "3.6": {BCL:"P1", ICL:"P2", SCL:"P3"},
  "3.7": {BCL:"P1", ICL:"P2", SCL:"P3"},
  "4.1": {BC:"Ka", BCL:"Kb"},
  "4.2": {BC:"P1", BCL:"P2", ICL:"P3"},
  "4.3": {BCL:"P1", ICL:"P2", SCL:"P3"},
  "4.4": {BCL:"Ka", ICL:"Kb"},
  "4.5": {BCL:"Ka", ICL:"Kb"},
  "4.6": {BC:"P1", BCL:"P2", ICL:"P3"},
  "5.1": {ICL:"Ka", SCL:"Kb"},
  "5.2": {BC:"P1", BCL:"P2", ICL:"P3", SCL:"P3"},
};

export const maxPhotoBytes = 12 * 1024 * 1024;
export const maxPhotos = 10;
export const maxEntries = 120;

// OGV Spring 2027 planning sheet. Include only populated cells. In particular,
// TW-31 is unfinished and TW-32 has only the BC column filled in.
const spring = {
  17: ["2.3 2.6", "2.3 2.6", "2.3 2.6"],
  18: ["1.3 2.7", "1.3 2.7", "1.3 2.7"],
  19: ["1.1", "3.4 4.3 4.4", "3.4 4.3 4.4", "3.4 4.3"],
  20: ["3.3", "3.3 3.4 3.6 3.7", "3.3 3.4 3.6 3.7", "3.4 3.6 3.7"],
  21: ["1.3 2.3 2.7", "1.3 2.3 2.7 3.6", "1.3 2.3 2.7 3.6", "3.6"],
  22: ["3.5", "3.1 3.5 4.4", "3.1 3.5 4.4", "3.1"],
  23: ["3.5", "3.1 3.5 4.4", "3.1 3.5 4.4", "3.1"],
  24: ["2.7 3.5", "2.7 3.5", "2.7 3.5"],
  26: ["2.1 2.3 2.6 2.7 4.1", "2.2 2.3 2.6 2.7 4.1", "2.3 2.6 2.7"],
  28: ["1.3 4.2", "1.3 4.2", "1.3 4.2"],
  30: ["3.5", "3.5 3.6 4.5", "3.5 3.6 4.5", "3.6"],
  32: ["2.3 2.5 2.6 5.2"],
};

export function suggestedPlan(term, event) {
  const plan = {};
  if (!/^(spring|sp)\s*(20)?27$/i.test(term.label.trim()) &&
      !/^2027-0[1-5]-/.test(event.startAt || "")) return plan;
  (spring[event.week] || []).forEach((cell, i) => {
    for (const code of cell.split(" ")) {
      (plan[code] ??= {})[levels[i]] = "planned";
    }
  });
  return plan;
}

// Shared by the review form and the publication boundary. Keep the original
// draft visible until the evaluator replaces the text or removes that row.
export function observationProblem(text) {
  const value=text.trim();
  if (/\[\s*(?:\?+|illegible|unreadable|unclear)\s*\]/i.test(value))
    return "Check the photo and replace the unreadable text.";
  if (/^(?:not present|absent|n\/a|not observed)[.!]?$/i.test(value))
    return "This appears to be an attendance note. Add an observation or remove the row.";
  if (/^eval['’]d\s+[\p{L}.'’\-]+(?:\s+[\p{L}.'’\-]+)?$/iu.test(value))
    return "This identifies who evaluated whom. Add feedback or remove the row.";
  return "";
}
