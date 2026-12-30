// Keep the full list of event types searchable. In the guide, explain only
// the roster on screen and use that screen's button labels.
export const reportKeywords = "LLAB Mando PT Secondary PT Trine Valparaiso crosstown roster save draft";

export function reportInstruction(index, report, mobile, fallback) {
  const all = mobile ? "Tap All cadets" : "Click Show all cadets";
  const submit = mobile ? "Tap Submit" : "Click Submit attendance";
  const {type, campus, showAll, draftAction, shortDraft, hasEvent} = report || {};
  switch (index) {
    case 1:
      if (!hasEvent) return "Choose an event to see who’s on the list.";
      if (showAll) return "If two cadets have the same name, check the Flight listed under each name.";
      if (type==="secondary") return "Take attendance for everyone present at Secondary PT, regardless of Flight.";
      if (type==="mando" && campus) return "For Mando PT at "+campus+", check the roster for your school. It includes all Flights.";
      return "You’ll see cadets in your Flight first. "+all+" if you need to find someone in another Flight.";
    case 3:
      return (showAll ? "Look for the cadet’s Flight under their name." : all+" and check the Flight under their name.")+
        " If you still can’t check their name, tell your Flight Commander.";
    case 4:
      if (draftAction==="Draft saved") return "Your draft is on this device. Come back in the same browser to submit it.";
      if (shortDraft==="Replace") return (mobile ? "Replace" : "Replace saved draft")+" will overwrite your other draft. You can keep one draft at a time.";
      return (mobile ? "Tap Save draft" : "Click "+(draftAction || "Save for later"))+" to finish later on this device. Open the same browser to resume. Saving a draft doesn’t submit attendance.";
    case 5: {
      const review = report?.checkedCount && !report.reviewing
        ? (mobile ? "Tap" : "Click")+" “"+report.checkedCount+" checked” to review the names. "
        : report?.reviewing ? "Review the names and Flights. " : "Check off the cadets who are present. ";
      return (report?.hasSearch ? "Clear the search. " : "")+review+submit+" and check the event and number of cadets in the confirmation.";
    }
    default:
      return fallback;
  }
}
