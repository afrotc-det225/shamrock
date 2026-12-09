import test from "node:test";
import assert from "node:assert/strict";
import {signatureBlocks, signatureDetails, signaturePhoneInput} from "../src/signature-blocks.mjs";

const sample={firstName:"Sample",middleName:"Quinn",lastName:"Cadet",rank:"C/Capt",dutyTitle:"Training Officer",
  officeSymbol:"225 CW/XX",phone:"+1 (202) 555-0100",phoneType:"commercial",email:"cadet@example.invalid"};
const blocks=(values, now = new Date("2026-12-09T15:00:00Z")) =>
  Object.fromEntries(signatureBlocks({...sample,...values}, now).map(block=>[block.id,block]));

test("signature blocks apply the detachment's electronic formats",()=>{
  const {email,sss,memo,mfr,from,paper}=blocks();
  assert.equal(email.text,"//SIGNED//\nSAMPLE Q. CADET, C/Capt, AFROTC\nTraining Officer\n225th AFROTC Cadet Wing\nComm. 202-555-0100");
  assert.equal(sss.text,email.text+"\ncadet@example.invalid");
  assert.equal(memo.text,"//SIGNED//\nSAMPLE Q. CADET, C/Capt, AFROTC\nTraining Officer");
  assert.equal(mfr.text,"//SIGNED//\nSAMPLE Q. CADET\n225 CW/XX");
  assert.equal(from.text,"225 CW/XX\n225th AFROTC Cadet Wing\n211 Pasquerilla Center\nNotre Dame, IN 46556-5672");
  assert.equal(paper.text,"C/Capt Cadet/225 CW/XX/202-555-0100/sqc/09 Dec 26");
  for (const value of [email,sss,memo,mfr,from,paper]) assert.deepEqual(value.missing,[]);
});

test("phones and email are required only for the formats that use them",()=>{
  const {email,sss,memo,mfr}=blocks({phoneType:"dsn",phone:"5550100",dutyTitle:"",email:""});
  assert.match(email.text,/\nDSN 555-0100$/);
  assert.deepEqual(sss.missing,["email address"]);
  assert.equal(memo.text,"//SIGNED//\nSAMPLE Q. CADET, C/Capt, AFROTC");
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


test("phone input formats a retyped US number and both DSN lengths",()=>{
  assert.equal(signaturePhoneInput("+1 (202) 555-0100","commercial"),"+1 (202) 555-0100");
  assert.equal(signaturePhoneInput("12025550100","commercial"),"+1 (202) 555-0100");
  assert.equal(signaturePhoneInput("2025550","commercial"),"(202) 555-0");
  assert.equal(signaturePhoneInput("5550100","dsn"),"555-0100");
  assert.equal(signaturePhoneInput("3125550100","dsn"),"312-555-0100");
});

test("papers use the cadet’s initials and the current Detachment date",()=>{
  const beforeMidnight=new Date("2026-09-18T03:59:59Z");
  const afterMidnight=new Date("2026-09-18T04:00:00Z");
  assert.equal(blocks({lastName:"de la Cruz",phone:"3125550100",phoneType:"dsn"},beforeMidnight).paper.text,
    "C/Capt de la Cruz/225 CW/XX/DSN 312-555-0100/sqd/17 Sep 26");
  assert.match(blocks({},afterMidnight).paper.text,/\/sqc\/18 Sep 26$/);
  assert.deepEqual(blocks({phoneType:"dsn",phone:"5550100"}).paper.missing,["a full 10-digit DSN number"]);
  assert.deepEqual(blocks({firstName:"",lastName:""}).paper.missing,["first name","last name"]);
});

test("middle names become initials when entered and can be left blank",()=>{
  assert.match(blocks({middleName:"Quinn R."}).email.text,/SAMPLE Q\. R\. CADET/);
  const without=blocks({middleName:""});
  assert.deepEqual(without.memo.missing,[]);
  assert.equal(without.memo.text,"//SIGNED//\nSAMPLE CADET, C/Capt, AFROTC\nTraining Officer");
  assert.match(without.paper.text,/\/sc\/09 Dec 26$/);
});
