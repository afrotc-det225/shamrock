import assert from "node:assert/strict";
import {maxChartBytes,validChartImage} from "../chart-image.mjs";
import {chromium} from "playwright";
import {zipSync,strToU8} from "fflate";
import {HostedBackend} from "../hosted/backend.mjs";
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
  // Exercise the same limited Directory projection as the hosted Semester page.
  const host=Object.create(HostedBackend.prototype);
  host.identity=()=>local.backend.identity();
  host.post=(path,body)=>local.backend.post(path,body);
  let semesterRead=false;
  await page.route("**/api/state*",async route=>{
    const profile=new URL(route.request().url()).searchParams.get("profile");
    if(profile!=="semester") return route.continue();
    const response=await route.fetch(),data=await response.json();
    delete data.snapshot;
    delete data.reporting;
    data.transport="paged-v1";
    data.manifest=await host.panelManifest();
    data.browse=await host.post("/v1/admin/panel/browse",{...host.identity(),profile});
    data.captureKey="fictional-semester";
    assert(!data.browse.tables.contacts);
    semesterRead=true;
    await route.fulfill({response,status:200,json:data});
  });
  // Exercise the same layout with more rows than can fit on a single screen.
  async function openBoard(options) {
    const board=await browser.newPage(options);
    await board.route("**/api/state*",async route=>{
      const response=await route.fetch(),data=await response.json();
      const snapshot=await service.snapshot();
      const people=Array.from({length:90},(_,i)=>({...snapshot.people[i%4],personId:"sample-"+i,lastName:"Sample "+i,role:""}));
      const flights=["Charlie","Alpha","Bravo","Foxtrot","Echo","Delta"].map(label=>({
        label,flightId:label.toLowerCase(),squadronId:/^[ABC]/.test(label)?"blue":"gold",
      }));
      await route.fulfill({response,json:{...data,snapshot:{...snapshot,people,flights},reporting:{}}});
    });
    board.on("pageerror",e=>errors.push(e.message));
    board.on("console",m=>{if(["warning","error"].includes(m.type()))errors.push(m.text());});
    await board.goto(url);
    await board.getByRole("button",{name:"Plan Flights and Squadrons"}).click();
    await board.getByRole("button",{name:"Balance unassigned (90)"}).waitFor({timeout:12000});
    return board;
  }
  const large=await openBoard({viewport:{width:1280,height:800}});
  const largeAction=name=>large.getByRole("button",{name,exact:true});
  const listsFit=()=>large.locator(".flight-members-list").evaluateAll(lists=>
    lists.length===7 && lists.every(list=>list.scrollHeight<=list.clientHeight+1));
  assert(await listsFit());
  assert.deepEqual(await large.locator(".flight-pile h4").allTextContents(),
    ["Alpha","Bravo","Charlie","Delta","Echo","Foxtrot"].map(f=>f+" Flight"));
  await largeAction("Balance unassigned (90)").click();
  await largeAction("Balance unassigned (0)").waitFor();
  assert.equal(await large.locator(".flight-pile .plan-member").count(),90);

  // Hold a real drag still near each edge. The browser's own scrolling
  // doesn't reach across the fixed dialog header or footer.
  const scroller=large.locator(".semester-import");
  const bounds=await scroller.boundingBox();
  const center=bounds.y+bounds.height/2;
  const alpha=large.getByRole("region",{name:"Alpha Flight"});
  const delta=large.getByRole("region",{name:"Delta Flight"});
  const offset=()=>scroller.evaluate(el=>el.scrollTop);
  async function startDrag(row) {
    const {x,y,width,height}=await row.boundingBox();
    const name=await row.getAttribute("aria-label");
    const mid=x+width/2;
    await large.mouse.move(mid,y+height/2);
    await large.mouse.down();
    await large.mouse.move(mid+12,y+height/2,{steps:4});
    return {mid,name};
  }
  async function checkStopped() {
    const before=await offset();
    await large.evaluate(async()=>{
      for(let n=0;n<3;n++)await new Promise(done=>requestAnimationFrame(done));
    });
    assert.equal(await offset(),before);
  }
  const down=await startDrag(alpha.locator(".plan-member").first());
  await large.mouse.move(down.mid,bounds.y+bounds.height-38);
  await large.waitForFunction(()=>document.querySelector(".semester-import").scrollTop>180,null,{timeout:5000});
  await large.mouse.move(down.mid,center);
  await checkStopped();
  await large.mouse.move(down.mid,bounds.y+bounds.height+15);
  await large.waitForFunction(()=>{
    const el=document.querySelector(".semester-import");
    return el.scrollTop+el.clientHeight>=el.scrollHeight-1;
  },null,{timeout:5000});
  await large.mouse.move(down.mid,center);
  await large.mouse.up();
  await delta.getByRole("button",{name:down.name,exact:true}).waitFor({timeout:3000});
  if(process.env.SHAMROCK_QA_DIR)await large.screenshot({path:process.env.SHAMROCK_QA_DIR+"/drag-to-gold.png"});
  const up=await startDrag(delta.locator(".plan-member").nth(7));
  await large.mouse.move(up.mid,bounds.y-15);
  await large.waitForFunction(()=>document.querySelector(".semester-import").scrollTop<1,null,{timeout:5000});
  await large.mouse.move(up.mid,center+90);
  await large.mouse.up();
  await alpha.getByRole("button",{name:up.name,exact:true}).waitFor({timeout:3000});
  if(process.env.SHAMROCK_QA_DIR)await large.screenshot({path:process.env.SHAMROCK_QA_DIR+"/drag-to-blue.png"});
  const cancelled=await startDrag(alpha.locator(".plan-member").first());
  await large.mouse.move(cancelled.mid,bounds.y+bounds.height-30);
  await large.waitForFunction(()=>document.querySelector(".semester-import").scrollTop>120,null,{timeout:5000});
  await large.keyboard.press("Escape");
  await large.mouse.up();
  await checkStopped();
  assert.equal(await alpha.locator(".plan-member").count(),15);
  assert.equal(await delta.locator(".plan-member").count(),15);
  assert.equal(await large.evaluate(()=>window.scrollY),0);

  // Release while another Flight is still scrolling under the pointer.
  const bravo=large.getByRole("region",{name:"Bravo Flight"});
  const target=await bravo.boundingBox();
  const moving=await startDrag(alpha.locator(".plan-member").nth(4));
  const start=await offset();
  await large.mouse.move(target.x+target.width/2,bounds.y+bounds.height-35);
  await large.waitForFunction(y=>document.querySelector(".semester-import").scrollTop>y+100,start,{timeout:5000});
  await large.mouse.up();
  await bravo.getByRole("button",{name:moving.name,exact:true}).waitFor({timeout:3000});
  await checkStopped();
  assert.equal(await alpha.locator(".plan-member").count(),14);
  assert.equal(await bravo.locator(".plan-member").count(),16);

  for(const width of [1280,390,320]) {
    await large.setViewportSize({width,height:800});
    assert(await listsFit());
    await large.locator(".flight-pile .plan-member").last().scrollIntoViewIfNeeded();
    assert(await large.locator(".semester-import").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  }
  await large.close();
  const mobile=await openBoard({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await checkTouchBoard(mobile);
  await mobile.close();
  await page.goto(url);
  const button=name=>page.getByRole("button",{name,exact:true});
  await page.getByLabel("First training-week Sunday").fill("2027-01-10");
  const firstWeek=page.getByLabel("First training week",{exact:true});
  await page.getByLabel("Training weeks",{exact:true}).fill("16");
  await firstWeek.fill("85");
  await page.getByText("Choose 1 to 20 weeks within TW-1 to TW-99.").waitFor();
  assert.equal(await button("Review semester plan").isEnabled(),false);
  await firstWeek.fill("17");
  await page.getByText("TW-17 to TW-32",{exact:true}).waitFor();
  await button("Save draft").click({timeout:15000});
  await page.locator(".draft-state").filter({hasText:/Saved/}).waitFor({timeout:12000});
  await page.reload();
  await button("Resume draft").waitFor();
  await page.locator(".draft-welcome").getByText("TW-17 to TW-32").waitFor();
  const screenshot=async label=>{if(process.env.SHAMROCK_QA_DIR)await page.screenshot({animations:"disabled",path:process.env.SHAMROCK_QA_DIR+"/"+label+".png"});};
  await screenshot("resume");
  await button("Resume draft").click();
  await page.locator(".draft-state").filter({hasText:/Saved/}).waitFor();
  assert.equal(await firstWeek.inputValue(),"17");
  assert.equal(await page.getByLabel("Training weeks",{exact:true}).inputValue(),"16");
  assert.equal(await page.getByLabel("First training-week Sunday").inputValue(),"2027-01-10");
  await button("Plan Flights and Squadrons").click();
  assert(semesterRead);
  await button("Balance unassigned (4)").waitFor();
  const draft=page.locator("dialog:has(.semester-import)");
  const unassigned=draft.getByRole("region",{name:"Unassigned"});
  const alex=unassigned.getByRole("button",{name:/Alex Morgan/});
  await button("Last name").click();
  const surnames=await unassigned.locator(".plan-name b").allTextContents();
  assert.equal(surnames.length,4);
  assert.deepEqual(surnames,[...surnames].sort());
  await button("AS year").click();
  const badges=unassigned.locator(".plan-year");
  assert.deepEqual(await badges.allTextContents(),["AS400","AS300","AS200","AS100"]);
  assert.equal(await badges.first().evaluate(el=>getComputedStyle(el).backgroundColor),"rgb(52, 78, 102)");
  await button("AS300 1").click();
  assert.deepEqual(await badges.allTextContents(),["AS300"]);
  await button("All years").click();
  await alex.dragTo(draft.getByRole("region",{name:"Bravo Flight"}).locator("header"));
  await button("Balance unassigned (3)").waitFor();
  await button("Undo").click();
  await alex.dragTo(button("Assign Alpha Flight Commander"));
  await button("Alpha Flight Commander, Alex Morgan").waitFor();
  await button("Assign Alpha Flight Deputy").click();
  await page.getByLabel("Search cadets").press("Escape");
  await button("Alpha Flight Commander, Alex Morgan").waitFor();
  assert.equal(await page.getByRole("dialog").count(),1);
  await button("Assign Alpha Flight Deputy").click();
  await page.getByLabel("Search cadets").fill("Hayes");
  await button("Assign Taylor Hayes").click();
  await button("Alpha Flight Deputy, Taylor Hayes").waitFor();
  const alphaCard=draft.getByRole("region",{name:"Alpha Flight",exact:true});
  await button("Add cadet to Alpha Flight").hover();
  const gaps=await alphaCard.evaluate(card=>{
    const box=s=>card.querySelector(s).getBoundingClientRect();
    return [box(".member-add").top-box(".flight-slots").bottom,box(".flight-composition").top-box(".member-add").bottom];
  });
  assert(gaps.every(n=>n>=5));
  if(process.env.SHAMROCK_QA_DIR) await alphaCard.screenshot({path:process.env.SHAMROCK_QA_DIR+"/padded-flight.png"});
  await button("Remove Alpha Flight Deputy").click();
  await button("Assign Alpha Flight Deputy").waitFor();
  await button("Undo").click();
  await button("Alpha Flight Deputy, Taylor Hayes").waitFor();
  await button("Undo").click();
  await button("Undo").click();
  await alex.click();
  await button("Abroad").click();
  await button("Excluded 1").click();
  await button("Restore Alex Morgan").click();
  await button("Balance unassigned (4)").waitFor();
  await alex.click();
  await button("Inactive").click();
  await button("Balance unassigned (3)").waitFor();
  await button("Undo").click();
  await button("Balance unassigned (4)").waitFor();
  await button("Undo").click();
  await button("Undo").click();
  await button("Close editor").click();
  await button("Plan Flights and Squadrons").click();
  await alex.click();
  await button("Other").click();
  await button("Balance unassigned (3)").click();
  await button("Close editor").click();
  await button("Save and close").click();
  await page.getByText("Review assignments before preparing this semester.").waitFor({timeout:12000});
  assert(await button("Review semester plan").isDisabled());
  await page.reload();
  await button("Resume draft").click();
  await button("Balance unassigned (0)").waitFor();
  await button("Excluded 1").click();
  await button("Restore Alex Morgan").waitFor();
  await button("Close editor").click();
  await button("Remove import").click();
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
  await button("Wing diagram").click();
  const image=await dialog.locator("img").getAttribute("src");
  assert(image.startsWith("data:image/jpeg;base64,"));
  assert(validChartImage(image));
  await button("Zoom in").click();
  await page.getByText("200%",{exact:true}).waitFor();
  await page.keyboard.press("Escape");
  await button("Remove OPLAN").click();
  await dialog.getByLabel("Flight assignments",{exact:true}).setInputFiles({
    name:"Roster.csv",mimeType:"text/csv",buffer:Buffer.from(",Alpha,Bravo,Key:\nFLT/CC,Morgan,J. Reed,100s"),
  });
  await page.getByText("Roster.csv").waitFor();
  await button("Match columns").click();
  await page.getByRole("radio",{name:"Flight, Skip",exact:true}).check();
  await page.getByRole("dialog",{name:"Match columns"}).getByRole("button",{name:"Cancel"}).click();
  await button("Match columns").click();
  assert(await page.getByRole("radio",{name:"Flight, Flight",exact:true}).isChecked());
  await screenshot("matching-columns");
  await button("Apply columns").click();
  await button("Preview assignments").click();
  await page.getByText("Check short name").first().waitFor();
  await button("Flights 2 unassigned").click();
  await button("Alpha Flight Commander, Alex Morgan").waitFor();
  await button("Bravo Flight Commander, Jordan Reed").waitFor();
  assert.equal(await page.locator(".flight-pile .plan-member").count(),0);
  assert(await button("Add assignments to plan").isDisabled());
  await page.getByLabel("I checked the matches",{exact:false}).check();
  assert(await button("Add assignments to plan").isEnabled());
  await button("Back").click();
  await button("Remove spreadsheet").click();
  const officeXml=documentXml.replace("</w:tbl>",[
    ["225 OG/OGV","Chief of Operations Group Evaluations"],
    ["225 OG/OGV","Deputy of Operations Group Evaluations"],
    ["225 MSS/LRU","Logistics - Uniform"],
    ["Blue Sq/DOAU","Alpha Flight Uniform Officer"],
  ].map(row=>"<w:tr>"+[...row,"TBD","TBD"].map(c=>"<w:tc><w:p><w:t>"+c+"</w:t></w:p></w:tc>").join("")+"</w:tr>").join("")+
    "</w:tbl><w:p><w:t>3.5.5. Deputy, Operations Group Evaluator (225 OG/OGVD). The 225 OG/OGVD reports to the 225 OG/OGV.</w:t></w:p>"+
    "<w:p><w:t>3.6.2. Flight Uniform Officer (DOAU, DOBU). The DOAU and DOBU report to 225 MSS/LRU.</w:t></w:p>");
  await dialog.getByLabel("OPLAN",{exact:true}).setInputFiles({...doc,name:"Office symbols.docx",
    buffer:Buffer.from(zipSync({"word/document.xml":strToU8(officeXml)}))});
  await page.getByText("Office symbols.docx").waitFor();
  await button("Preview assignments").click();
  const positionEditor=page.locator("dialog:has(.assignment-editor)");
  await page.getByRole("button",{name:/^Edit Deputy, Operations Group Evaluations/}).click();
  assert.equal(await positionEditor.getByLabel("Office symbol").inputValue(),"225 OG/OGVD");
  assert.equal(await positionEditor.getByLabel("Reports to",{exact:true}).inputValue(),"job:oplan-4");
  await positionEditor.getByRole("button",{name:"Cancel"}).click();
  await page.getByRole("button",{name:/^Edit Alpha Flight Uniform Officer/}).click();
  assert.equal(await positionEditor.getByLabel("Reports to",{exact:true}).inputValue(),"alpha");
  await positionEditor.getByText(/Duty description reports to 225 MSS\/LRU/).waitFor();
  await positionEditor.getByRole("button",{name:"Cancel"}).click();
  await button("Back").click();
  await button("Remove OPLAN").click();
  // A drop on a vacant OPLAN seat must change that seat, not just membership.
  const vacant=documentXml.replace("LLAB Operations Advising Team","Alpha Flight Commander").replace("J. Reed","TBD")
    .replace("</w:body>",'<w:p><w:t>Wing organizational chart</w:t><w:blip embed="a"/></w:p>'+
      '<w:p><w:t>Flight organizational chart</w:t><w:blip embed="b"/></w:p></w:body>');
  const relations='<Relationships><Relationship Id="a" Target="media/chart.jpg"/>'+
    '<Relationship Id="b" Target="media/chart.jpg"/></Relationships>';
  await dialog.getByLabel("OPLAN",{exact:true}).setInputFiles({...doc,name:"Vacancy.docx",
    buffer:Buffer.from(zipSync({"word/document.xml":strToU8(vacant),
      "word/_rels/document.xml.rels":strToU8(relations),"word/media/chart.jpg":Buffer.from(image.split(",")[1],"base64")}))});
  await page.getByText("Vacancy.docx").waitFor();
  await button("Flight diagram").waitFor();
  const readDiagram=page.getByLabel(/Read the Wing and Flight diagrams/);
  if(await readDiagram.count()) await readDiagram.uncheck();
  await button("Preview assignments").click();
  await page.getByRole("button",{name:/^Review [0-9]/}).click();
  await dialog.getByRole("heading",{name:"Corrections and source notes"}).waitFor();
  await dialog.locator(".previous-duties").getByText("Jordan Reed").waitFor();
  assert.equal(await dialog.locator("details,summary").count(),0);
  await screenshot("assignment-review");
  await page.setViewportSize({width:390,height:844});
  await page.getByRole("dialog",{name:/Assignment Review/}).getByRole("button",{name:"Add assignments to plan"}).waitFor();
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  await screenshot("assignment-review-mobile");
  await button("Flight diagram").click();
  await page.getByRole("img",{name:"Flight diagram from the OPLAN"}).waitFor();
  await page.keyboard.press("Escape");
  await page.setViewportSize({width:1366,height:900});
  await button("Flights 4 unassigned").click();
  await alex.dragTo(button("Assign Alpha Flight Commander"));
  await button("Alpha Flight Commander, Alex Morgan").waitFor();
  await button("Leadership").click();
  await page.getByRole("button",{name:/Edit Alpha Flight Commander/}).getByText(/Alex Morgan/).waitFor();
  await button("Flights 3 unassigned").click();
  await button("Undo").click();
  await button("Assign Alpha Flight Commander").waitFor();
  await button("Back").click();
  await button("Remove OPLAN").click();
  await dialog.getByLabel("OPLAN",{exact:true}).setInputFiles(doc);
  await page.getByText("Wing OPLAN.docx").waitFor();
  await button("Preview assignments").click();
  await button("Flights 4 unassigned").waitFor();
  await button("Back").click();
  await page.getByLabel("Flight assignments",{exact:true}).setInputFiles(sheet);
  await page.getByText("Flights.xlsx").waitFor();
  const shot=async label=>{
    assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    if(process.env.SHAMROCK_QA_DIR) await page.screenshot({animations:"disabled",path:process.env.SHAMROCK_QA_DIR+"/"+label+".png"});
  };
  await shot("upload");
  await button("Preview assignments").click();
  for(const label of ["4 positions","2 matched appointments","1 vacant","1 spreadsheet row","1 to fix"])
    await dialog.getByText(label,{exact:true}).waitFor();
  const editor=page.locator("dialog:has(.assignment-editor)");
  const panel=page.locator("dialog:has(.semester-import)");
  const office=title=>panel.getByRole("button",{name:new RegExp("^Edit "+title)});
  assert(await panel.evaluate(el=>el.clientWidth>=innerWidth-2));
  assert.equal(await panel.locator(".review-job").count(),4);
  assert.equal(await panel.locator('[data-flag="issue"]').count(),1);
  await shot("outline");
  // Incomplete matches can be shared, but the shared draft never grants review.
  await button("Save shared draft").click();
  await panel.locator(".draft-state").filter({hasText:/Saved/}).waitFor({timeout:12000});
  await page.reload();
  await button("Resume draft").click();
  await panel.locator('[data-flag="issue"]').waitFor();
  assert.equal(await panel.getByText("1 spreadsheet row",{exact:true}).count(),1);
  assert(await button("Add assignments to plan").isDisabled());
  await office("Chief of Wing").click();
  await editor.getByText(/Same surname in the Directory/).waitFor();
  assert.equal(await editor.locator("option").filter({hasText:"Morgan"}).count(),0);
  await editor.getByText("No match selected").waitFor();
  if(process.env.SHAMROCK_QA_DIR)await page.screenshot({animations:"disabled",path:process.env.SHAMROCK_QA_DIR+"/match.png"});
  await editor.getByRole("button",{name:/Alex Morgan/}).click();
  await editor.getByLabel("Search cadets").fill("Hayes");
  await editor.getByRole("button",{name:/Taylor Hayes/}).waitFor();
  await editor.getByLabel("Search cadets").fill("");
  await button("Save position").click();
  await button("Close editor").click();
  await button("Keep editing").click();
  await dialog.getByText("3 matched appointments",{exact:true}).waitFor();
  await office("LLAB Operations$").click();
  await editor.getByText(/Duty description reports to/).waitFor();
  assert.equal(await editor.getByLabel("Reports to",{exact:true}).inputValue(),"job:oplan-1");
  await editor.getByRole("button",{name:"Cancel"}).click();
  assert(await button("Add assignments to plan").isDisabled());
  await shot("review");
  const flights=panel.getByRole("button",{name:/^Flights .*unassigned/});
  await flights.click();
  const pile=label=>panel.getByRole("region",{name:label,exact:true});
  const member=(label,person)=>pile(label).getByRole("button",{name:new RegExp(person)});
  await member("Bravo Flight","Jordan Reed").waitFor();
  await member("Unassigned","Taylor Hayes").waitFor();
  await button("Balance unassigned (3)").click();
  assert.equal(await pile("Alpha Flight").locator(".flight-members-list button").count(),2);
  assert.equal(await pile("Bravo Flight").locator(".flight-members-list button").count(),2);
  await member("Alpha Flight","Taylor Hayes").click();
  await button("Swap").click();
  await button("Swap with Jordan Reed").click();
  await member("Alpha Flight","Jordan Reed").waitFor();
  await button("Undo").click();
  await member("Bravo Flight","Jordan Reed").waitFor();
  await member("Alpha Flight","Taylor Hayes").click();
  await button("Bravo Flight 2").click();
  await member("Bravo Flight","Taylor Hayes").waitFor();
  await button("Undo").click();
  await shot("board");
  await button("Edit Flights and Squadrons").click();
  const squadron=panel.getByLabel("Blue Squadron",{exact:true}).and(panel.locator("input"));
  await squadron.fill("Sky");
  await squadron.blur();
  await panel.getByRole("heading",{name:/Sky Squadron/}).waitFor();
  const rename=panel.getByLabel("Alpha Flight",{exact:true}).and(panel.locator("input"));
  await rename.fill("Aurora");
  await rename.blur();
  await pile("Aurora Flight").waitFor();
  const include=panel.locator(".flight-rename").filter({hasText:"Alpha Flight"}).getByRole("checkbox");
  await include.uncheck();
  await member("Unassigned","Taylor Hayes").waitFor();
  await include.check();
  await button("Done editing").click();
  await member("Aurora Flight","Taylor Hayes").dragTo(button("Assign Aurora Flight Deputy"));
  await button("Aurora Flight Deputy, Taylor Hayes").waitFor();
  await page.setViewportSize({width:390,height:844});
  await panel.getByRole("heading",{name:"Spring 2027 Flight Assignments"}).waitFor();
  await button("Save shared draft").click();
  await panel.locator(".draft-state").filter({hasText:/Saved/}).waitFor({timeout:12000});
  const saveWidth=async()=>button("Save shared draft").evaluate(btn=>btn.clientWidth);
  assert(await saveWidth()>110);
  await shot("mobile-board");
  await page.setViewportSize({width:320,height:700});
  assert(await saveWidth()>110);
  await shot("narrow-board");
  await page.setViewportSize({width:390,height:844});
  await page.reload();
  await button("Resume draft").waitFor();
  await screenshot("resume-mobile");
  await button("Plan Flights and Squadrons").click();
  await button("Aurora Flight Deputy, Taylor Hayes").waitFor();
  await member("Bravo Flight","Jordan Reed").waitFor();
  assert.equal(await page.getByLabel("I checked the assignments",{exact:false}).isChecked(),false);
  assert.equal((await local.db.prepare("SELECT COUNT(*) AS n FROM term_transitions").first()).n,0);
  assert.equal((await local.db.prepare("SELECT COUNT(*) AS n FROM wing_organization_revisions").first()).n,0);
  await button("Leadership").click();
  await shot("mobile");
  await button("View Aurora Flight roster").click();
  await page.locator(".org-roster-branch").getByText(/Casey Brooks/).waitFor();
  await page.getByLabel("I checked the assignments",{exact:false}).check();
  await button("Add assignments to plan").click();
  await page.setViewportSize({width:1366,height:900});
  assert.equal(await page.getByLabel("Flight for Jordan Reed",{exact:true}).inputValue(),"bravo");
  assert.equal(await page.getByLabel("Rank for Jordan Reed",{exact:true}).inputValue(),"C/Col");
  assert.equal(await page.getByLabel("Duty title for Jordan Reed").inputValue(),"Cadet Wing Commander");
  assert.equal(await page.getByLabel("Duty title for Taylor Hayes").inputValue(),"LLAB Operations; Aurora Deputy Flight Commander");
  await button("Preview draft chart").click();
  await page.locator('[data-office="job:oplan-2"]').getByText("Taylor Hayes",{exact:false}).waitFor();
  if (process.env.SHAMROCK_QA_DIR) await page.screenshot({animations:"disabled",path:process.env.SHAMROCK_QA_DIR+"/chart-preview.png"});
  await button("Hide draft chart").click();
  await firstWeek.fill("17");
  await page.getByLabel("Training weeks",{exact:true}).fill("16");
  await page.getByLabel("First training-week Sunday").fill("2027-01-10");
  const proposal=page.waitForRequest(r=>r.url().endsWith("/api/proposals"));
  await button("Review semester plan").click();
  const request=await proposal;
  const response=await request.response();
  assert.equal(response.status(),200,(await response.text()).slice(0,300));
  const payload=request.postDataJSON().payload;
  assert.equal(payload.plan.schedule.firstTrainingWeek,17);
  assert.equal(payload.plan.schedule.weeks,16);
  assert.equal(payload.plan.organization.positions.length,4);
  assert(payload.plan.people.some(p=>p.role==="LLAB Operations; Alpha Deputy Flight Commander" && p.flightId==="alpha"));
  assert.equal(payload.plan.flightPlan.flights[0].label,"Aurora");
  assert.equal(payload.plan.flightPlan.squadrons[0].label,"Sky");
  assert(!JSON.stringify(payload).includes("J. Reed"));
  const review=page.getByRole("dialog",{name:"Spring 2027 Review"});
  await review.waitFor();
  await review.getByText("TW-17 to TW-32 starting Jan 10, 2027").waitFor();
  assert.equal(await review.locator("tbody tr").count(),payload.plan.people.length);
  assert.match(await review.locator("tbody").innerText(),/LLAB Operations; Aurora Deputy Flight Commander/);
  assert.doesNotMatch(await review.locator("td[data-label='Duty title'] > span").allTextContents().then(rows=>rows.join(" ")),/Alpha Deputy Flight Commander/);
  assert.doesNotMatch(await review.innerText(),/flight:legacy:|Appointment|Blank/);
  assert(await review.locator("del").count()>0);
  await screenshot("semester-confirm");
  const searchReview=review.getByRole("searchbox");
  await searchReview.fill("LLAB Operations");
  assert(await review.locator("tbody tr").count()>0);
  await searchReview.fill("");
  await review.getByRole("button",{name:/^Unassigned/}).click();
  assert.equal(await review.locator("tbody td[data-warning=true]").count(),await review.locator("tbody tr").count());
  await review.getByRole("button",{name:/^All/}).click();
  await page.setViewportSize({width:375,height:760});
  assert(await review.evaluate(d=>d.scrollWidth<=d.clientWidth+1 && d.querySelector("footer").getBoundingClientRect().bottom<=innerHeight+1));
  await screenshot("semester-confirm-mobile");
  await page.setViewportSize({width:1366,height:900});
  await button("Prepare semester").click();
  await button("Check progress for Spring 2027").waitFor({timeout:150000});
  await button("Check progress for Spring 2027").click();
  await page.locator(".semester-progress").getByText("TW-17 to TW-32 starting Jan 10, 2027").waitFor();
  await button("Review cancellation").click();
  await page.getByRole("dialog").getByText("TW-17 to TW-32",{exact:true}).waitFor();
  await button("Cancel preparation").waitFor();
  await button("Back").click();
  assert.equal((await service.snapshot()).terms.find(t=>t.isCurrent).termId,"fall-2026");
  assert.equal((await local.db.prepare("SELECT COUNT(*) AS n FROM wing_organization_revisions").first()).n,0);
  assert.deepEqual(errors,[]);
  console.log("Verified",url,await page.title(),"DOCX, XLSX, review, mobile and preparation without activation.");
} finally {await browser.close();server.close();await local.dispose();}

async function checkTouchBoard(mobile) {
  const action=name=>mobile.getByRole("button",{name,exact:true});
  const cdp=await mobile.context().newCDPSession(mobile);
  const send=(type,...points)=>cdp.send("Input.dispatchTouchEvent",{type,touchPoints:points.map(({x,y},id)=>({x,y,id}))});
  const centerOf=async row=>{
    const b=await row.boundingBox();
    return {x:b.x+b.width/2,y:b.y+b.height/2};
  };
  const pool=mobile.getByRole("region",{name:"Unassigned"});
  const scroller=mobile.locator(".semester-import");
  const ghost=mobile.locator(".flight-touch-preview");
  const snap=async title=>{if(process.env.SHAMROCK_QA_DIR)await mobile.screenshot({path:process.env.SHAMROCK_QA_DIR+"/"+title+".png"});};
  const first=pool.locator(".plan-member").first();
  const dialogs=()=>mobile.getByRole("dialog").count();
  async function lift(row) {
    const p=await centerOf(row);
    await send("touchStart",p);
    await ghost.waitFor({state:"visible",timeout:2500});
    return p;
  }
  const moveTo=p=>send("touchMove",p);
  const endTouch=()=>send("touchEnd");
  const resetTop=async()=>{
    // A fast swipe can keep scrolling after touchEnd. Wait for it to stop
    // before starting a separate long press on the first cadet.
    await scroller.evaluate(el=>new Promise(resolve=>{
      let top=el.scrollTop, stable=0;
      const tick=()=>{
        stable=el.scrollTop===top ? stable+1 : 0;
        top=el.scrollTop;
        if(stable<4)requestAnimationFrame(tick);
        else {el.scrollTo({top:0,behavior:"instant"});requestAnimationFrame(()=>resolve());}
      };
      requestAnimationFrame(tick);
    }));
    assert.equal(await scroller.evaluate(el=>el.scrollTop),0);
  };
  const visibleRow=async row=>row.evaluate(el=>el.scrollIntoView({block:"center"}));
  const checkReleased=async()=>{
    await ghost.waitFor({state:"hidden",timeout:2000});
    assert.equal(await dialogs(),1);
    assert.equal(await mobile.locator("[data-target=true],[data-lifted=true]").count(),0);
  };
  const holdAtEdge=async(target,down)=>{
    await moveTo({x:195,y:down?803:25});
    await mobile.waitForFunction(({el,down})=>{
      const b=el.getBoundingClientRect();
      return down?b.top<360:b.top>270;
    },{el:await target.elementHandle(),down},{timeout:12000});
    await moveTo({x:194,y:438});
  };

  // A tap opens the picker. A swipe and an unmoved hold leave the roster alone.
  await first.tap();
  await mobile.getByRole("button",{name:"Swap",exact:true}).waitFor({timeout:2500});
  await mobile.keyboard.press("Escape");
  const p=await centerOf(first);
  await send("touchStart",p);
  await moveTo({x:p.x,y:p.y-45});
  await moveTo({x:p.x,y:p.y-145});
  await mobile.waitForFunction(()=>document.querySelector(".semester-import").scrollTop>60,null,{timeout:3000});
  await endTouch();
  await checkReleased();
  await resetTop();
  await lift(first);
  await endTouch();
  await checkReleased();
  assert.equal(await pool.locator(".plan-member").count(),90);

  // Cross the full unassigned list, then move between Squadrons.
  const alpha=mobile.getByRole("region",{name:"Alpha Flight"});
  const delta=mobile.getByRole("region",{name:"Delta Flight"});
  const who=await first.getAttribute("aria-label");
  await lift(first);
  await holdAtEdge(alpha,true);
  await moveTo(await centerOf(action("Add cadet to Alpha Flight")));
  await ghost.getByText("Alpha Flight",{exact:true}).waitFor({timeout:2000});
  await snap("touch-alpha");
  await endTouch();
  await checkReleased();
  const member=alpha.getByRole("button",{name:who,exact:true});
  await member.waitFor({timeout:2500});
  assert.equal(await pool.locator(".plan-member").count(),89);
  await action("Balance unassigned (89)").tap();
  await action("Balance unassigned (0)").waitFor({timeout:3000});
  await visibleRow(member);
  await lift(member);
  await holdAtEdge(delta,true);
  const commander=action("Assign Delta Flight Commander");
  await moveTo(await centerOf(commander));
  await ghost.getByText("Assign Delta Flight Commander").waitFor({timeout:2000});
  await snap("touch-commander");
  await endTouch();
  await checkReleased();

  const assigned=action("Delta Flight Commander, "+who.split(",")[0]);
  await assigned.waitFor({timeout:3000});

  // Occupied seats, extra touches and a cancelled drag must not move anyone.
  const returning=delta.locator(".plan-member").first();
  await visibleRow(assigned);
  await lift(returning);
  await moveTo(await centerOf(assigned));
  assert(!await mobile.locator("[data-target=true]").count());
  await endTouch();
  await checkReleased();
  assert(await assigned.isVisible());
  await visibleRow(returning);
  const held=await lift(returning);
  await send("touchStart",held,{x:held.x+40,y:held.y+40});
  await send("touchCancel");
  await checkReleased();
  await lift(returning);
  await holdAtEdge(alpha,false);
  await moveTo(await centerOf(action("Add cadet to Alpha Flight")));
  await ghost.getByText("Alpha Flight",{exact:true}).waitFor({timeout:2000});
  await send("touchCancel");
  await checkReleased();
  assert.equal(await alpha.locator(".plan-member").count(),14);
  assert.equal(await delta.locator(".plan-member").count(),15);
  assert.equal(await mobile.evaluate(()=>window.scrollY),0);
}
