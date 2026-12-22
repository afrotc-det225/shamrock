import { createHash } from "node:crypto";
import { wingPanelAdministratorSql } from "../../../.build/v3/apps/worker/src/panel-read.js";
import { pendingFlightSql, workspaceMemberSql } from "../../../.build/v3/apps/worker/src/cadet-workspace.js";
import { POC } from "../../../.build/admin/domain.mjs";
import { PanelError } from "../errors.mjs";
import { canArchive, canScan, imageType, openArchive, transcribe } from "./feedback-photos.mjs";
import { levels, maxEntries, maxPhotos, objectives, suggestedPlan, observationProblem } from "../training-objectives.mjs";

const denied=()=>new PanelError("FEEDBACK_ACCESS","This feedback action is unavailable for your account.",403);
const changed=()=>new PanelError("FEEDBACK_CHANGED","The semester, assignment or feedback changed. Reload My feedback before continuing.",409);
const invalid=message=>new PanelError("INVALID_FEEDBACK",message);
const hash=value=>createHash("sha256").update(value).digest("hex");
const uuid=value=>typeof value==="string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value);
const activeRoster=`FROM directory_profiles d JOIN memberships m ON m.person_id=d.person_id
  AND m.unit_id=d.flight_id AND m.active=1 JOIN organizational_units u ON u.unit_id=d.flight_id
  WHERE d.flight_path_status NOT IN ('Inactive','Dropped','Commissioned')`;
// The planning roster includes reviewed cadets who are waiting for a Flight.
// Feedback recipients and Flight record access still require active membership.
const planningRoster=`FROM directory_profiles d LEFT JOIN organizational_units u ON u.unit_id=d.flight_id
  WHERE d.flight_path_status NOT IN ('Inactive','Dropped','Commissioned') AND ${workspaceMemberSql}`;
const reviewedAppointment=`EXISTS(SELECT 1 FROM term_transitions x JOIN transition_people_history h USING(transition_id)
  WHERE x.target_term_id=t.term_id AND x.kind='semester' AND x.state IN ('publishing','complete')
  AND h.person_id=d.person_id AND d.role=json_extract(h.after_json,'$.role')
  AND NOT EXISTS(SELECT 1 FROM json_each(x.plan_json,'$.excludedPersonIds') WHERE value=d.person_id)
  AND NOT EXISTS(SELECT 1 FROM leadership_contacts c WHERE c.person_id=d.person_id AND c.active=0))`;
const currentLab=`FROM event_details d JOIN events e USING(event_id)
  WHERE d.term_id=? AND d.event_type='llab' AND d.status='active' AND e.active=1`;
const latestPlan=`SELECT COALESCE(MAX(version),0) FROM feedback_plans WHERE term_id=? AND event_id=?`;

function validatePlan(plan) {
  if (!plan || typeof plan!=="object" || Array.isArray(plan)) throw invalid("Review the LLAB objectives.");
  for (const [code,cells] of Object.entries(plan)) {
    if (!Object.hasOwn(objectives,code) || !cells || typeof cells!=="object" || Array.isArray(cells) ||
        !Object.keys(cells).length || Object.entries(cells).some(([key,value])=>
          !levels.includes(key) || !["planned","yes","no"].includes(value))) throw invalid("Review each TO and cadet classification.");
  }
}

function entryFields(row, planned) {
  if (typeof row?.personId!=="string" || !row.personId || row.personId.length>128) throw invalid("Choose a current cadet for each comment.");
  const codes=row.objectives;
  if (!Array.isArray(codes) || !codes.length || new Set(codes).size!==codes.length ||
      codes.some(code=>typeof code!=="string" || !Object.hasOwn(objectives,code) || (planned && !Object.hasOwn(planned,code))))
    throw invalid("Choose the LLAB objectives for each comment.");
  const comment=typeof row.comment==="string" && row.comment.trim();
  if (!comment || comment.length>1200 || /[\x00-\x08\x0b-\x1f\x7f]/.test(comment))
    throw invalid("Each cadet needs a written observation of up to 1,200 characters.");
  const issue=observationProblem(comment);
  if (issue) throw invalid(issue);
  return {personId:row.personId,objectives:codes,comment};
}

// Resolve the authenticated principal again inside the read batch or write guard.
// An administrator without a cadet profile can manage records but cannot sign feedback.
async function administratorContext(env,actor) {
  const sql=`SELECT t.term_id AS termId,t.label,sc.accepting_commands AS writable,d.person_id AS personId
    FROM principals adm CROSS JOIN terms t CROSS JOIN system_control sc
    LEFT JOIN directory_profiles d ON d.person_id=adm.person_id
      AND d.flight_path_status NOT IN ('Inactive','Dropped','Commissioned')
      AND EXISTS(SELECT 1 FROM memberships m WHERE m.person_id=d.person_id AND m.unit_id=d.flight_id AND m.active=1)
    WHERE adm.principal_id=? AND t.is_current=1 AND sc.singleton=1 AND sc.environment=? AND sc.generation=?
    AND ${wingPanelAdministratorSql("adm.principal_id")}`;
  const args=[actor,env.ENVIRONMENT,Number(env.GENERATION)];
  const term=await env.DB.prepare(sql).bind(...args).first();
  if (!term) throw denied();
  const guard={sql:sql+" AND t.term_id=? AND d.person_id IS ?",args:[...args,term.termId,term.personId]};
  return {me:{personId:term.personId || hash(actor)},term,guard,writable:!!term.writable,
    administrator:true,matrixWritable:!!term.writable,evaluations:true,lead:true,planner:true,commander:false,poc:false,canSign:!!term.personId};
}

async function personalContext(env,actor,workspace) {
  const db=env.DB, me=workspace.profile;
  if (!me || !workspace.linked || workspace.registration) throw denied();
  const pending=workspace.awaitingFlight===true && me.flightId===null;
  const sql=`SELECT t.term_id AS termId,t.label,d.version,d.role,d.as_year AS asYear,u.label AS flight,
    sc.accepting_commands AS writable,${reviewedAppointment} AS reviewed
    FROM principals p JOIN principal_accounts a USING(principal_id)
    JOIN directory_profiles d ON d.person_id=p.person_id AND lower(d.email)=a.email
    LEFT JOIN memberships m ON m.person_id=d.person_id AND m.unit_id=d.flight_id AND m.active=1
    LEFT JOIN organizational_units u ON u.unit_id=m.unit_id CROSS JOIN terms t CROSS JOIN system_control sc
    WHERE p.principal_id=? AND p.active=1 AND d.person_id=? AND d.flight_id IS ? AND a.email=?
    AND ${pending ? pendingFlightSql : "u.unit_id IS NOT NULL"}
    AND d.flight_path_status NOT IN ('Inactive','Dropped','Commissioned') AND t.is_current=1
    AND sc.singleton=1 AND sc.environment=? AND sc.generation=?`;
  const args=[actor,me.personId,me.flightId,me.email.toLowerCase(),env.ENVIRONMENT,Number(env.GENERATION)];
  const term=await db.prepare(sql).bind(...args).first();
  if (!term || term.version!==me.version) throw denied();
  const assigned=ids=>term.termId===env.OGV_TERM_ID &&
    (ids || "").split(",").some(id=>id.trim()===me.personId);
  // Only the accepted semester appointment (still held by this person)
  // or a current personal grant can open OGV records.
  const titles=term.reviewed ? term.role.split(";").map(title=>title.trim()) : [];
  const lead=assigned(env.OGV_PERSON_IDS) || titles.some(title=>/^(chief|deputy)( of|,)? operations group (evaluations|evaluator)$/i.test(title));
  const evaluations=lead;
  const planner=assigned(env.LLAB_PLANNER_PERSON_IDS) ||
    titles.some(title=>/^((chief|deputy)( of|,)? LLAB operations|LLAB operations advising team)$/i.test(title));
  const matrixWritable=!!term.writable && (evaluations || planner) && (pending || !!workspace.writable);
  // Attendance also gives deputies access. Feedback is restricted to the commander.
  const commander=!pending && !!workspace.flightCommander && !/deputy/i.test(term.role);
  const poc=!pending && POC.includes(term.asYear);
  const guard={sql:sql+" AND d.version=? AND t.term_id=? AND d.role IS ? AND ("+reviewedAppointment+")=?",
    args:[...args,term.version,term.termId,term.role,term.reviewed]};
  return {me,term,guard,matrixWritable,evaluations,writable:!pending && workspace.writable,lead,planner,commander,poc,canSign:lead && !pending};
}

async function context(env,actor,workspace) {
  const identity=workspace.administrator ? await administratorContext(env,actor) : await personalContext(env,actor,workspace);
  const {term,lead,evaluations,planner,poc,me,canSign}=identity, db=env.DB;
  const labs=evaluations || planner || poc ? (await db.prepare(`SELECT d.event_id AS eventId,e.label,d.training_week AS week,
    d.start_at AS startAt,d.version AS eventVersion,
    (SELECT json_object('version',p.version,'confirmed',p.confirmed,'evaluators',json(p.evaluators),'roles',json(p.roles),
      'groups',json(p.evaluation_groups),'opportunities',json(p.opportunities))
     FROM feedback_plans p WHERE p.term_id=d.term_id AND p.event_id=d.event_id ORDER BY p.version DESC LIMIT 1) AS plan
    ${currentLab} ORDER BY d.display_order,d.event_id`).bind(term.termId).all()).results.map(({plan,...lab})=>({
      ...lab,...(plan ? JSON.parse(plan) : {version:0,confirmed:0,evaluators:[],roles:{},groups:[],opportunities:suggestedPlan(term,lab)}),
    })).map(lab=>({...lab,canSubmit:canSign || (poc && lab.evaluators.includes(me.personId))}))
    .filter(lab=>evaluations || planner || lab.canSubmit) : [];
  const destination=lead || labs.some(l=>l.canSubmit) ? await db.prepare(
    "SELECT folder_id AS folder,version,verified FROM feedback_archive_settings WHERE term_id=? ORDER BY version DESC LIMIT 1"
  ).bind(term.termId).first() : null;
  return {db,actor,...identity,labs,
    destination:destination ?? {version:0,folder:"",verified:0}};
}

// Folder verification requires both reviewed appointments. Never carry
// over a previous reader list or infer officers from Directory titles alone.
async function archiveEnvironment(env,termId) {
  if (env.OGV_TERM_ID===termId) return env;
  const {results}=await env.DB.prepare(`SELECT d.person_id AS id,d.role
    FROM term_transitions t JOIN transition_people_history h USING(transition_id)
    JOIN directory_profiles d ON d.person_id=h.person_id
    WHERE t.target_term_id=? AND t.kind='semester' AND t.state IN ('publishing','complete')
    AND d.flight_path_status NOT IN ('Inactive','Dropped','Commissioned')
    AND d.role=json_extract(h.after_json,'$.role')
    AND NOT EXISTS(SELECT 1 FROM json_each(t.plan_json,'$.excludedPersonIds') WHERE value=d.person_id)
    AND NOT EXISTS(SELECT 1 FROM leadership_contacts c WHERE c.person_id=d.person_id AND c.active=0)`)
    .bind(termId).all();
  const readers=["chief","deputy"].map(role=>{
    const title=new RegExp("^"+role+"(?: of|,)? operations group (?:evaluations|evaluator)$","i");
    const matches=results.filter(p=>p.role?.split(";").some(t=>title.test(t.trim())));
    return matches.length===1 ? matches[0].id : null;
  });
  return {...env,OGV_PERSON_IDS:readers.every(Boolean) && new Set(readers).size===2 ? readers.join(",") : ""};
}

async function saveFolder(ctx,env,body,send) {
  const {db,term,actor,destination}=ctx;
  if (!ctx.lead) throw denied();
  if (body.version!==destination.version) throw changed();
  const link=typeof body.link==="string" && body.link.length<=2048 ? body.link.trim() : "";
  let folder=/^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([\w-]{10,180})\/?(?:[?#].*)?$/.exec(link)?.[1];
  const archiveEnv=await archiveEnvironment(env,term.termId);
  const verified=canArchive(archiveEnv);
  if (body.create===true) {
    if (destination.verified || link) throw changed();
    if (!verified || archiveEnv.OGV_PERSON_IDS.split(",").length!==2)
      throw invalid("Check the Drive connection and both OGV appointments.");
    const check=async()=>{
      if (ctx.view) await ctx.view.check();
      if (!(await db.prepare(ctx.guard.sql+" AND sc.accepting_commands=1").bind(...ctx.guard.args).first()) ||
          (await archiveEnvironment(env,term.termId)).OGV_PERSON_IDS!==archiveEnv.OGV_PERSON_IDS) throw changed();
    };
    await check();
    try {
      folder=(await openArchive(archiveEnv,null,send,{
        key:hash(JSON.stringify([env.ENVIRONMENT,term.termId])),label:term.label,check,
      })).folder;
    } catch (error) {
      if (error.status===409) throw error;
      throw invalid("SHAMROCK could not verify the private folder. Check the Drive connection and both OGV accounts.");
    }
    await check();
  } else if (!folder) throw invalid("Paste a Google Drive folder link.");
  else if (verified) {
    try { await openArchive(archiveEnv,folder,send); }
    catch { throw invalid("Use a private folder created by SHAMROCK with only the OGV chief and deputy as viewers."); }
  } else if (destination.verified) {
    throw invalid("Reconnect the SHAMROCK Drive account before changing folders.");
  }
  await commit(ctx,null,"COALESCE((SELECT MAX(version) FROM feedback_archive_settings WHERE term_id=?),0)=?",
    [term.termId,destination.version],[db.prepare("INSERT INTO feedback_archive_settings VALUES(?,?,?,?,?,?)")
      .bind(term.termId,destination.version+1,actor,ctx.now,folder,Number(verified))]);
  return {verified};
}

function assignedGroup(lab,me) {
  return lab.canSubmit && lab.groups.find(group=>group.evaluators.includes(me.personId));
}

async function board({db,actor,me,lead,evaluations,matrixWritable,planner,commander,labs,term,guard,writable,destination,administrator=false,view}, env) {
  const evaluator=labs.some(l=>l.canSubmit);
  const query=[db.prepare(guard.sql).bind(...guard.args)];
  const roster=evaluations || planner || evaluator || commander;
  const visible=[];
  const args=[];
  if (commander) {visible.push("d.flight_id=?");args.push(me.flightId);}
  if (planner) {
    visible.push("d.as_year IN (SELECT value FROM json_each(?))");
    args.push(JSON.stringify(POC));
  }
  const limited=!evaluations && !evaluator;
  if (roster) query.push(db.prepare(`SELECT d.person_id AS personId,d.first_name AS firstName,d.last_name AS lastName,
    d.as_year AS asYear,d.flight_id AS flightId,u.label AS flight ${evaluations || planner ? planningRoster : activeRoster}
    ${limited ? "AND ("+visible.join(" OR ")+")" : ""} ORDER BY d.last_name,d.first_name,d.person_id`)
    .bind(...(limited ? args : [])));
  const own="f.person_id=?";
  const flight=`f.person_id IN (SELECT d.person_id ${activeRoster} AND d.flight_id=?)`;
  const scope=lead ? "1" : commander ? "("+own+" OR "+flight+")" : own;
  query.push(db.prepare(`SELECT f.entry_id AS entryId,f.person_id AS personId,f.objectives,f.comment,
    s.event_id AS eventId,e.label,d.training_week AS week,d.start_at AS startAt,s.submitted_at AS submittedAt,
    trim(author.first_name||' '||author.last_name) AS evaluator
    ${lead ? `,f.version,${administrator ? "" : "ph.drive_id AS driveId,"}
       recipient.last_name||', '||recipient.first_name AS recipient` : ""}
    FROM feedback_entries f JOIN feedback_submissions s USING(submission_id)
    JOIN events e ON e.event_id=s.event_id JOIN event_details d ON d.event_id=e.event_id AND d.term_id=s.term_id
    JOIN principals p ON p.principal_id=s.actor_id LEFT JOIN directory_profiles author ON author.person_id=p.person_id
    ${lead && !administrator ? "LEFT JOIN feedback_photos ph ON ph.photo_id=f.photo_id" : ""}
    ${lead ? "LEFT JOIN directory_profiles recipient ON recipient.person_id=f.person_id" : ""}
    WHERE s.term_id=? AND f.withdrawn=0 AND ${scope}
    ORDER BY d.display_order DESC,s.submitted_at DESC,f.entry_id`).bind(term.termId,
      ...(lead ? [] : commander ? [me.personId,me.flightId] : [me.personId])));
  const results=await db.batch(query);
  if (!results[0].results.length) throw denied();
  const people=roster ? results[1].results.map(p=>({...p,eligible:(evaluations || planner) && POC.includes(p.asYear)})) : [];
  const active=new Set(people.filter(p=>p.flightId).map(p=>p.personId));
  // Scope keys only to grants resolved by this read, never caller-supplied IDs.
  const assigned=labs.filter(l=>l.canSubmit);
  const drafts=new Map();
  if (assigned.length && env.PANEL_DB?.feedbackDraftKeys) {
    const scopes=assigned.map(l=>hash(JSON.stringify([actor,me.personId,term.termId,l.eventId,...(view ? [view.delegation.entry] : [])])));
    const keys=await env.PANEL_DB.feedbackDraftKeys(scopes).catch(()=>[]);
    assigned.forEach((lab,i)=>{
      if (keys[i]) drafts.set(lab.eventId,{scope:scopes[i],key:keys[i]});
    });
  }
  const archiveEnv=(lead || evaluator) && await archiveEnvironment(env,term.termId);
  const connected=!!archiveEnv && canArchive(archiveEnv);
  if (view) await view.check();
  return {
    me:me.personId,administrator,term:{termId:term.termId,label:term.label},lead,evaluations,matrixWritable,planner,writable,
    flight:commander ? {id:me.flightId,label:term.flight} : null,
    labs:labs.map(plan=>{
      const {evaluators,roles,groups,opportunities,...lab}=plan;
      const group=assignedGroup(plan,me);
      const visible=evaluations ? plan : planner ? {...lab,roles,evaluators,opportunities} :
        {...lab,codes:lab.canSubmit ? Object.keys(opportunities) : []};
      return {...visible,...(drafts.has(lab.eventId) ? {draft:drafts.get(lab.eventId)} : {}),
        ...(group ? {myGroup:{label:group.label,cadets:group.cadets.filter(id=>active.has(id))}} : {})};
    }),
    people,scan:evaluator && canScan(env),archive:evaluator && connected && !!destination.verified,
    ...(lead ? {destination:{...destination,verified:!!destination.verified,connected,
      canCreate:connected && !destination.verified && archiveEnv.OGV_PERSON_IDS.split(",").length===2,
      account:env.OGV_DRIVE_ACCOUNT || ""}} : {}),
    entries:results.at(-1).results.map(row=>({...row,objectives:JSON.parse(row.objectives)})),
  };
}

// A single D1 batch checks the same live account, semester, write gate, event
// and assignment version that authorized the operation before writing any rows.
async function commit(ctx, lab, test, args, statements) {
  const {db,guard,term}=ctx;
  const id="feedback-"+crypto.randomUUID();
  let condition=`EXISTS(SELECT 1 FROM authorized)
    AND EXISTS(SELECT 1 FROM adapter_sources WHERE active=1 AND source_kind=? AND resource_key=?)`;
  const values=[...ctx.source];
  const delegated=[];
  if (ctx.view) {
    const {guard:binding,delegation:{actor,entry,person}}=ctx.view;
    const operation="feedback."+ctx.action;
    const evidence=JSON.stringify({entryAuditId:entry,personId:person,termId:term.termId,eventId:lab?.eventId});
    delegated.push(
      db.prepare(`WITH selection AS (${binding.sql})
        INSERT INTO command_assertions SELECT ?,binding IS ? FROM selection`)
        .bind(...binding.values,id+"-view",binding.expected),
      db.prepare("DELETE FROM command_assertions WHERE command_id=?").bind(id+"-view"),
      db.prepare("INSERT INTO command_registry VALUES(?,'admin')").bind(id),
      db.prepare("INSERT INTO admin_commands VALUES(?,?,?,?,?,'view-as','[]',?,?,?,1,?,?)")
        .bind(id,hash(evidence),actor,operation,person,...ctx.source,id,ctx.now,evidence),
      db.prepare("INSERT INTO admin_audit_events(command_id,actor_id,actor_evidence,operation,target_id,accepted_at,before_json,after_json) VALUES(?,?,'view-as',?,?,?,'{}',?)")
        .bind(id,actor,operation,person,ctx.now,evidence));
  }
  if (lab) {
    condition+=` AND EXISTS(SELECT 1 ${currentLab} AND d.event_id=? AND d.version=?) AND (${latestPlan})=?`;
    values.push(term.termId,lab.eventId,lab.eventVersion,term.termId,lab.eventId,lab.version);
  }
  try {
    await db.batch([
      // Separate the roster and authority assertions to stay under D1's
      // expression limit. Either failure rolls back the entire batch.
      db.prepare(`WITH authorized AS (${guard.sql} AND sc.accepting_commands=1)
        INSERT INTO command_assertions VALUES(?,(${condition}))`)
        .bind(...guard.args,id,...values),
      db.prepare(`INSERT INTO command_assertions VALUES(?,(${test}))`).bind(id+"-check",...args),
      ...delegated,...statements,db.prepare("DELETE FROM command_assertions WHERE command_id IN (?,?)").bind(id,id+"-check"),
    ]);
  } catch (error) {
    if (/constraint|unique/i.test(error.message)) throw changed();
    throw error;
  }
}

const validRecipients=`(SELECT COUNT(*) ${activeRoster} AND d.person_id IN (SELECT value FROM json_each(?)))=?`;
const recipients=ids=>[JSON.stringify([...ids]),ids.size];

function groupMembers(groups) {
  if (!Array.isArray(groups)) throw invalid("Check the list of evaluation groups.");
  const names=new Set(), evaluators=new Set(), cadets=new Set();
  for (const group of groups) {
    if (!group || typeof group.label!=="string" || !group.label || group.label.length>48 ||
        group.label.trim()!==group.label || /[\x00-\x1f\x7f]/.test(group.label) || names.has(group.label.toLowerCase()))
      throw invalid("Give each group a different name of up to 48 characters.");
    names.add(group.label.toLowerCase());
    if (!Array.isArray(group.evaluators) || !Array.isArray(group.cadets) ||
        Object.keys(group).some(key=>!["label","cadets","evaluators"].includes(key)))
      throw invalid("Check the evaluators and cadets in each group.");
    for (const [ids,members] of [[group.evaluators,evaluators],[group.cadets,cadets]]) {
      for (const id of ids) {
        if (typeof id!=="string" || !id || id.length>128) throw invalid("Select a current roster member.");
        if (members.has(id)) throw invalid("Assign each person to only one group per LLAB.");
        members.add(id);
      }
    }
  }
  return {evaluators,cadets};
}

async function plan(ctx,lab,body) {
  const {db,term,actor}=ctx;
  // Each editor owns only its fields. The shared revision protects against
  // concurrent changes to the other offices' assignments and debriefs.
  const staffing=body.kind==="staffing", grouping=body.kind==="groups";
  if (grouping) {
    if (!ctx.evaluations || Object.keys(body).some(key=>!["kind","termId","personIdForSession","eventId","eventVersion","version","groups"].includes(key)))
      throw denied();
  } else if ("groups" in body) throw denied();
  else if (staffing) {
    if ((!ctx.planner && !ctx.evaluations) || (!ctx.planner && "roles" in body) ||
        (!ctx.evaluations && "evaluators" in body) || "opportunities" in body) throw denied();
    if (!("roles" in body || "evaluators" in body)) throw invalid("Choose an assignment.");
  } else if (!ctx.evaluations || "roles" in body || "evaluators" in body) throw denied();
  const opportunities=body.kind==="plan" ? body.opportunities : lab.opportunities;
  validatePlan(opportunities);
  const members=grouping ? groupMembers(body.groups) : null;
  // A group may grant evaluator access. Only Staffing may revoke it.
  const ids=grouping ? [...new Set([...lab.evaluators,...members.evaluators])] :
    "evaluators" in body ? body.evaluators : lab.evaluators;
  const roles="roles" in body ? body.roles : lab.roles;
  if (!Array.isArray(ids) || ids.length>100 || ids.some(id=>typeof id!=="string" || !id) || new Set(ids).size!==ids.length)
    throw invalid("Check the evaluator list.");
  if (!roles || typeof roles!=="object" || Array.isArray(roles) || Object.keys(roles).length>200)
    throw invalid("Check the LLAB roles.");
  let pocic=false;
  for (const [id,label] of Object.entries(roles)) {
    if (!id || typeof label!=="string" || !label.trim() || label!==label.trim() || label.length>48 ||
        /[\x00-\x1f\x7f]/.test(label) || /^(eval(?:uator)?s?)$/i.test(label) || (/^pocic$/i.test(label) && label!=="POCIC"))
      throw invalid("Check the role name. Use the dedicated POCIC and Evaluator choices.");
    if (ids.includes(id)) throw invalid("A POC cadet cannot evaluate and hold another role at the same LLAB.");
    if (label==="POCIC" && pocic) throw invalid("Choose one POCIC per LLAB.");
    if (label==="POCIC") pocic=true;
  }
  let groups=grouping ? body.groups : lab.groups;
  if ("evaluators" in body)
    groups=groups.map(g=>({...g,evaluators:g.evaluators.filter(id=>ids.includes(id))}));
  if (groups.some(g=>g.cadets.some(id=>ids.includes(id))))
    throw invalid("An evaluator cannot be a cadet in an evaluation group at the same LLAB.");

  // Revalidate everyone in the edited assignment, including retained group
  // members. Retired assignees on the other side cannot block a removal.
  const edited=grouping ? [...members.evaluators] :
    [...("roles" in body ? Object.keys(roles) : []),...("evaluators" in body ? ids : [])];
  const test=`(SELECT COUNT(*) ${planningRoster} AND d.person_id IN (SELECT value FROM json_each(?))
    AND d.as_year IN (SELECT value FROM json_each(?)))=?`;
  const args=[JSON.stringify(edited),JSON.stringify(POC),edited.length];
  if (grouping) args.push(...recipients(members.cadets));
  await commit(ctx,lab,grouping ? test+` AND (SELECT COUNT(*) ${planningRoster} AND d.person_id IN (SELECT value FROM json_each(?)))=?` : test,args,[
    db.prepare(`INSERT INTO feedback_plans(term_id,event_id,version,actor_id,recorded_at,evaluators,opportunities,roles,confirmed,evaluation_groups)
      VALUES(?,?,?,?,?,?,?,?,?,?)`)
      .bind(term.termId,lab.eventId,lab.version+1,actor,ctx.now,JSON.stringify(ids),JSON.stringify(opportunities),
        JSON.stringify(roles),body.kind==="plan" ? 1 : lab.confirmed,JSON.stringify(groups)),
  ]);
  return {saved:true};
}

async function archive(ctx,lab,bytes,env,send) {
  imageType(bytes);
  const {db,actor,term}=ctx;
  const digest=hash(bytes);
  const args=[term.termId,lab.eventId,digest];
  let photo=await db.prepare(`SELECT photo_id AS photoId,drive_id AS driveId,archived_at AS archived,actor_id AS actor
    FROM feedback_photos WHERE term_id=? AND event_id=? AND digest=?`).bind(...args).first();
  if (photo && photo.actor!==actor) throw invalid("This sheet was already uploaded for this LLAB.");
  if (photo?.archived) return {photoId:photo.photoId};
  if (!ctx.destination.verified) throw changed();
  const drive=await openArchive(await archiveEnvironment(env,term.termId),ctx.destination.folder,send);
  if (!photo) {
    photo={photoId:crypto.randomUUID(),driveId:await drive.allocate()};
    await commit(ctx,lab,`(SELECT COUNT(*) FROM feedback_photos WHERE actor_id=? AND term_id=? AND event_id=?)<30`,
      [actor,term.termId,lab.eventId],[db.prepare("INSERT INTO feedback_photos VALUES(?,?,?,?,?,?,?,NULL)")
        .bind(photo.photoId,term.termId,lab.eventId,actor,digest,photo.driveId,ctx.now)]);
  }
  await drive.upload(photo.driveId,photo.photoId,bytes,digest);
  await commit(ctx,lab,"1",[],[db.prepare("UPDATE feedback_photos SET archived_at=? WHERE photo_id=?").bind(ctx.now,photo.photoId)]);
  return {photoId:photo.photoId};
}

async function publish(ctx,lab,body) {
  const {db,term,actor}=ctx;
  if (body.reviewed!==true || !uuid(body.id) || !Array.isArray(body.rows) || !body.rows.length || body.rows.length>maxEntries)
    throw invalid("Review each recipient and comment before publishing.");
  const rows=body.rows.map(r=>{
    const entry=entryFields(r,lab.opportunities);
    if (r.photoId!=null && !uuid(r.photoId)) throw invalid("Check the attached sheets.");
    if (r.fromGroup!==undefined && (r.fromGroup!==true || r.photoId!=null)) throw invalid("Check the group feedback.");
    return {...entry,photoId:r.photoId ?? null,...(r.fromGroup ? {fromGroup:true} : {})};
  });
  const photos=new Set(rows.map(r=>r.photoId).filter(Boolean));
  if (photos.size>maxPhotos) throw invalid("Use up to ten sheets per submission.");
  const digest=hash(JSON.stringify([actor,term.termId,lab.eventId,rows]));
  const receipt=await db.prepare("SELECT digest FROM feedback_submissions WHERE submission_id=?").bind(body.id).first();
  if (receipt && receipt.digest!==digest) throw changed();
  if (!receipt) {
    // A debrief can advance the plan version without changing this evaluator's group.
    // Check the latest members and let commit guard that revision through the write.
    const members=new Set(assignedGroup(lab,ctx.me)?.cadets);
    if (rows.some(r=>r.fromGroup && !members.has(r.personId))) throw changed();
    const archiveGuard=body.transcribedOnly ? " AND NOT EXISTS(SELECT 1 FROM feedback_archive_settings WHERE term_id=? AND verified=1)" : "";
    const test=validRecipients+archiveGuard+` AND (SELECT COUNT(*) FROM feedback_photos ph WHERE ph.photo_id IN (SELECT value FROM json_each(?))
      AND ph.term_id=? AND ph.event_id=? AND ph.actor_id=? AND ph.archived_at IS NOT NULL
      AND NOT EXISTS(SELECT 1 FROM feedback_entries f WHERE f.photo_id=ph.photo_id))=?`;
    await commit(ctx,lab,test,[...recipients(new Set(rows.map(r=>r.personId))),...(body.transcribedOnly ? [term.termId] : []),JSON.stringify([...photos]),
      term.termId,lab.eventId,actor,photos.size],[
      db.prepare("INSERT INTO feedback_submissions VALUES(?,?,?,?,?,?)").bind(body.id,term.termId,lab.eventId,actor,ctx.now,digest),
      db.prepare(`INSERT INTO feedback_entries SELECT json_extract(value,'$.id'),?,json_extract(value,'$.photoId'),
        json_extract(value,'$.personId'),json_extract(value,'$.objectives'),json_extract(value,'$.comment'),1,0 FROM json_each(?)`)
        .bind(body.id,JSON.stringify(rows.map(r=>({...r,id:crypto.randomUUID()})))),
    ]);
  }
  return {published:rows.length};
}

async function correct(ctx,body) {
  const {db,term,actor}=ctx;
  if (!uuid(body.entryId) || !Number.isSafeInteger(body.version)) throw changed();
  const withdraw=body.kind==="withdraw";
  const current=await db.prepare(`SELECT f.person_id AS personId,f.objectives,f.comment
    FROM feedback_entries f JOIN feedback_submissions s USING(submission_id)
    WHERE f.entry_id=? AND f.version=? AND s.term_id=? AND f.withdrawn=0`).bind(body.entryId,body.version,term.termId).first();
  if (!current) throw changed();
  const next=withdraw ? null : entryFields(body,null);
  const check="EXISTS(SELECT 1 FROM feedback_entries WHERE entry_id=? AND version=? AND withdrawn=0)";
  await commit(ctx,null,check+(withdraw ? "" : " AND "+validRecipients),
    [body.entryId,body.version,...(withdraw ? [] : recipients(new Set([next.personId])))],[
      db.prepare("INSERT INTO feedback_corrections VALUES(?,?,?,?,?,?,?,?)").bind(body.entryId,body.version,
        actor,ctx.now,current.personId,current.objectives,current.comment,body.kind),
      db.prepare(`UPDATE feedback_entries SET version=version+1,person_id=?,objectives=?,comment=?,withdrawn=? WHERE entry_id=?`)
        .bind(next?.personId ?? current.personId,next ? JSON.stringify(next.objectives) : current.objectives,
          next?.comment ?? current.comment,withdraw ? 1 : 0,body.entryId),
    ]);
  return {saved:true};
}

export async function feedback(env, actor, workspace, body, bytes, send, view) {
  const ctx=await context(env,actor,workspace);
  if (view) {
    if (workspace.administrator || view.delegation.person!==ctx.me.personId || view.user.principal_id!==actor) throw denied();
    ctx.view=view;
    ctx.action=body?.kind;
  }
  if (body===undefined) return board(ctx,env);
  const matrix=["plan","staffing","groups"].includes(body?.kind);
  if (!ctx.writable && !((matrix || body?.kind==="folder" && ctx.lead) && ctx.matrixWritable))
    throw new PanelError("WRITES_PAUSED","Submissions are paused.",409);
  if (body?.termId!==ctx.term.termId || body?.personIdForSession!==ctx.me.personId) throw changed();
  ctx.now=new Date().toISOString();
  ctx.source=env.ENVIRONMENT==="production" ? ["web","shamrock-web"] : ["test","admin-staging-web"];
  if (body.kind==="folder") return saveFolder(ctx,env,body,send);
  if (ctx.lead && ["correct","withdraw"].includes(body.kind)) return correct(ctx,body);
  const lab=ctx.labs.find(l=>l.eventId===body.eventId);
  if (!lab) throw denied();
  if (lab.eventVersion!==body.eventVersion || !Number.isSafeInteger(body.version) ||
      body.version<0 || body.version>lab.version) throw changed();
  if (matrix) {
    if (lab.version!==body.version) throw changed();
    return plan(ctx,lab,body);
  }
  // Staffing and debriefs can change during a scan. Recheck today's grant
  // and validate all submitted TOs against the latest plan before commit.
  if (!lab.canSubmit) throw denied();
  if (!Object.keys(lab.opportunities).length) throw invalid("Ask OGV to add the LLAB objectives first.");
  if (body.kind==="scan" || body.kind==="archive") {
    await commit(ctx,lab,"1",[],[]);
    if (body.kind==="scan") return transcribe(env,bytes,Object.keys(lab.opportunities),send);
    return archive(ctx,lab,bytes,env,send);
  }
  if (body.kind==="publish") return publish(ctx,lab,body);
  throw denied();
}
