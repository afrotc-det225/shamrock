// Preserve the original file for Drive. Only the reduced, re-encoded image
// (without camera metadata) is supplied for transcription and preview.
export async function preparePhoto(file) {
  let bitmap;
  try {
    bitmap=await createImageBitmap(file);
  } catch {
    const {heicTo}=await import("heic-to/csp");
    bitmap=await heicTo({blob:file,type:"bitmap"});
  }
  try {
    const canvas=document.createElement("canvas");
    const scale=Math.min(1,2200/Math.max(bitmap.width,bitmap.height));
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));
    canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    canvas.getContext("2d").drawImage(bitmap,0,0,canvas.width,canvas.height);
    const jpeg=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",0.87));
    if (!jpeg) throw Error();
    const preview=await new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result);
      reader.onerror=reject;
      reader.readAsDataURL(jpeg);
    });
    return {jpeg,preview};
  } finally {bitmap.close();}
}

const normalized=value=>value.toLowerCase().trim().replace(/^c\/\s*/,"").replace(/[’‘]/g,"'")
  .replace(/[.,()\s]+/g," ").trim();
const flightKey=value=>normalized(value).replace(/^flight | flight$/g,"");

// Keep ambiguous matches visible for review. A Flight label may contradict a
// name, but must never silently break a tie between two cadets.
export function rosterCandidates(people, name) {
  const key=normalized(name);
  if (!key || key.includes("?")) return [];
  return people.filter(p=>{
    const last=normalized(p.lastName), first=normalized(p.firstName);
    return last && (key===last || [first,first[0]].some(given=>given &&
      (key===given+" "+last || key===last+" "+given)));
  });
}

export function flightConflict(cadet, flight="") {
  if (!cadet?.flight || !flight.trim()) return false;
  const key=flightKey(flight);
  return !key || key!==flightKey(cadet.flight);
}

export function matchCadet(people, name, flight="") {
  const matches=rosterCandidates(people,name);
  return matches.length===1 && !flightConflict(matches[0],flight) ? matches[0].personId : "";
}
