import {transitionArchive,transitionCommand} from "../../../.build/v3/apps/worker/src/transitions.js";
import {semesterPublisher} from "../../../.build/v3/apps/worker/src/permissions.js";
import {hash} from "./semester-work.mjs";
import {verifiedActor,activeRoster,checkMoves,publishFlights,flightAccess,forbidden,stale} from "./active-flights.mjs";
import {PanelError} from "../errors.mjs";
import {workspaceViewIdentity} from "../../../.build/v3/apps/worker/src/panel-view-as.js";

async function preparation(db) {
  const row=await db.prepare(`SELECT transition_id AS transitionId,version,state,plan_hash AS planHash,plan_json AS plan,
    (base_operations_revision<>(SELECT COALESCE(MAX(audit_id),0) FROM audit_events)
      OR EXISTS(SELECT 1 FROM admin_audit_events WHERE audit_id>t.base_administration_revision AND operation NOT LIKE 'transition.%')) AS outdated
    FROM term_transitions t JOIN terms ON source_term_id=term_id AND is_current=1
    WHERE state IN ('proposed','archiving','ready') AND json_extract(plan_json,'$.kind')='semester'`).first();
  if(!row) return null;
  const {plan,...status}=row;
  const {targetTerm,schedule,organization,people}=JSON.parse(plan);
  return {...status,target:targetTerm.label,schedule,positions:organization?.positions?.length||0,
    appointments:people.filter(p=>p.role).length};
}
function envelope(env,actor,operation,payload) {
  const commandId=crypto.randomUUID();
  return {contractVersion:1,environment:env.ENVIRONMENT,generation:Number(env.GENERATION),commandId,
    actor:operation==="flights.publish"?actor:{principalId:actor.principalId,evidence:"authenticated-confirmation"},
    source:{kind:"web",resourceKey:"shamrock-web",submissionId:commandId,revision:1},operation,payload};
}

// Only server-derived actors and normalized, term-bound edits reach private storage.
export async function semesterPanel(env,user,store,open,body,{preview,accessOnly=false}={}) {
  if(preview && (preview.status!=="ready" || env.VIEW_AS_ENABLED!=="1" ||
    (body && !["save","publish"].includes(body.action)))) forbidden();
  const view=preview && await workspaceViewIdentity(env,user.principal_id,preview.person_id,preview.entry_audit_id);
  const actor=await verifiedActor(env,view ? view.user : user);
  if(accessOnly) return {allowed:!!actor};
  if(!actor) {
    if(body || open) forbidden();
    return {allowed:false};
  }
  const term=await env.DB.prepare("SELECT term_id AS termId,label FROM terms WHERE is_current=1").first();
  if(!term || (body && body.termId!==term.termId)) stale();
  const {termId}=term;
  const {job,draft}=await store({op:"read",termId});
  const plan=actor.admin && !view ? await preparation(env.DB) : null;
  if (view) {
    if (actor.admin) forbidden();
    actor.delegation=view.delegation;
    await view.check();
  }
  const status={allowed:true,admin:actor.admin,term,plan,job,revision:draft.revision,
    ...(view ? {entryAuditId:view.delegation.entry} : {})};
  if(!body && !open) return status;
  if(body && draft.revision!==body.revision) stale();
  let command;
  if(body?.action==="activate") {
    if(!actor.admin) forbidden();
    if(!plan || plan.outdated || plan.transitionId!==body.transitionId || plan.planHash!==body.planHash || plan.version!==body.version) stale();
    command=envelope(env,actor,"transition.accept",{transitionId:plan.transitionId,
      expectedVersion:plan.version+(plan.state==="ready"?0:1),planHash:plan.planHash});
  } else {
    const roster=await activeRoster(env,termId);
    if(!body) {
      const moves=draft.moves.filter(m=>roster.snapshot.people.some(p=>p.active && p.personId===m.personId && p.version===m.version)
        && !roster.leaders.has(m.personId) && (!m.flightId || roster.allowed.includes(m.flightId)));
      if(view) await view.check();
      return {...status,basis:roster.basis,snapshot:roster.snapshot,flightPlan:roster.plan,moves,skipped:draft.moves.length-moves.length};
    }
    const moves=checkMoves(roster,body.basis,body.moves);
    if(view) await view.check();
    if(body.action==="save") {
      const saved=await store({op:"draft",termId,revision:body.revision,moves,delegation:view?.delegation});
      if(!saved) stale();
      return {revision:saved.revision};
    }
    if(body.action!=="publish" || !moves.length) stale();
    command=envelope(env,actor,"flights.publish",{termId,basis:body.basis,moves});
  }
  if(!await store({op:"queue",command,termId,revision:draft.revision}))
    throw new PanelError("SEMESTER_BUSY","Another change is in progress. Refresh before trying again.",409);
  return {queued:true};
}

async function backup(env,store,command,plan) {
  const identity={environment:env.ENVIRONMENT,generation:Number(env.GENERATION),principalId:command.actor.principalId,
    workerId:"semester-backup",transitionId:plan.transitionId};
  const claim=await transitionArchive(env,"claim",identity,true);
  const {snapshotTransport:descriptor,descriptorHash,claimToken}=claim;
  if(!descriptor || claim.planHash!==plan.planHash) stale();
  for(let start=0;start<descriptor.pages.length;start+=8) {
    const {results}=await env.DB.prepare(`SELECT page_json FROM transition_snapshot_pages p
      JOIN transition_snapshot_bindings b ON b.preparation_command_id=p.command_id
      WHERE b.transition_id=? AND b.descriptor_hash=? AND p.sequence>=? ORDER BY p.sequence LIMIT 8`)
      .bind(plan.transitionId,descriptorHash,start).all();
    await store({op:"backup",descriptorHash,descriptor,start,pages:results.map(r=>r.page_json)});
  }
  const proof=await store({op:"backup",descriptorHash});
  await transitionArchive(env,"ack",{...identity,claimToken,proof},true);
}

async function receipt(db,id) {
  return db.prepare(`SELECT payload_hash AS digest,
    (SELECT COUNT(*) FROM admin_effects WHERE command_id=a.command_id AND kind IN ('forms.refresh','frontend.refresh') AND state='done')=2
    AND EXISTS(SELECT 1 FROM permission_refresh_jobs WHERE command_id=a.command_id AND state='done') AS published
    FROM admin_commands a WHERE command_id=?`).bind(id).first();
}

// Called only by the signed, registered Google publisher. It receives no roster,
// plan contents or raw command. A pending proposal alone never schedules a switch.
export async function semesterTick(env,store,input) {
  const request=await semesterPublisher(env,input);
  const job=await store({op:"poll"});
  if(!job) return {state:"idle"};
  const {command,state,termId}=job, {commandId:id,payload}=command;
  const activation=command.operation==="transition.accept";
  const digest=hash(JSON.stringify(command));
  const advance=async next=>store({op:"advance",id,from:state,state:next});
  if(request.commandId!==undefined && (request.commandId!==id || request.payloadSha256!==digest)) return {state:"changed"};
  const known=await receipt(env.DB,id);
  if(known) {
    if(known.digest!==digest) stale();
    if(!known.published) {
      if(state!=="publishing") await advance("publishing");
      return {state:"publishing"};
    }
    if(activation) {
      const completion={...command,commandId:id+".complete",operation:"transition.complete",
        source:{...command.source,submissionId:id+".complete"},payload:{...payload,expectedVersion:payload.expectedVersion+1}};
      await transitionCommand(env,completion,true);
    }
    await advance("done");
    return {state:"done"};
  }
  try {
    const actor=activation ? {admin:true,principalId:command.actor.principalId} : command.actor;
    const access=flightAccess(env,actor);
    if(!(await env.DB.prepare("SELECT ("+access.sql+") AS allowed").bind(...access.values).first())?.allowed) forbidden();
    if(activation) {
      const plan=await preparation(env.DB);
      if(!plan || plan.outdated || plan.planHash!==payload.planHash || plan.transitionId!==payload.transitionId ||
        plan.version+(plan.state==="ready"?0:1)!==payload.expectedVersion) stale();
      if(plan.state!=="ready") {
        if(request.commandId) stale();
        await backup(env,store,command,plan);
      }
    } else {
      const roster=await activeRoster(env,termId);
      checkMoves(roster,payload.basis,payload.moves);
    }
    if(!request.commandId) {
      if(state==="access" && Date.now()-job.updated>600000) stale();
      if(state!=="access") await advance("access");
      return {state:"fence",commandId:id,payloadSha256:digest};
    }
    if(state!=="access") stale();
    if(activation) await transitionCommand(env,command,true);
    else await publishFlights(env,command,digest);
    await advance("publishing");
    return {state:"publishing"};
  } catch(error) {
    // An ambiguous write must be reconciled by ID before allowing another review.
    if(await receipt(env.DB,id)) return {state:"publishing"};
    if(![400,403,409].includes(error.status) && !String(error.message).includes("CHECK constraint failed")
      && Date.now()-job.updated<600000) throw error;
    await advance("failed");
    return {state:"failed"};
  }
}
