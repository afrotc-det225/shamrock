import {PanelError} from "./errors.mjs";
import {levels,maxEntries,maxPhotos,objectives,observationProblem} from "./training-objectives.mjs";

const invalid=message=>new PanelError("INVALID_FEEDBACK",message);
export const uuid=value=>typeof value==="string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value);

export function entryFields(row, planned) {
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

// Shared by the Worker and the in-memory practice session. Authorization,
// current membership, photo ownership and the write transaction stay server-side.
export function reviewedRows(body,lab) {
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
  return {rows,photos};
}

function validatePlan(plan) {
  if (!plan || typeof plan!=="object" || Array.isArray(plan)) throw invalid("Review the LLAB objectives.");
  for (const [code,cells] of Object.entries(plan)) {
    if (!Object.hasOwn(objectives,code) || !cells || typeof cells!=="object" || Array.isArray(cells) ||
        !Object.keys(cells).length || Object.entries(cells).some(([key,value])=>
          !levels.includes(key) || !["planned","yes","no"].includes(value))) throw invalid("Review each TO and cadet classification.");
  }
}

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

export function reviewedPlan(lab,body) {
  const grouping=body.kind==="groups";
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
  return {opportunities,members,evaluators:ids,roles,groups};
}
