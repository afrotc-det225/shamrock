// A Sheets batch may create at most ten Drive chips, even in a single updateCells row run.
// Each request produced by the cutover planner writes one column or contains no chips.
import { importDigest } from './import-capture.mjs';

export function packWorkbookRequests(requests) {
  const batches = [];
  let batch = [], chips = 0;
  function append(request, count) {
    if (batch.length && chips + count > 10) {
      batches.push(batch);
      batch = [];
      chips = 0;
    }
    batch.push(request);
    chips += count;
  }
  for (const request of requests) {
    const op = request.updateCells;
    if (!op?.fields.split(',').includes('chipRuns')) {
      append(request, 0);
      continue;
    }
    if (!op.start || op.range || !Array.isArray(op.rows) || !op.rows.length)
      throw Error('Expected an indexed Drive chip column update');
    let start = 0, count = 0;
    function flush(end) {
      append({updateCells:{...op, start:{...op.start,rowIndex:(op.start.rowIndex ?? 0) + start},rows:op.rows.slice(start,end)}},count);
      start = end;
      count = 0;
    }
    for (const [index,row] of op.rows.entries()) {
      const cell = row.values?.[0];
      if (row.values?.length !== 1 || !cell) throw Error('Expected one Drive chip cell per row');
      const n = (cell.chipRuns ?? []).filter(run => run.chip?.richLinkProperties).length;
      if (n > 10) throw Error('One cell exceeds the Drive chip limit');
      if (count + n > 10) flush(index);
      count += n;
    }
    flush(op.rows.length);
  }
  if (batch.length) batches.push(batch);
  return batches;
}

// Call under an editor/legacy-writer fence. The caller verifies final Table and chart values independently.
export async function publishWorkbookSteps({spreadsheetId, expectedId, phases, packetDigest, readMarkers, apply, verifyFence}) {
  if (!spreadsheetId || spreadsheetId !== expectedId || !/^[a-f0-9]{64}$/.test(packetDigest))
    throw Error('Workbook binding or packet identity differs');
  const key = 'shamrock.cutover.step';
  const steps = [];
  for (const [name, requests] of phases)
    for (const [index, batch] of packWorkbookRequests(requests).entries()) {
      const value = importDigest({spreadsheetId, packetDigest, name, index, batch});
      const id = parseInt(value.slice(0,7),16) + 1;
      if (steps.some(s=>s.id===id)) throw Error('Conflicting cutover metadata identifiers');
      steps.push({batch,id,value});
    }
  const inspect = markers => {
    let completed = 0, missing = false;
    for (const s of steps) {
      const existing = markers.find(m=>m.metadataId===s.id);
      if (!existing) { missing = true; continue; }
      if (missing || existing.metadataKey!==key || existing.metadataValue!==s.value ||
          existing.visibility!=='DOCUMENT' || !existing.location?.spreadsheet)
        throw Error('Workbook publication checkpoints differ from the approved sequence');
      completed++;
    }
    if (markers.some(m=>m.metadataKey===key && !steps.some(s=>s.id===m.metadataId)))
      throw Error('Workbook has checkpoints from another publication');
    return completed;
  };
  await verifyFence();
  const start = inspect(await readMarkers(spreadsheetId));
  for (let i=start; i<steps.length; i++) {
    const s=steps[i];
    const metadata = {metadataId:s.id,metadataKey:key,metadataValue:s.value,visibility:'DOCUMENT',location:{spreadsheet:true}};
    await verifyFence();
    try {
      await apply(spreadsheetId,[...s.batch,{createDeveloperMetadata:{developerMetadata:metadata}}]);
    } catch (error) {
      if (inspect(await readMarkers(spreadsheetId)) !== i+1) throw error;
    }
  }
  if (inspect(await readMarkers(spreadsheetId)) !== steps.length) throw Error('Workbook publication is incomplete');
  return {spreadsheetId,packetDigest,batches:steps.length,resumedAfter:start};
}
