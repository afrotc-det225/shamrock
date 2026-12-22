import { PanelError } from "../errors.mjs";
import { canArchive, openArchive } from "./feedback-photos.mjs";
import { hash, semesterWork } from "./semester-work.mjs";

export const evaluationOffice=title=>/^(chief|deputy)(?: of|,)? operations group (?:evaluations|evaluator)$/i.exec(title.trim())?.[1].toLowerCase();

// Count the approved appointments before filtering on current eligibility.
// Losing an account must never break a tie between two appointed officers.
const appointments=`SELECT h.person_id AS id,json_extract(h.after_json,'$.role') AS role,
    lower(d.email) AS email,d.version,
    (d.flight_path_status NOT IN ('Inactive','Dropped','Commissioned')
     AND d.role=json_extract(h.after_json,'$.role')
     AND NOT EXISTS(SELECT 1 FROM leadership_contacts c WHERE c.person_id=h.person_id AND c.active=0)) AS eligible
  FROM term_transitions t JOIN transition_people_history h USING(transition_id)
  LEFT JOIN directory_profiles d ON d.person_id=h.person_id
  WHERE t.target_term_id=? AND t.kind='semester' AND t.state IN ('publishing','complete')
    AND json_extract(h.after_json,'$.role') LIKE '%operations group evaluat%'
    AND NOT EXISTS(SELECT 1 FROM json_each(t.plan_json,'$.excludedPersonIds') WHERE value=h.person_id)`;

async function reviewedReaders(db,termId) {
  const {results}=await db.prepare(appointments).bind(termId).all();
  const pair=["chief","deputy"].map(office=>{
    const matches=results.filter(p=>p.role.split(";").some(title=>evaluationOffice(title)===office));
    return matches.length===1 ? matches[0] : null;
  });
  if(!pair.every(p=>p?.eligible && p.email) || pair[0].id===pair[1].id || pair[0].email===pair[1].email) return [];
  return pair;
}

const ids=pair=>pair.map(p=>p.id).join(",");
export async function archiveEnvironment(env,termId) {
  if(env.OGV_TERM_ID===termId) return env;
  return {...env,OGV_PERSON_IDS:ids(await reviewedReaders(env.DB,termId))};
}

// Manual recovery and the background job use the same short renewable lease.
// An interrupted Worker cannot keep the semester locked.
export async function withFolderLock(store,fn) {
  if(!store) return fn(async()=>{});
  const token=crypto.randomUUID();
  const check=async()=>{
    if(!await store({op:"folderLock",token}))
      throw new PanelError("FOLDER_BUSY","Folder setup is in progress. Refresh in a moment.",409);
  };
  await check();
  try { return await fn(check); }
  finally { await store({op:"folderLock",token,release:true}); }
}

export function createFolder(env,term,check,send) {
  return openArchive(env,null,send,{
    key:hash(JSON.stringify([env.ENVIRONMENT,term.termId])),label:term.label,check,
  });
}

const accepted=`FROM term_transitions t JOIN terms s ON s.term_id=t.target_term_id AND s.is_current=1
  JOIN admin_commands c ON c.command_id=t.accepted_command_id AND c.operation='transition.accept'
    AND c.target_id=t.transition_id AND c.source_kind='web' AND c.source_resource='shamrock-web'
  JOIN system_control sc ON sc.singleton=1 AND sc.environment=? AND sc.generation=?
  WHERE t.accepted_command_id=? AND t.kind='semester' AND t.state IN ('publishing','complete')
    AND NOT EXISTS(SELECT 1 FROM feedback_archive_settings f WHERE f.term_id=s.term_id)`;

async function provision(env,id,lock,send) {
  const {DB:db}=env, args=[env.ENVIRONMENT,Number(env.GENERATION),id];
  const current=()=>db.prepare(`SELECT s.term_id AS termId,s.label,sc.accepting_commands AS writable ${accepted}`).bind(...args).first();
  const term=await current();
  if(!term) return true; // A manual destination or newer semester wins.
  if(!term.writable) return false;
  const pair=await reviewedReaders(db,term.termId);
  const archive={...env,OGV_PERSON_IDS:ids(pair)};
  if(!canArchive(archive)) return false;
  const check=async readers=>{
    await lock();
    if(!(await current())?.writable || (readers && !pair.every(p=>readers.has(p.email))) ||
       JSON.stringify(await reviewedReaders(db,term.termId))!==JSON.stringify(pair))
      throw Error("OGV appointments changed");
  };
  const {folder}=await createFolder(archive,term,check,send);
  await check();
  // Bind version one to the actual activating principal. Recheck the command,
  // write gate and both Directory records in the same statement as the insert.
  const result=await db.prepare(`WITH reviewed AS (${appointments})
    INSERT INTO feedback_archive_settings(term_id,version,actor_id,recorded_at,folder_id,verified)
    SELECT s.term_id,1,c.actor_id,?,?,1 ${accepted} AND sc.accepting_commands=1
      AND (SELECT count(*) FROM reviewed r JOIN json_each(?) j ON r.id=json_extract(j.value,'$.id')
        WHERE r.eligible AND r.version=json_extract(j.value,'$.version') AND r.email=json_extract(j.value,'$.email'))=2`)
    .bind(term.termId,new Date().toISOString(),folder,...args,JSON.stringify(pair)).run();
  return result.meta.changes===1;
}

// The installation's alarm is independent of the signed publisher. A Drive
// outage cannot hold up a switchover, a workbook refresh or Flight planning.
export async function runFolderJob(env,store,send) {
  const job=store({op:"folderJob"});
  if(!job) return;
  let done=false;
  try {
    if(env.ENVIRONMENT==="production" && env.FEEDBACK_ENABLED==="1")
      done=await withFolderLock(store,lock=>provision(env,job.id,lock,send));
  }
  catch { /* Keep the receipt for retry. No provider response or address in logs. */ }
  store({op:"folderResult",id:job.id,done});
}

export async function scheduleFolderJob(storage) {
  const job=semesterWork(storage.kv,{op:"folderJob"});
  if(!job) return;
  const wake=await storage.getAlarm();
  const minutes=[0,5,15,60][job.attempts] ?? 360;
  const next=Date.now()+minutes*60000;
  if(wake===null || wake>next) await storage.setAlarm(next);
}
