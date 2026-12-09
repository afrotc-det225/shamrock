import {buildWingOrganization, normalizePositionTitle, wingJobs} from "./wing-organization.js";

const wingName = "225th AFROTC Cadet Wing";
const singleLine = value => String(value ?? "").trim().replace(/\s+/g," ");

export function signatureDetails(workspace) {
  const {profile,flights=[],positions=[]}=workspace ?? {};
  const squadrons=[...new Map(flights.filter(f=>f.squadronId).map(f=>
    [f.squadronId,{squadronId:f.squadronId,label:f.squadron}])).values()];
  const info={fullName:"",rank:"",dutyTitle:"",officeSymbol:"",phone:"",phoneType:"commercial",email:""};
  if(!profile) return {info,duties:[],flightSymbol:""};
  const {root}=buildWingOrganization({people:[profile],leadership:[],flights,squadrons},positions);
  const jobs=wingJobs(root);
  const assigned=jobs.filter(job=>job.people.includes(profile));
  const flightSymbol=jobs.find(job=>job.id===profile.flightId)?.code || "";
  const duties=String(profile.role ?? "").split(";").map(singleLine).filter(title=>title && title.toLowerCase()!=="cadet").map(title=>{
    const same=assigned.find(job=>job.aliases?.some(alias=>normalizePositionTitle(alias)===normalizePositionTitle(title)));
    const source=same || (assigned.length===1 ? assigned[0] : null);
    return {title,code:source?.code || flightSymbol};
  });
  return {flightSymbol,duties,info:{...info,
    fullName:[profile.firstName,profile.lastName].filter(Boolean).join(" "),
    rank:profile.rank || "",
    dutyTitle:duties[0]?.title || "",
    officeSymbol:duties[0]?.code || flightSymbol,
    phone:profile.phone || "",
    email:profile.contactEmail || profile.email || "",
  }};
}

function phoneLine(phone,type) {
  const number=singleLine(phone);
  if(!number || !/^[+()\d .-]+$/.test(number)) return "";
  let digits=number.replace(/\D/g,"");
  if(type==="commercial" && digits.length===11 && digits.startsWith("1")) digits=digits.slice(1);
  if(digits.length===10)
    return (type==="dsn" ? "DSN " : "Comm. ")+digits.replace(/^(\d{3})(\d{3})(\d{4})$/,"$1-$2-$3");
  if(type==="dsn" && digits.length===7) return "DSN "+digits.replace(/^(\d{3})(\d{4})$/,"$1-$2");
  return "";
}

export function signatureBlocks(fields) {
  const name=singleLine(fields.fullName).toUpperCase();
  const rank=singleLine(fields.rank);
  const title=singleLine(fields.dutyTitle);
  const office=singleLine(fields.officeSymbol);
  const email=singleLine(fields.email);
  const phone=phoneLine(fields.phone,fields.phoneType);
  const rankedName=[name,rank,"AFROTC"].filter(Boolean).join(", ");
  const memo=[rankedName,title].filter(Boolean);
  const electronic=["//SIGNED//",...memo,wingName,phone].filter(Boolean);
  const identity=[!name && "full name",!rank && "cadet rank"];
  const contact=[...identity,!phone && (fields.phoneType==="dsn" ? "a 7- or 10-digit DSN number" : "a 10-digit commercial number")];
  const output=(id,label,lines,missing,help)=>({
    id,label,help,missing:missing.filter(Boolean),text:lines.join("\n"),
  });
  return [
    output("email","Email",electronic,contact),
    output("sss","Staff summary sheet",[...electronic,email].filter(Boolean),
      [...contact,!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && "email address"]),
    output("memo","Memorandum",memo,identity,"Leave four lines below the last line of the memorandum for a handwritten signature."),
    output("mfr","Memorandum for record",[name,office].filter(Boolean),[!name && "full name",!office && "office symbol"],
      "Leave four lines below the last line of the memorandum for a handwritten signature."),
    output("from","Memorandum FROM block",[office,wingName,"211 Pasquerilla Center","Notre Dame, IN 46556-5672"].filter(Boolean),
      [!office && "office symbol"]),
  ];
}
