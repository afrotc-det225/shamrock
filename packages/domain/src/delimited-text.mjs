/* Parse quoted delimited text without interpreting cell values. */
export function parseDelimited(text, delimiter = ","){
 if(typeof text!=='string'||new TextEncoder().encode(text).length>64*1024*1024)throw Error('CSV_SIZE');
 if(text.charCodeAt(0)===0xfeff)text=text.slice(1);
 const rows=[];let row=[],cell='',quoted=false,closed=false,started=false;
 const addCell=()=>{if(cell.length>100000)throw Error('CSV_CELL_SIZE');row.push(cell);cell='';closed=false;started=false;};
 const addRow=()=>{addCell();if(rows.length>=25001||row.length>100)throw Error('CSV_SIZE');rows.push(row);row=[];};
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(quoted){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else cell+=c;continue;}
  if(c===delimiter){addCell();continue;}
  if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;addRow();continue;}
  if(closed)throw Error('CSV_AFTER_QUOTE');
  if(c==='"'){if(started)throw Error('CSV_QUOTE');quoted=true;started=true;}else{cell+=c;started=true;}
 }
 if(quoted)throw Error('CSV_UNCLOSED_QUOTE');
 if(started||closed||cell||row.length)addRow();
 return rows;
}
