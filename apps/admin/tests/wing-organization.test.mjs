import assert from "node:assert/strict";
import test from "node:test";
import {buildWingOrganization,chartOffices,filterWingOrganization,reportColumns,wingJobs} from "../src/wing-organization.js";

test("balance staff rails by subtree size, retaining office order",()=>{
  assert.deepEqual(reportColumns([8,2,3,3],2),[1,4]);
  assert.deepEqual(reportColumns([1,1,1,1,8],3),[3,4,5]);
  assert.deepEqual(reportColumns([1,1,1,1],2),[2,4]);
});

test("pair imported staff deputies without rewriting jobs or inventing a Flight",()=>{
  const roster={squadrons:[],flights:[],people:[{personId:"wait",role:"",flightId:null}]};
  for(const [title,deputy] of [
    ["Chief of Operations Group Evaluations","Deputy of Operations Group Evaluations"],
    ["Mission Support Squadron Commander","Mission Support Squadron Deputy Commander"],
    ["Fitness Operations","Fitness Operations Deputy"],["Senior GMC Advisor","Deputy GMC Advisor"]]){
    const {wing}=buildWingOrganization(roster,[{id:"wing",semester:true},
      {id:"job:chief",title,parentId:"wing"},{id:"job:deputy",title:deputy,parentId:"job:chief",code:"D"}]);
    const office=chartOffices(wing).children.find(n=>n.id==="job:chief");
    assert.equal(office.deputy.id,"job:deputy");
    assert.equal(office.children.length,0);
    assert.ok(wingJobs(wing).some(j=>j.title===deputy && j.id==="job:deputy"));
    assert.ok(!wingJobs(wing).some(j=>j.title==="Flight unassigned"));
  }
});

test("chart uses the reference hierarchy with current occupants and catalog flight parents",()=>{
  const person=(personId,role,extra={})=>({personId,role,rank:"C/Capt",firstName:"Sample",lastName:personId,active:true,...extra});
  const roster={squadrons:[{squadronId:"gold",label:"Gold"}],flights:[{flightId:"alpha",label:"Alpha",squadronId:"gold"}],
    people:[person("one","Cadet Wing Commander"),person("two","Mission Support Squadron Deputy Commander"),
      person("three","PA/PO - Publications & Alpha Flight Uniform Officer"),person("four","Crosstown Liaison Task Force"),
      person("five","Alpha Flight Commander"),person("gone","Alpha Deputy Flight Commander",{active:false}),
      person("six","New appointment",{flightId:"alpha"}),person("seven","",{flightId:"alpha"})],
    leadership:[{...person("one","Cadet Wing Commander"),contactId:"contact"}, {...person("gone","Alpha Deputy Flight Commander"),contactId:"old"}, {contactId:"office",role:"Commander",reportsTo:"Recorded supervisor",active:true}]};
  const {wing:root,root:detachment}=buildWingOrganization(roster);
  assert.equal(detachment.assigned[0].contactId,"office");
  assert.equal(detachment.children[0].title,"Operations Officer");
  assert.equal(detachment.code,"AFROTC NER Det 225/CC");
  assert.equal(detachment.children[0].code,"AFROTC NER Det 225/DO");
  assert.equal(wingJobs(detachment).find(job=>job.id==="cadre-operations").code,"AFROTC NER Det 225/DO");
  assert.equal(filterWingOrganization(detachment,"225/do").children[0].id,"cadre-operations");
  assert.equal(detachment.children[0].children[0],root);
  assert.deepEqual(root.assigned.map(p=>p.personId),["one"]);
  assert.deepEqual(root.children.map(n=>n.id),["gmc","mss","evaluations","operations","plans"]);
  const mss=root.children[1],sq=root.children[3].children[0];
  assert.equal(mss.deputy.assigned[0].personId,"two");
  assert.equal(mss.children[0].children[1].assigned[0].personId,"three");
  assert.equal(mss.children[4].team[0].personId,"four");
  assert.equal(sq.title,"Gold Squadron");
  assert.equal(sq.children[0].assigned[0].personId,"five");
  assert.deepEqual(sq.children[0].deputy.assigned,[]);
  const flight=sq.children[0];
  assert.deepEqual(flight.team.map(p=>p.personId),["seven"]);
  assert.deepEqual(flight.children.map(n=>[n.title,n.assigned[0].personId]),[["New appointment","six"],["Uniform Officer","three"]]);
  assert.equal(filterWingOrganization(detachment,"sample seven").children[0].children[0].id,"wing");
  const search=filterWingOrganization(root,"publications");
  assert.deepEqual(search.children.map(n=>n.id),["mss","operations"]);
  assert.equal(search.children[0].children[0].children[0].id,"publications");
  assert.equal(filterWingOrganization(root,"no match"),null);
});


test("cadre supervisors can be populated after their staff, and vacancies retain their place",()=>{
  const cadre=(role,reportsTo)=>({contactId:role,role,reportsTo});
  const roster={people:[],flights:[],squadrons:[],leadership:[
    cadre("Instructor","Recruiting"),cadre("Recruiting","Operations Officer"),cadre("Commander",""),
  ]};
  const {root}=buildWingOrganization(roster);
  const ops=root.children[0];
  assert.equal(root.assigned.length,1);
  assert.equal(ops.assigned.length,0);
  assert.equal(ops.children.find(n=>n.title==="Recruiting").children[0].assigned[0].role,"Instructor");
  const circular=buildWingOrganization({...roster,leadership:[cadre("Office A","Office B"),cadre("Office B","Office A")]});
  assert.equal(circular.root.children.length,3);
});

test("staff office symbols follow the current duty title",()=>{
  const titles=["Recruiting & Education Officer","Officer Accessions Instructor; AS300 Instructor",
    "NCOIC, Admin Management","Staff Assistant, Aerospace Studies","Instructor"];
  const roster={people:[],flights:[],squadrons:[],
    leadership:titles.map((role,i)=>({role,contactId:"staff-"+i,reportsTo:"Commander"}))};
  const {root}=buildWingOrganization(roster);
  const jobs=wingJobs(root);
  const codes=titles.map(title=>jobs.find(job=>job.title===title));
  assert.deepEqual(codes.map(job=>job.code),
    ["AFROTC NER Det 225/REO","AFROTC NER Det 225/OAI","AFROTC NER Det 225/AM","AFROTC NER Det 225/SA",""]);
  assert.deepEqual(filterWingOrganization(root,"225/oai").children.map(node=>node.title),[titles[1]]);
});

test("linked cadets use Directory contact details even when an old appointment disagrees",()=>{
  const cadet={personId:"one",firstName:"Current",lastName:"Cadet",rank:"C/Capt",role:"",email:"directory@example.invalid",phone:"",flightId:"alpha"};
  const appointment={personId:"one",contactId:"linked",version:4,firstName:"Former",lastName:"Name",rank:"C/Maj",role:"Wing Commander",email:"old@example.invalid",cellPhone:"old cell",officePhone:"office extension",reportsTo:"Operations"};
  const cadre={contactId:"cadre",firstName:"Current",lastName:"Instructor",role:"Operations Officer",cellPhone:"staff cell"};
  const roster={people:[cadet],leadership:[appointment,cadre],flights:[{flightId:"alpha",label:"Alpha"}],squadrons:[]};
  const {records,wing}=buildWingOrganization(roster);
  const linked=records.get("one");
  for(const key of Object.keys(cadet))assert.equal(linked[key],cadet[key]);
  assert.equal(linked.cellPhone,undefined);
  assert.equal(linked.officePhone,appointment.officePhone);
  assert.equal(linked.contactVersion,4);
  assert.equal(records.get("cadre").cellPhone,cadre.cellPhone);
  assert.deepEqual(wing.assigned,[]);
});

test("saved positions, deputy symbols and returning cadets populate distinct job rows",()=>{
  const person={personId:"sample",firstName:"Sample",lastName:"Cadet",
    role:"Deputy Wing Commander; Plans Liaison"};
  const roster={people:[person],flights:[],squadrons:[],leadership:[]};
  const {root}=buildWingOrganization(roster,[
    {id:"wing:deputy",title:"",code:"225 CW/CD1",parentId:""},
    {id:"job:liaison",title:"Plans Liaison",code:"225 CW/XPA",parentId:"plans"},
    {id:"job:vacant",title:"Vacant Office",code:"225 CW/XPB",parentId:"job:liaison"},
  ]);
  const jobs=wingJobs(root);
  assert.deepEqual(jobs.filter(job=>job.people.includes(person)).map(job=>job.code),["225 CW/CD1","225 CW/XPA"]);
  assert.equal(jobs.find(job=>job.id==="job:liaison").parentId,"plans");
  assert.deepEqual(jobs.find(job=>job.id==="job:vacant").people,[]);
});
