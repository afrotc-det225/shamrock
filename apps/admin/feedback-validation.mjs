import {PanelError} from "./errors.mjs";
import {maxEntries,maxPhotos,objectives,observationProblem} from "./training-objectives.mjs";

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
