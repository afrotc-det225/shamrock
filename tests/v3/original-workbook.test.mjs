import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {inspectOriginalWorkbook,originalWorkbookSharing} from '../../.build/v3/apps/google-adapter/src/original-workbook.js';

const hash = text => createHash('sha256').update(text).digest('hex');
const grants = ['organizer','fileOrganizer','writer'].map((role,index) => ({id:String(index),type:'user',role,
  permissionDetails:[index===2?{role,inherited:false,permissionType:'file'}:{role,inherited:true,permissionType:'member',inheritedFrom:'drive'}]}));
const pin = {id:'main',title:'Wing',driveId:'drive',ownerId:null,sharingSha256:hash(originalWorkbookSharing(grants))};
const file = {id:'main',name:'Wing',mimeType:'application/vnd.google-apps.spreadsheet',driveId:'drive',trashed:false,capabilities:{canModifyContent:true}};
const read = (metadata,actual) => url => {
  if (!url.includes('/permissions?')) return metadata;
  return url.includes('pageToken=')?{permissions:actual.slice(1)}:{permissions:actual.slice(0,1),nextPageToken:'next'};
};
test('all pages of inherited and direct grants must match the original workbook',()=>{
  assert.equal(inspectOriginalWorkbook(pin,read(file,grants.slice().reverse()),hash),file);
  for (const changed of [grants.slice(1),[...grants,grants[0]],grants.map(p=>({...p,role:'writer'})),
    grants.map(p=>({...p,permissionDetails:p.permissionDetails.map(d=>({...d,inheritedFrom:'different'}))}))])
    assert.throws(()=>inspectOriginalWorkbook(pin,read(file,changed),hash),e=>e.code==='original_workbook');
  assert.throws(()=>inspectOriginalWorkbook(pin,read({...file,driveId:'different'},grants),hash));
});
test('the Management workbook must retain its sole owner and grant set',()=>{
  const personal={...file,driveId:undefined,owners:[{permissionId:'owner'}]};
  const ownerGrants=[{id:'owner',type:'user',role:'owner',permissionDetails:[{permissionType:'file',role:'owner',inherited:false}]}];
  const personalPin={...pin,driveId:null,ownerId:'owner',sharingSha256:hash(originalWorkbookSharing(ownerGrants))};
  assert.equal(inspectOriginalWorkbook(personalPin,read(personal,ownerGrants),hash),personal);
  assert.throws(()=>inspectOriginalWorkbook(personalPin,read({...personal,owners:[]},ownerGrants),hash));
});
test('Main allows only new individual writers inherited from reviewed sources',()=>{
  const policy={reviewedIds:grants.map(p=>p.id),folderId:'folder'};
  const writer={id:'new',type:'user',role:'writer',permissionDetails:[
    {role:'writer',permissionType:'file',inherited:true,inheritedFrom:'folder'}]};
  const member={...writer,id:'member',permissionDetails:[
    {role:'writer',permissionType:'member',inherited:true,inheritedFrom:'drive'}]};
  const check=actual=>inspectOriginalWorkbook(pin,read(file,actual),hash,policy);
  assert.equal(check([writer,...grants,member]),file);
  assert.throws(()=>inspectOriginalWorkbook(pin,read(file,[...grants,writer]),hash));
  for (const change of [{inherited:false},{inheritedFrom:'other'},{role:'organizer'}])
    assert.throws(()=>check([...grants,{...writer,permissionDetails:[{...writer.permissionDetails[0],...change}]}]));
  for (const extra of [{...writer,type:'group'},{...writer,role:'organizer'},{...writer,permissionDetails:[...writer.permissionDetails,...member.permissionDetails]}])
    assert.throws(()=>check([...grants,extra]));
  assert.throws(()=>check([...grants.slice(1),writer]));
  assert.throws(()=>check([...grants.slice(1),{...writer,id:grants[0].id}]));
});
