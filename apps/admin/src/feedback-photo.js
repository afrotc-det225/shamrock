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

const normalized=name=>name.toLowerCase().trim().replace(/^c\//,"").replace(/[,\s]+/g," ");
export function matchCadet(people, name) {
  const key=normalized(name);
  if (!key || key.includes("?")) return "";
  const matches=people.filter(p=>[p.lastName,p.firstName+" "+p.lastName,p.lastName+" "+p.firstName]
    .some(candidate=>normalized(candidate)===key));
  return matches.length===1 ? matches[0].personId : "";
}
