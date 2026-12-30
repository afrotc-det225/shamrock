import {parseDelimited} from "../../../packages/domain/src/delimited-text.mjs";

import {normalizePositionTitle as titleKey} from "./wing-organization.js";
const headerKey = value=>titleKey(value).replaceAll(" ","");

export function prepareJobImport(text, tsv, existing, current, rootId, newId) {
  const [headers,...rows]=parseDelimited(text,tsv ? "\t" : ",").filter(row=>row.some(cell=>cell.trim()));
  const find=(...names)=>headers?.findIndex(cell=>names.includes(headerKey(cell))) ?? -1;
  const titleColumn=find("title","position","job","appointment","role","dutytitle","positiontitle");
  const codeColumn=find("officesymbol","symbol","officecode");
  const parentColumn=find("reportsto","supervisor","parentposition");
  if (titleColumn<0 || codeColumn<0 || !rows.length || rows.length>160)
    throw Error("Include Duty title and Office symbol columns, with up to 160 positions.");
  const known=new Map();
  for (const job of existing.filter(job=>job.editable)) {
    // A renamed Flight or Squadron still has its permanent Directory title.
    const labels=[job.title,job.display,...(job.aliases || [])].filter(Boolean);
    for (const key of new Set(labels.map(titleKey))) {
      known.set(key,known.has(key) ? null : job);
    }
  }
  const planned=new Map(), plannedIds=new Set();
  const next=new Map(current.map(position=>[position.id,position]));
  for (const [i,row] of rows.entries()) {
    const title=row[titleColumn]?.trim(), code=row[codeColumn]?.trim() ?? "";
    const key=titleKey(title || "");
    if (!key || title.length>120 || title.includes(";") || code.length>64 || row.length!==headers.length ||
        /[\x00-\x1f\x7f]/.test(title+code) || planned.has(key) || known.get(key)===null)
      throw Error(`Check the title, office symbol and columns on data row ${i+1}. Each position needs a distinct title.`);
    const id=known.get(key)?.id || newId();
    if (plannedIds.has(id)) throw Error(`Data row ${i+1} repeats an earlier position under another name.`);
    plannedIds.add(id);
    planned.set(key,{id,title,code,parent:row[parentColumn]?.trim(),row:i+1});
  }
  for (const job of planned.values()) {
    const isCustom=job.id.startsWith("job:");
    const parent=job.parent && (planned.get(titleKey(job.parent)) || known.get(titleKey(job.parent)));
    if (job.parent && (!parent || parent.id.endsWith(":deputy")))
      throw Error(`On data row ${job.row}, choose a reporting position that exists in the chart or the file.`);
    const parentId=parent?.id || next.get(job.id)?.parentId || rootId;
    if (!isCustom && job.parent && existing.find(old=>old.id===job.id)?.parentId!==parentId)
      throw Error(`On data row ${job.row}, use the current reporting line for a built-in position.`);
    next.set(job.id,{...next.get(job.id),id:job.id,title:isCustom ? job.title : "",code:job.code,parentId:isCustom ? parentId : ""});
  }
  if (next.size>160) throw Error("The organization can store up to 160 position changes.");
  for (const start of next.values()) {
    const visited=new Set();
    let cursor=start;
    while (cursor?.parentId.startsWith("job:")) {
      if (visited.has(cursor.id)) throw Error("A position cannot report to itself or to one of its reports.");
      visited.add(cursor.id);
      cursor=next.get(cursor.parentId);
    }
  }
  return {positions:[...next.values()],count:planned.size};
}
