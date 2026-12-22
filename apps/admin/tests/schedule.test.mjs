import test from 'node:test';
import assert from 'node:assert/strict';
import {semesterDefaults,rescheduleEvent,trainingWeekRange} from '../src/schedule.mjs';
test('Spring continues after Fall despite a break and Fall resets the numbering',()=>{
  const defaults=(label,weeks)=>semesterDefaults({terms:[{termId:'current',label,isCurrent:true}],
    events:[...weeks.map(trainingWeek=>({termId:'current',trainingWeek})),{termId:'old',trainingWeek:45}]});
  const spring=defaults('2026-Fall',[1,2,3,5,16,16]);
  assert.equal(spring.firstTrainingWeek,17);
  assert.equal(spring.weeks,16);
  assert.equal(trainingWeekRange(spring),'TW-17 to TW-32');
  const fall=defaults('Spring 2027',[17,19,32]);
  assert.equal(fall.firstTrainingWeek,1);
  assert.equal(fall.weeks,16);
  assert.equal(trainingWeekRange(fall),'TW-1 to TW-16');
  assert.equal(defaults('2027-Spring',[17,18,19]).weeks,3);
  assert.equal(trainingWeekRange({firstTrainingWeek:99,weeks:'1'}),'TW-99');
  for(const [firstTrainingWeek,weeks] of [[0,1],[99,2],[1,21],[17,''],['',16],[1.5,2],[undefined,12]])
    assert.equal(trainingWeekRange({firstTrainingWeek,weeks}),'');
});
test('semester defaults follow the current recurring schedule without guessing an academic start date',()=>{
  const event={termId:'fall',eventType:'mando',status:'active',trainingWeek:14,startAt:'2026-11-05T11:30:00Z',endAt:'2026-11-05T12:30:00Z'};
  const defaults=semesterDefaults({terms:[{termId:'fall',label:'Fall 2026',isCurrent:true}],events:[event]});
  assert.equal(defaults.label,'Spring 2027');assert.equal(defaults.weeks,14);
  assert.deepEqual(defaults.schedule.mando,{weekday:4,hour:6,minute:30,durationMinutes:60});
  assert.equal(defaults.firstSunday,undefined);
});
test('bulk schedule keeps the training week in Eastern time across the DST boundary',()=>{
  const event={startAt:'2026-03-05T11:30:00Z'};
  assert.deepEqual(rescheduleEvent(event,{weekday:6,hour:7,minute:0,durationMinutes:60}),{startAt:'2026-03-07T12:00:00.000Z',endAt:'2026-03-07T13:00:00.000Z'});
  assert.throws(()=>rescheduleEvent({startAt:'2026-03-12T10:30:00Z'},{weekday:0,hour:2,minute:30,durationMinutes:60}),/daylight-saving/);
});

test('imported term labels suggest the next semester',()=>{
  for (const [label,next] of [['2026-Fall','Spring 2027'],['2027-Spring','Fall 2027'],['Summer session','']]) {
    assert.equal(semesterDefaults({terms:[{termId:'current',label,isCurrent:true}],events:[]}).label,next);
  }
});
