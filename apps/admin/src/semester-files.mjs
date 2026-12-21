import {validChartImage} from "../chart-image.mjs";
import {Unzip, UnzipInflate} from "fflate";
import {readSemesterFile, semesterTable} from "./semester-import.mjs";
import {positionTables} from "./oplan.mjs";

// Stream only local Office parts we use. Never follow external relationships,
// execute formulas, or allocate an output buffer based on ZIP directory claims.
function parts(bytes, wanted) {
  let total=0, count=0;
  const result=new Map();
  const zip=new Unzip(file=>{
    if (++count>1500) throw Error();
    if (!wanted(file.name)) return;
    if (result.has(file.name)) throw Error();
    const chunks=[];
    result.set(file.name,chunks);
    file.ondata=(error,data)=>{
      if (error || (total+=data.length)>12*1024*1024) throw Error();
      chunks.push(data);
    };
    file.start();
  });
  zip.register(UnzipInflate);
  try {
    for (let i=0;i<bytes.length;i+=4096) zip.push(bytes.subarray(i,i+4096),i+4096>=bytes.length);
  } catch {throw Error("This Office file is damaged or too large to read. Download a fresh copy.");}
  return result;
}

function xmlReader(result) {
  return async name=>{
    if (!result.has(name)) throw Error("A required part of this file is missing. Download a fresh copy.");
    const source=await new Blob(result.get(name)).text();
    if (/<!DOCTYPE/i.test(source)) throw Error("Unsupported document format.");
    const doc=new DOMParser().parseFromString(source,"application/xml");
    if (doc.querySelector("parsererror")) throw Error("This file is damaged. Download a fresh copy.");
    return doc;
  };
}
const all=(node,tag)=>Array.from(node.getElementsByTagNameNS("*",tag));
const field=(node,name)=>Array.from(node.attributes).find(a=>a.localName===name)?.value;
const text=node=>all(node,"t").map(t=>t.textContent).join("");
const cellText=node=>all(node,"p").map(p=>all(p,"*").map(t=>
  t.localName==="t" ? t.textContent : t.localName==="br" ? "\n" : "").join("")).join("\n").trim();

async function chartImage(blob) {
  const bitmap=await createImageBitmap(blob);
  try {
    const canvas=document.createElement("canvas");
    const longest=Math.max(bitmap.width,bitmap.height);
    const context=canvas.getContext("2d");
    // Canvas encoders produce different sizes for the same diagram. Keep
    // full-resolution text when possible, then reduce quality before dimensions.
    for(let side=Math.min(2400,longest);side>=100;side=Math.floor(side*.75)) {
      canvas.width=Math.round(bitmap.width*side/longest);
      canvas.height=Math.round(bitmap.height*side/longest);
      if(Math.min(canvas.width,canvas.height)<100) break;
      context.fillStyle="#fff";
      context.fillRect(0,0,canvas.width,canvas.height);
      context.drawImage(bitmap,0,0,canvas.width,canvas.height);
      if(side===Math.min(2400,longest)) {
        const png=canvas.toDataURL("image/png");
        if(validChartImage(png)) return png;
      }
      for(const quality of [.94,.83]) {
        const jpeg=canvas.toDataURL("image/jpeg",quality);
        if(validChartImage(jpeg)) return jpeg;
      }
    }
    throw Error("Choose a readable chart at least 100 pixels wide and tall.");
  } finally {bitmap.close();}
}

export async function readOplan(file) {
  if (file.size>12*1024*1024) throw Error("Choose an OPLAN under 12 MB.");
  if (/\.(png|jpe?g)$/i.test(file.name)) return {positions:[],image:await chartImage(file)};
  if (!/\.docx$/i.test(file.name)) throw Error("Download the OPLAN as Microsoft Word (.docx) or choose a PNG or JPEG of the chart.");
  const bytes=new Uint8Array(await file.arrayBuffer());
  const xml=xmlReader(parts(bytes,n=>["word/document.xml","word/_rels/document.xml.rels"].includes(n)));
  const doc=await xml("word/document.xml");
  const tables=all(doc,"tbl").map(t=>all(t,"tr").map(row=>all(row,"tc").map(cellText)));
  const positions=positionTables(tables);
  const paragraphs=all(doc,"p");
  const term=paragraphs.slice(0,12).map(text).join(" ").match(/\b(spring|fall)\s+(?:semester\s+)?(20\d\d)\b/i);
  let image="", flightImage="", heading=-10, flight=false;
  for (const [index,p] of paragraphs.entries()) {
    const caption=text(p).trim();
    if (/^(?:2\.\d\.?\s*)?(?:(?:wing |flight )?organizational chart|cadet wing organization)\.?\s*$/i.test(caption)) {
      heading=index;
      flight=/flight/i.test(caption);
    }
    const drawing=all(p,"blip")[0];
    if (index-heading>2 || !drawing || (flight ? flightImage : image)) continue;
    try {
      const rels=await xml("word/_rels/document.xml.rels");
      const rel=all(rels,"Relationship").find(r=>r.getAttribute("Id")===field(drawing,"embed"));
      const target=rel?.getAttribute("Target");
      if (!/^media\/[\w.-]+\.(png|jpe?g)$/i.test(target)) continue;
      const path="word/"+target;
      const chunks=parts(bytes,name=>name===path).get(path);
      const preview=await chartImage(new Blob(chunks));
      if (flight) flightImage=preview;
      else image=preview;
    } catch { /* A readable positions table can still be reviewed independently. */ }
  }
  if (!positions.length && !image) throw Error("No Wing positions table or chart found. Choose an image of the chart.");
  return {positions,image,flightImage,paragraphs:paragraphs.map(text),term:term ? (term[1].toLowerCase()==="spring"?"Spring ":"Fall ")+term[2] : ""};
}

export async function readAssignments(file) {
  if (/\.(csv|tsv)$/i.test(file.name) && file.size<=512*1024)
    return readSemesterFile(await file.text(),/\.tsv$/i.test(file.name));
  if (!/\.xlsx$/i.test(file.name) || file.size>4*1024*1024)
    throw Error("Choose an XLSX under 4 MB or a CSV or TSV under 512 KB.");
  const xml=xmlReader(parts(new Uint8Array(await file.arrayBuffer()),n=>/^xl\/(sharedStrings\.xml|worksheets\/sheet\d+\.xml|workbook\.xml|_rels\/workbook\.xml\.rels)$/.test(n)));
  const book=await xml("xl/workbook.xml");
  const sheet=all(book,"sheet").find(s=>!s.getAttribute("state") || s.getAttribute("state")==="visible");
  if (!sheet) throw Error("Choose a workbook with a visible worksheet.");
  const rels=await xml("xl/_rels/workbook.xml.rels");
  const target=all(rels,"Relationship").find(r=>r.getAttribute("Id")===field(sheet,"id"))?.getAttribute("Target");
  if (!/^(?:\/xl\/)?worksheets\/sheet\d+\.xml$/.test(target)) throw Error("Export this worksheet as CSV.");
  const data=await xml(target.startsWith("/")?target.slice(1):"xl/"+target);
  const strings=all(data,"c").some(c=>c.getAttribute("t")==="s") ? all(await xml("xl/sharedStrings.xml"),"si").map(text) : [];
  const rows=[];
  let width=0;
  for (const row of all(data,"row")) {
    const values=[];
    for (const cell of all(row,"c")) {
      const type=cell.getAttribute("t");
      const value=all(cell,"v")[0]?.textContent;
      if (type==="e" || (value==null && all(cell,"f").length)) throw Error("Resolve worksheet errors or export calculated values as CSV.");
      const label=type==="s" ? strings[Number(value)] : type==="inlineStr" ? text(cell) : value;
      if (!label?.trim()) continue;
      const column=cell.getAttribute("r")?.match(/^[A-Z]+/)?.[0];
      const n=column ? [...column].reduce((v,c)=>v*26+c.charCodeAt(0)-64,0) : values.length+1;
      if(n>100 || values[n-1]!=null) throw Error("Check the first worksheet and keep it within 100 columns.");
      values[n-1]=label;
      width=Math.max(width,n);
    }
    if (values.length) rows.push(values);
  }
  return {...semesterTable(rows.map(r=>Array.from({length:width},(_,i)=>r[i]??""))),sheet:sheet.getAttribute("name")};
}
