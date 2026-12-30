// Position and diagram labels only. Synthetic seats keep the two term checks
// independent of Directory data and of the parser's own matching rules.
export function officeFixture(spring) {
  const offices=[];
  function add(title,code,parent,box=title,diagram=code,expected=code) {
    const office={title,code,parent,box,diagram,expected};
    offices.push(office);
    return office;
  }
  const wing=add("Cadet Wing Commander","225 CW/CC",null,"Wing Commander");
  add("Cadet Wing Deputy Commander","225 CW/CD",wing,"Deputy Commander");
  const og=add("Operations Group Commander","225 OG/CC",wing,"Operations Group");
  add("Operations Group Deputy Commander","225 OG/CD",og,"Deputy");
  const chief=add("Chief of Operations Group Evaluations","225 OG/OGV",wing,
    spring?"Operations Evaluator":"Evaluations",spring?"225 OGV/CC":"225 OG/OGV");
  add("Deputy of Operations Group Evaluations","225 OG/OGV",chief,"Deputy",
    spring?"225 OGV/CD":"225 OG/OGV","225 OG/OGVD");
  const gmc=add("Senior GMC Advisor","225 CW/SGA",wing);
  add("Deputy GMC Advisor","225 CW/DGA",gmc,"Deputy");
  const mss=add("Mission Support Squadron Commander","225 MSS/CC",wing,"Mission Support Squadron");
  add("Mission Support Squadron Deputy Commander","225 MSS/CD",mss,"Deputy",spring?"225 MSS/DC":"225 MSS/CD");
  const pa=add("Chief of Public Affairs & Outreach","225 MSS/PA",mss,"PA/PO");
  add("PA/PO - Social Media","225 MSS/PAM",pa,"Social Media");
  add("PA/PO - Publications","225 MSS/PAP",pa,"Publications");
  if(spring) add("PA/PO - ND Day","225 MSS/PAND",pa,"ND Day");
  const logistics=add("Chief of Logistics","225 MSS/LR",mss,"Logistics");
  add("Logistics - Supply","225 MSS/LRS",logistics,"Supply");
  add("Logistics - Uniform","225 MSS/LRU",logistics,"Uniform");
  if(!spring) add("Logistics - Trainers/Simulators","225 MSS/LRT",logistics,"Trainers/Simulators");
  const tri=add("Chief of Tri-Military Operations","225 MSS/TM",mss,"Tri-Military");
  add("Tri-Military - Color Guard","225 MSS/TMC",tri,"Color Guard");
  const mwr=add("Chief of Morale, Welfare, & Recreation","225 MSS/MW",mss,"MWR");
  if(spring) {
    add("Morale, Welfare, & Recreation - Events","225 MSS/MWE",mwr,"Events Section");
    add("FIIT Task Force Commander","225 MSS/FIIT",mss,"FIIT TF");
    add("Field Evaluation Training Task Force","225 MSS/FET",mss,"Field Training TF","225 MSS/FT");
  } else {
    add("FIIT Task Force Commander","FIIT TF/CC",mwr,"FIIT TF");
    add("Air Force Ball Task Force Commander","AFB TF/CC",mwr,"AF Ball TF");
    add("Crosstown Liaison Task Force Commander","CTL TF/CC",mss,"Crosstown Liaison TF");
  }
  const plans=add("Chief of Wing Plans & Exercises","225 CW/XP",wing,"Plans & Exercises");
  const llab=add(spring?"Chief of LLAB Operations":"LLAB Operations","225 CW/XPL",plans,"LLAB Operations");
  if(spring) add("LLAB Operations Advising Team","225 CW/XPLA",llab,"Advising Team");
  const fitness=add("Fitness Operations","225 CW/XPF",plans,spring?"PT Operations":"Fitness Operations",
    spring?"225 CW/XPP":"225 CW/XPF");
  if(spring) add("Fitness Operations Deputy","225 CW/XPFL",fitness,"Deputy","225 CW/XPPD");
  else add("Physical Training Leaders","225 CW/XPFL",fitness,"PTL");

  const squadrons=["Blue","Gold"].map(label=>({squadronId:label.toLowerCase(),label}));
  const leaders=squadrons.map(s=>add(s.label+" Squadron Commander",s.label+" Sq/CC",og,s.label+" Squadron"));
  const flights=["Alpha","Bravo","Charlie","Delta","Echo","Foxtrot"].map((label,i)=>{
    const group=i<3?0:1;
    const {label:sq,squadronId}=squadrons[group];
    const code=sq+" Sq/DO"+label[0];
    const flight=add(label+" Flight Commander",code,leaders[group],label[0]+" Flight",
      spring && label==="Echo"?"Blue Sq/DOE":code);
    const deputy=spring?code+"D":code;
    add(label+" Flight Deputy",code,flight,"Deputy",deputy,deputy);
    for(const [area,suffix] of [["PA/PO","P"],["Uniform","U"],["Supply","S"]])
      add(label+" Flight "+area+" Officer",code+suffix,flight,null,null);
    return {label,flightId:label.toLowerCase(),squadronId};
  });
  if(!spring) for(const office of offices) office.title=office.title.replace(/^(Chief|Deputy) of /,"$1, ");
  const people=offices.map((_,i)=>({personId:"sample-"+i,firstName:"Example",lastName:"Office"+i}));
  const table=[["Symbol","Position","Rank","Name"],...offices.map((o,i)=>
    [o.code,o.title,"C/Capt","Example Office"+i])];
  const chart=offices.flatMap((o,i)=>o.box?[{title:o.box,code:o.diagram,reportsTo:o.parent?.box||"",
    occupants:[{name:"Example Office"+i,rank:"C/Capt"}]}]:[]);
  const paragraphs=[
    "3.3.5. Chief, Operations Group Evaluator (225 OG/OGV). The 225 OG/OGV reports to the 225 CW/CC.",
    "3.3.7. Senior GMC Advisor (225 CW/SGA). The 225 CW/SGA reports to the 225 CW/CD.",
    "3.3.8. Deputy GMC Advisor (225 CW/DGA). The 225 CW/DGA reports to the 225 CW/CD and the 225 CW/SGA.",
    "3.5.3. Flight Commander (Blue Sq/DOA, Blue Sq/DOB, Blue Sq/DOC, Gold Sq/DOD, Gold Sq/DOE, Gold Sq/DOF). The Blue Sq/DOA, Blue Sq/DOB, Blue Sq/DOC report to the 225 Blue Sq/CC; the Gold Sq/DOD, Gold Sq/DOE, Gold Sq/DOF report to the 225 Gold Sq/CC.",
    "3.7.1. LLAB Operations (225 CW/XPL). The 225 CW/XPL reports to 225 CW/XP.",
    "3.7.2. Fitness Operations (225 CW/XPF). The 225 CW/XPF reports to 225 CW/XP.",
    "3.4.6. Chief, Logistics (225 MSS/LR). The 225 MSS/LR reports to 225 MSS/CC.",
    "3.4.7. Chief, Wing Plans & Exercises (225 CW/XP). The 225 CW/XP reports to 225 CW/CC.",
    "3.4.8. Mission Support Squadron Commander (225 MSS/CC). The 225 MSS/CC reports to 225 CW/CC.",
    ...(spring?[
      "3.5.5. Deputy, Operations Group Evaluator (225 OG/OGVD). The 225 OG/OGVD reports to the 225 OG/OGV.",
      "3.7.4. Fitness Operations Deputy (225 CW/XPFL). The 225 CW/XPFL reports to the 225 CW/XPF.",
    ]:[
      "3.4.12. FIIT Task Force Commander (FIIT TF/CC). The FIIT TF/CC reports to 225 MSS/CC and 225 MSS/MW.",
      "3.4.13. Air Force Ball Task Force Commander (AFB TF/CC). The AFB TF/CC reports to 225 MSS/CC and 225 MSS/MW.",
      "3.4.14. Crosstown Liaison Task Force Commander (CTL TF/CC). The CTL TF/CC reports to 225 MSS/CC.",
    ]),
  ];
  return {offices,chart,table,paragraphs,snapshot:{people,flights,squadrons}};
}
