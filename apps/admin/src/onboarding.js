import {personalGuides} from "./guides/personal.js";
import {dutyGuides} from "./guides/duties.js";
import {wingGuides} from "./guides/wing.js";

export function wingAccess(data, capabilities, mail) {
  const admin = capabilities.fullSnapshot && capabilities.canViewAs;
  return {
    review:true, queue:true, changes:capabilities.fullSnapshot, admin,
    correct:!!capabilities.attendanceCorrectionFlightIds?.length,
    history:capabilities.fullSnapshot && data.meta.hosted,
    decide:capabilities.canDecideWingExcusals || (data.snapshot || data.list)?.requests?.some(row=>row.canDecide),
    viewAs:capabilities.fullSnapshot && data.meta.viewAsEnabled,
    assistant:capabilities.fullSnapshot && data.meta.assistantAvailable,
    mail:capabilities.fullSnapshot && mail,
  };
}

// Personal help is readable even before placement and from a staff account.
// Only walk to controls the signed-in person can actually reach.
export function availableGuides({wing, awaiting, gates, feedback, assign}) {
  const access = {...gates,...feedback,assign};
  const enabled = item => access[item.gate] === true;
  const personal = personalGuides.map(item => {
    const needsFlight = ["My attendance","My excusals","Submit attendance"].includes(item.page);
    const note = wing ? "Use your cadet view to follow these steps."
      : awaiting && item.id==="profile" ? "You can view your profile now. Changes open when you join a Flight."
      : awaiting && needsFlight ? "Attendance and excusals open when you join a Flight."
      : item.page==="My feedback" && !gates.received ? "My feedback is currently unavailable on your account."
      : null;
    return {...item,note};
  });
  const duties = dutyGuides.filter(enabled).map(item =>
    wing && item.page==="My feedback" ? {...item,page:"Feedback"} : item);
  const operations = wingGuides.filter(enabled);
  return wing ? [...operations,...duties,...personal] : [...personal,...duties,...operations];
}
