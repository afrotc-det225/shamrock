import assert from "node:assert/strict";
import {maxChartBytes,validChartImage} from "../chart-image.mjs";
import {chromium} from "playwright";
import {zipSync,strToU8} from "fflate";
import {createLocalBackend} from "../backend.mjs";
import {AdminService} from "../service.mjs";
import {createPanelServer} from "../server.mjs";

const rows=[
  ["Symbol","Office Title/Function","Rank","Name"],
  ["Wing Staff"],
  ["225 CW/CC","Cadet Wing Commander","C/Col","J. Reed"],
  ["225 CW/XP","Chief of Wing Plans & Exercises","C/Lt Col","Z. Morgan"],
  ["225 CW/XPL","LLAB Operations","C/Maj","T. Hayes"],
  ["225 CW/XPLA","LLAB Operations Advising Team","TBD","TBD"],
];
const documentXml='<w:document xmlns:w="urn:example"><w:body><w:p><w:t>SPRING SEMESTER 2027</w:t></w:p><w:tbl>'+
  rows.map(row=>"<w:tr>"+row.map(c=>"<w:tc><w:p><w:r><w:t>"+c.replaceAll("&","&amp;")+"</w:t></w:r></w:p></w:tc>").join("")+"</w:tr>").join("")+
  "</w:tbl><w:p><w:t>3.3.1. LLAB Operations (225 CW/XPL). The 225 CW/XPL reports to the 225 CW/XP.</w:t></w:p></w:body></w:document>";
const doc={name:"Wing OPLAN.docx",mimeType:"application/octet-stream",buffer:Buffer.from(zipSync({"word/document.xml":strToU8(documentXml)}))};
const sheet={name:"Flights.xlsx",mimeType:"application/octet-stream",buffer:Buffer.from(zipSync({
  "xl/workbook.xml":strToU8('<workbook xmlns:r="urn:rel"><sheet r:id="rel" name="Spring roster"/></workbook>'),
  "xl/_rels/workbook.xml.rels":strToU8('<Relationships><Relationship Id="rel" Target="worksheets/sheet1.xml"/></Relationships>'),
  "xl/sharedStrings.xml":strToU8("<sst><si><t>Name</t></si><si><t>Flight</t></si></sst>"),
  "xl/worksheets/sheet1.xml":strToU8('<worksheet><row><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>'+
    '<row><c r="A2" t="inlineStr"><is><t>Jordan Reed</t></is></c><c r="B2" t="inlineStr"><is><t>Bravo</t></is></c></row></worksheet>'),
}))};

const local=await createLocalBackend(),service=new AdminService(local.backend),server=createPanelServer(service);
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const browser=await chromium.launch({executablePath:process.env.SHAMROCK_CHROMIUM_PATH});
try {
  const page=await browser.newPage({viewport:{width:1366,height:900}});
  page.setDefaultTimeout(90000);
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("console",m=>{if(["warning","error"].includes(m.type())) errors.push(m.text());});
  const url="http://127.0.0.1:"+server.address().port+"/semester";
  await page.goto(url);
  const button=name=>page.getByRole("button",{name,exact:true});
  await button("Import OPLAN and assignments").click();
  assert.equal(page.url(),url);
  assert.match(await page.title(),/SHAMROCK/i);
  assert.equal(await page.locator("vite-error-overlay").count(),0);
  const dialog=page.getByRole("dialog");
  // Exercise a PNG that expands past the hosted request limit. Verify the
  // displayed image is the smaller one that can pass the Worker validation.
  const noisy=await page.evaluate(()=>{
    const canvas=document.createElement("canvas");
    canvas.width=1024;
    canvas.height=768;
    const context=canvas.getContext("2d"), pixels=context.createImageData(1024,768);
    let seed=1;
    for(let i=0;i<pixels.data.length;i++) {
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      pixels.data[i]=i%4===3 ? 255 : seed>>>24;
    }
    context.putImageData(pixels,0,0);
    return canvas.toDataURL("image/png");
  });
  assert(noisy.length>maxChartBytes);
  await dialog.getByLabel("OPLAN",{exact:true}).setInputFiles({
    name:"Diagram.png",mimeType:"image/png",buffer:Buffer.from(noisy.split(",")[1],"base64"),
  });
  await dialog.getByText("View chart from OPLAN").click();
  const image=await dialog.locator("img").getAttribute("src");
  assert(image.startsWith("data:image/jpeg;base64,"));
  assert(validChartImage(image));
  await button("Remove OPLAN").click();
  await dialog.getByLabel("Flight assignments",{exact:true}).setInputFiles({
    name:"Roster.csv",mimeType:"text/csv",buffer:Buffer.from(",Alpha,Bravo,Key:\nFLT/CC,Morgan,J. Reed,100s"),
  });
  await page.getByText("Roster.csv").waitFor();
  await button("Preview assignments").click();
  await page.getByText("Check short name").first().waitFor();
  assert(await button("Add assignments to plan").isDisabled());
  await page.getByLabel("I checked the matches",{exact:false}).check();
  assert(await button("Add assignments to plan").isEnabled());
  await button("Back").click();
  await button("Remove spreadsheet").click();
  await dialog.getByLabel("OPLAN",{exact:true}).setInputFiles(doc);
  await page.getByText("Wing OPLAN.docx").waitFor();
  await page.getByLabel("Flight assignments",{exact:true}).setInputFiles(sheet);
  await page.getByText("Flights.xlsx").waitFor();
  const shot=async label=>{
    assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    if(process.env.SHAMROCK_QA_DIR) await page.screenshot({animations:"disabled",path:process.env.SHAMROCK_QA_DIR+"/"+label+".png"});
  };
  await shot("upload");
  await button("Preview assignments").click();
  await page.getByText(/4 positions · 2 matched appointments · 1 vacant · 1 spreadsheet row · 1 to fix/).waitFor();
  await page.getByText("Preview reporting lines").click();
  const outline=dialog.getByRole("list",{name:"OPLAN reporting lines"});
  assert.equal(await outline.getByRole("listitem").count(),4);
  await shot("outline");
  await outline.getByRole("button",{name:/Z. Morgan .*check match/}).click();
  await dialog.getByText(/Same surname in the Directory/).waitFor();
  const match=dialog.getByLabel("Match Z. Morgan",{exact:true});
  assert.equal(await match.inputValue(),"");
  const choice=await match.locator("option").filter({hasText:"Morgan"}).getAttribute("value");
  await match.selectOption(choice);
  await page.getByText(/4 positions · 3 matched appointments/).waitFor();
  await dialog.locator("summary").filter({hasText:"Chief of Wing Plans"}).first().click();
  await dialog.locator("summary").getByText("LLAB Operations",{exact:true}).click();
  await page.getByText(/Duty description reports to/).waitFor();
  assert.equal(await dialog.getByLabel("Reports to",{exact:true}).inputValue(),"job:oplan-1");
  assert(await button("Add assignments to plan").isDisabled());
  await dialog.locator("summary").getByText("LLAB Operations",{exact:true}).click();
  await shot("review");
  await page.setViewportSize({width:390,height:844});
  await shot("mobile");
  await page.getByLabel("I checked the assignments",{exact:false}).check();
  await button("Add assignments to plan").click();
  await page.setViewportSize({width:1366,height:900});
  assert.equal(await page.getByLabel("Flight for Jordan Reed",{exact:true}).inputValue(),"bravo");
  assert.equal(await page.getByLabel("Rank for Jordan Reed",{exact:true}).inputValue(),"C/Col");
  assert.equal(await page.getByLabel("Duty title for Jordan Reed").inputValue(),"Cadet Wing Commander");
  await button("Preview draft chart").click();
  await page.locator('[data-office="job:oplan-2"]').getByText("Taylor Hayes",{exact:false}).waitFor();
  if (process.env.SHAMROCK_QA_DIR) await page.screenshot({animations:"disabled",path:process.env.SHAMROCK_QA_DIR+"/chart-preview.png"});
  await button("Hide draft chart").click();
  await page.getByLabel("Training weeks",{exact:true}).fill("2");
  await page.getByLabel("First training-week Sunday").fill("2027-01-10");
  const proposal=page.waitForRequest(r=>r.url().endsWith("/api/proposals"));
  await button("Review semester plan").click();
  const payload=(await proposal).postDataJSON().payload;
  assert.equal(payload.plan.organization.positions.length,4);
  assert(!JSON.stringify(payload).includes("J. Reed"));
  await button("Apply change").click();
  await button("Check progress for Spring 2027").waitFor({timeout:150000});
  assert.equal((await service.snapshot()).terms.find(t=>t.isCurrent).termId,"fall-2026");
  assert.equal((await local.db.prepare("SELECT COUNT(*) AS n FROM wing_organization_revisions").first()).n,0);
  assert.deepEqual(errors,[]);
  console.log("Verified",url,await page.title(),"DOCX, XLSX, review, mobile and preparation without activation.");
} finally {await browser.close();server.close();await local.dispose();}
