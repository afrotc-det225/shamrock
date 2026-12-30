export function handoffStatus(job) {
  if (!job) return null;
  if (job.state==="unknown") return {issue:true,title:"Semester status unavailable"};
  const start=job.operation==="transition.accept";
  const action=start?"Semester activation":"Flight publication";
  if (job.state==="failed") return {issue:true,title:action+" stopped",
    detail:job.failedAt==="backup"?"The backup could not be verified.":
      start?"The active semester did not change.":"Flight assignments did not change."};
  const title={
    backup:"Backing up the current semester",
    queued:"Flight changes queued",
    access:"Checking Google access",
    publishing:"Updating Forms and workbooks",
    done:start?"Semester activated and published":"Flight assignments published",
  }[job.state];
  return {issue:false,title};
}
