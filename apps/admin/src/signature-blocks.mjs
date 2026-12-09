import {toEastern} from "./time.js";
import {buildWingOrganization, normalizePositionTitle, wingJobs} from "./wing-organization.js";

const wingName = "225th AFROTC Cadet Wing";
const singleLine = value => String(value ?? "").trim().replace(/\s+/g," ");

export function signatureDetails(workspace) {
  const {profile,flights=[],positions=[]}=workspace ?? {};
  const squadrons=[...new Map(flights.filter(f=>f.squadronId).map(f=>
    [f.squadronId,{squadronId:f.squadronId,label:f.squadron}])).values()];
  const info={firstName:"",middleName:"",lastName:"",noMiddleName:false,
    rank:"",dutyTitle:"",officeSymbol:"",phone:"",phoneType:"commercial",email:"",
    typistInitials:"",paperDate:toEastern(new Date()).slice(0,10)};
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
    firstName:profile.firstName || "",lastName:profile.lastName || "",
    rank:profile.rank || "",
    dutyTitle:duties[0]?.title || "",
    officeSymbol:duties[0]?.code || flightSymbol,
    phone:profile.phone || "",
    email:profile.contactEmail || profile.email || "",
  }};
}

export function signaturePhoneDigits(value,type) {
  const digits=String(value ?? "").replace(/[^0-9]/g,"");
  return digits.slice(0,type==="commercial" && digits.startsWith("1") ? 11 : 10);
}

export function signaturePhoneInput(value,type) {
  const digits=signaturePhoneDigits(value,type);
  if(!digits) return "";
  if(type==="dsn") {
    return digits.length<=7 ? [digits.slice(0,3),digits.slice(3,7)].filter(Boolean).join("-")
      : [digits.slice(0,3),digits.slice(3,6),digits.slice(6,10)].join("-");
  }
  const hasCountryCode=digits.startsWith("1");
  const local=hasCountryCode ? digits.slice(1) : digits;
  const parts=local ? "("+local.slice(0,3)+(local.length>=3 ? ")" : "") : "";
  const exchange=local.length>3 ? " "+local.slice(3,6) : "";
  const subscriber=local.length>6 ? "-"+local.slice(6) : "";
  return [hasCountryCode ? "+1" : "",parts+exchange+subscriber].filter(Boolean).join(" ");
}

function formattedPhone(phone,type,full=false) {
  const digits=signaturePhoneDigits(phone,type);
  const local=type==="commercial" && digits.startsWith("1") ? digits.slice(1) : digits;
  if(local.length===10) return local.replace(/^(\d{3})(\d{3})(\d{4})$/,"$1-$2-$3");
  if(type==="dsn" && !full && local.length===7) return local.replace(/^(\d{3})(\d{4})$/,"$1-$2");
  return "";
}

const initial=value=>value.match(/\p{L}/u)?.[0].toUpperCase() ?? "";
function signatureName(fields) {
  const first=singleLine(fields.firstName), last=singleLine(fields.lastName);
  const middle=fields.noMiddleName ? [] : singleLine(fields.middleName).split(" ").map(initial).filter(Boolean);
  const missing=[!first && "first name",!last && "last name",
    !fields.noMiddleName && !middle.length && "middle name or initial"].filter(Boolean);
  return {last,missing,
    full:[first,...middle.map(letter=>letter+"."),last].filter(Boolean).join(" ").toUpperCase(),
    initials:missing.length ? "" : [initial(first),...middle,initial(last)].join("").toLowerCase()};
}

export const inferredTypistInitials=fields=>signatureName(fields).initials;

const dateFormatter=new Intl.DateTimeFormat("en-GB",{timeZone:"UTC",day:"2-digit",month:"short",year:"2-digit"});
function paperDate(value) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value ?? "")) return "";
  const date=new Date(value+"T00:00:00Z");
  if(!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10)!==value) return "";
  const parts=dateFormatter.formatToParts(date);
  return ["day","month","year"].map(key=>parts.find(part=>part.type===key).value.replace("Sept","Sep")).join(" ");
}

export function signatureBlocks(fields) {
  const name=signatureName(fields);
  const rank=singleLine(fields.rank);
  const title=singleLine(fields.dutyTitle);
  const office=singleLine(fields.officeSymbol);
  const email=singleLine(fields.email);
  const phone=formattedPhone(fields.phone,fields.phoneType);
  const phoneLine=phone && (fields.phoneType==="dsn" ? "DSN " : "Comm. ")+phone;
  const fullPhone=formattedPhone(fields.phone,fields.phoneType,true);
  const paperPhone=fields.phoneType==="dsn" && fullPhone ? "DSN "+fullPhone : fullPhone;
  const date=paperDate(fields.paperDate);
  const typist=singleLine(fields.typistInitials).replace(/[.\s]/g,"").toLowerCase() || name.initials;
  const identification=[[rank,name.last].filter(Boolean).join(" "),office,paperPhone,typist,date].filter(Boolean).join("/");
  const rankedName=[name.full,rank,"AFROTC"].filter(Boolean).join(", ");
  const memo=[rankedName,title].filter(Boolean);
  const electronic=["//SIGNED//",...memo,wingName,phoneLine].filter(Boolean);
  const identity=[...name.missing,!rank && "cadet rank"];
  const contact=[...identity,!phone && (fields.phoneType==="dsn" ? "a 7- or 10-digit DSN number" : "a 10-digit commercial number")];
  const output=(id,label,lines,missing,help)=>({
    id,label,help,missing:missing.filter(Boolean),text:lines.join("\n"),
  });
  return [
    output("email","Email",electronic,contact),
    output("sss","Staff summary sheet",[...electronic,email].filter(Boolean),
      [...contact,!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && "email address"]),
    output("memo","Memorandum",memo,identity,"Leave four lines below the last line of the memorandum for a handwritten signature."),
    output("mfr","Memorandum for record",[name.full,office].filter(Boolean),[...name.missing,!office && "office symbol"],
      "Leave four lines below the last line of the memorandum for a handwritten signature."),
    output("from","Memorandum FROM block",[office,wingName,"211 Pasquerilla Center","Notre Dame, IN 46556-5672"].filter(Boolean),
      [!office && "office symbol"]),
    output("paper","Air Force Papers",[identification],
      [!rank && "cadet rank",!name.last && "last name",!office && "office symbol",
        !paperPhone && (fields.phoneType==="dsn" ? "a full 10-digit DSN number" : "a 10-digit commercial number"),
        !/^\p{L}+$/u.test(typist) && "typist’s initials",!date && "paper date"],"Identification line"),
  ];
}
