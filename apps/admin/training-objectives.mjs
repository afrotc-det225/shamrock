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
