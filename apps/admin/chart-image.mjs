// Base64 data URL bytes, including the media type. The request adds only a
// small JSON wrapper. Keep the ordinary panel request limit independent.
export const maxChartBytes=1_500_000;

export function validChartImage(image) {
  if(typeof image!=="string" || image.length<54 || image.length>maxChartBytes) return false;
  const png=image.startsWith("data:image/png;base64,iVBORw0KGgo");
  if(!png && !image.startsWith("data:image/jpeg;base64,/9j/")) return false;
  const data=image.slice(png?22:23);
  if (data.length%4 || /[^A-Za-z0-9+/]/.test(data.slice(0,-2)) ||
    !/^(?:[A-Za-z0-9+/]{2}|[A-Za-z0-9+\/]=|==)$/.test(data.slice(-2))) return false;
  const valid=(w,h)=>[w,h].every(n=>n>=100 && n<=2600);
  const header=atob(data.slice(0,4096));
  const word=i=>header.charCodeAt(i)*256+header.charCodeAt(i+1);
  if(png) return header.slice(12,16)==="IHDR" &&
    valid(word(16)*65536+word(18),word(20)*65536+word(22));
  // Only accept browser-generated baseline or progressive JPEG headers.
  // Skip length-prefixed segments and refuse unbounded metadata before SOF.
  for(let i=2;i+9<header.length && header.charCodeAt(i)===255;) {
    const marker=header.charCodeAt(i+1),length=word(i+2);
    if(length<2 || i+2+length>header.length) return false;
    if(marker===0xc0 || marker===0xc2) return length>=8 && valid(word(i+7),word(i+5));
    if(marker===0xda || marker===0xd9) return false;
    i+=length+2;
  }
  return false;
}
