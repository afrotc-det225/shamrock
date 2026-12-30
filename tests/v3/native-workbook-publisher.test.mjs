import assert from 'node:assert/strict';
import test from 'node:test';
import {packWorkbookRequests,publishWorkbookSteps} from '../../scripts/lib/native-workbook-publisher.mjs';
const chip = i => ({values:[{userEnteredValue:{stringValue:'@'},chipRuns:[{chip:{richLinkProperties:{uri:'fixture/'+i}}}]}]});
const request = n => ({updateCells:{fields:'userEnteredValue,chipRuns',start:{sheetId:4,rowIndex:3,columnIndex:5},rows:Array.from({length:n},(_,i)=>chip(i))}});

test('native chip writes preserve source coordinates and limit the whole Google call to ten chips',()=>{
  const first=request(24), second=request(9);
  const batches=packWorkbookRequests([first,second]);
  assert.deepEqual(batches.map(batch=>batch.reduce((s,r)=>s+r.updateCells.rows.length,0)),[10,10,4,9]);
  assert.deepEqual(batches.flat().map(r=>r.updateCells.start.rowIndex),[3,13,23,3]);
  assert.deepEqual(batches.flat().flatMap(r=>r.updateCells.rows),[...first.updateCells.rows,...second.updateCells.rows]);
});

test('an interrupted publication permits only its proven next batch under the fence',async()=>{
  let markers=[],writes=0,fenced=true;
  const args={spreadsheetId:'book',expectedId:'book',packetDigest:'0'.repeat(64),phases:[['tables',[request(25)]]],
    readMarkers:async()=>structuredClone(markers),verifyFence:async()=>assert(fenced),
    apply:async(_,requests)=>{writes++; if(writes===2) throw Error('unavailable');
      markers.push(requests.at(-1).createDeveloperMetadata.developerMetadata); if(writes===1)throw Error('lost reply');}};
  await assert.rejects(publishWorkbookSteps(args),/unavailable/);
  assert.equal(markers.length,1);
  fenced=false;await assert.rejects(publishWorkbookSteps(args));assert.equal(writes,2);
  fenced=true;assert.equal((await publishWorkbookSteps(args)).resumedAfter,1);assert.equal(writes,4);
  assert.equal((await publishWorkbookSteps(args)).resumedAfter,3);assert.equal(writes,4);
  markers.shift();await assert.rejects(publishWorkbookSteps(args),/sequence/);assert.equal(writes,4);
});
