import test from "node:test";
import assert from "node:assert/strict";
import {signatureBlocks, signatureDetails} from "../src/signature-blocks.mjs";

const sample={fullName:"Sample Q. Cadet",rank:"C/Capt",dutyTitle:"Training Officer",
  officeSymbol:"225 CW/XX",phone:"+1 (202) 555-0100",phoneType:"commercial",email:"cadet@example.invalid"};
const blocks=values=>Object.fromEntries(signatureBlocks({...sample,...values}).map(block=>[block.id,block]));

test("signature blocks apply the detachment's handwritten and electronic formats",()=>{
  const {email,sss,memo,mfr,from}=blocks();
  assert.equal(email.text,"//SIGNED//\nSAMPLE Q. CADET, C/Capt, AFROTC\nTraining Officer\n225th AFROTC Cadet Wing\nComm. 202-555-0100");
  assert.equal(sss.text,email.text+"\ncadet@example.invalid");
  assert.equal(memo.text,"SAMPLE Q. CADET, C/Capt, AFROTC\nTraining Officer");
  assert.equal(mfr.text,"SAMPLE Q. CADET\n225 CW/XX");
  assert.equal(from.text,"225 CW/XX\n225th AFROTC Cadet Wing\n211 Pasquerilla Center\nNotre Dame, IN 46556-5672");
  for (const value of [email,sss,memo,mfr,from]) assert.deepEqual(value.missing,[]);
});

test("phones and email are required only for the formats that use them",()=>{
  const {email,sss,memo,mfr}=blocks({phoneType:"dsn",phone:"5550100",dutyTitle:"",email:""});
  assert.match(email.text,/\nDSN 555-0100$/);
  assert.deepEqual(sss.missing,["email address"]);
  assert.equal(memo.text,"SAMPLE Q. CADET, C/Capt, AFROTC");
  assert.deepEqual(mfr.missing,[]);
  assert.deepEqual(blocks({phone:"5550100"}).email.missing,["a 10-digit commercial number"]);
  assert.deepEqual(blocks({officeSymbol:""}).mfr.missing,["office symbol"]);
});

test("suggested details use the assigned position's symbol and fall back to the Flight's symbol",()=>{
  const workspace={profile:{personId:"sample",firstName:"Sample",lastName:"Cadet",flightId:"alpha",
    role:"Chief, Operations Group Evaluations; Training Officer; Flight Assistant"},
    flights:[{flightId:"alpha",label:"Alpha",squadronId:"blue",squadron:"Blue"}],
    positions:[{id:"job:training",title:"Training Officer",code:"225 CW/XX",parentId:"plans"}]};
  const {info,duties}=signatureDetails(workspace);
  assert.equal(info.officeSymbol,"225 OG/OGV");
  assert.deepEqual(duties.map(duty=>duty.code),["225 OG/OGV","225 CW/XX","Blue Sq/DOA"]);
  const ordinary=signatureDetails({...workspace,profile:{...workspace.profile,role:"Cadet"}}).info;
  assert.equal(ordinary.officeSymbol,"Blue Sq/DOA");
  assert.equal(ordinary.dutyTitle,"");
});
