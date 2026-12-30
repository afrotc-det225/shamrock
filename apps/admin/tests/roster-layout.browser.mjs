import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import { chromium } from "playwright";
import { createLocalBackend } from "../backend.mjs";
import { AdminService } from "../service.mjs";
import { createPanelServer } from "../server.mjs";

const local = await createLocalBackend();
const service = new AdminService(local.backend);
const server = createPanelServer(service);
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const browser = await chromium.launch(process.env.SHAMROCK_CHROMIUM_PATH
  ? { executablePath:process.env.SHAMROCK_CHROMIUM_PATH } : {});
try {
  const page = await browser.newPage({viewport:{width:1440,height:850}});
  const snapshot = await service.snapshot();
  const photoUrl = "https://drive.google.com/open?id=fixture0&resourcekey=test";
  const person = snapshot.people[0];
  await local.db.prepare("UPDATE directory_profiles SET photo_link=? WHERE person_id=?").bind(photoUrl, person.personId).run();
  const browse = await local.backend.post("/v1/admin/panel/browse", {...local.backend.identity(), profile:"cadets"});
  const row = JSON.parse(browse.tables.people).find(fields => fields[0] === person.personId);
  assert.equal(row.at(-1), photoUrl);
  const people = Array.from({length:55}, (_, i) => ({
    ...snapshot.people[0], personId:"test-"+i, firstName:"Sample", lastName:i===49 ? "Cadet-With-A-Long-Hyphenated-Family-Name" : "Cadet "+i,
    role:i===0 ? "Chief, Operations Group Evaluations" : i>=40 ? "MSS - "+(i===49 ? "ExtendedOperationalCoordinationAssignment" : "Support office "+i) : snapshot.people[0].role,
    afsc:i === 0 ? "14N, Intelligence" : "13N",
    flightPathStatus:"Active 3/4", photoLink:i < 2 ? "https://drive.google.com/open?id=fixture"+i+"&resourcekey=test" : "",
  }));
  const contacts = people.map(p => ({...snapshot.leadership[0], ...p, contactId:"contact-"+p.personId}));
  const alignedStaff = [
    ["Training Coordinator","Commander"], ["Training Assistant","Training Coordinator"],
    ["Staff Assistant","Commander"], ["Office Assistant","Staff Assistant"],
    ["Officer Accessions Instruction","Operations Officer"],
  ].map(([role,reportsTo],i)=>({contactId:"office-"+i,role,reportsTo,lastName:"Sample",active:true}));
  let leadership = [...contacts,...alignedStaff];
  const largeStaff = [...contacts];
  for(let i=0;i<9;i++) largeStaff.push({contactId:"staff-"+i,role:"Instructor "+i,lastName:"Example",reportsTo:"Commander",active:true});
  largeStaff.push({contactId:"training",role:"Training Coordinator",lastName:"Sample",reportsTo:"Operations Officer",active:true});
  largeStaff.push({contactId:"education",role:"Education Officer",lastName:"Sample",reportsTo:"Operations Officer",active:true});
  largeStaff.push({contactId:"assistant",role:"Training Assistant",lastName:"Sample",reportsTo:"Training Coordinator",active:true});
  await page.route("**/api/state*", route => route.fulfill({json:{
    snapshot:{...snapshot, access:{...snapshot.access,capabilities:{fullSnapshot:true,canViewAs:true}},
      people:[...people.map((p,i)=>({...p,flightId:i%2 ? "blue-flight" : "gold-flight"})),
        ...["Dropped","Inactive","Commissioned"].map(status=>({...people[0],personId:"former-"+status,lastName:status,flightPathStatus:status,flightId:null,photoLink:"",role:""}))], leadership,
      flights:[{flightId:"blue-flight",label:"Alpha",squadronId:"blue"},{flightId:"gold-flight",label:"Delta",squadronId:"gold"}],
      squadrons:[{squadronId:"blue",label:"Blue"},{squadronId:"gold",label:"Gold"}]}, reporting:{}, history:[], meta:{hosted:true},
  }}));
  let rejectedRequest,roleSave;
  let organization={canEdit:true,version:0,termId:"fixture-term",positions:[]};
  await page.route("**/api/wing-organization",route=>{
    if (route.request().method()==="POST") {
      const payload=route.request().postDataJSON();
      assert.equal(payload.expectedVersion,organization.version);
      assert.equal(payload.termId,organization.termId);
      assert.ok(payload.requestId);
      if (organization.version===1 && !rejectedRequest) {
        rejectedRequest=payload.requestId;
        return route.fulfill({status:503,json:{error:{message:"Test interruption"}}});
      }
      if (organization.version===1 && rejectedRequest) assert.equal(payload.requestId,rejectedRequest);
      if (payload.assignments) {
        roleSave=payload;
        for (const change of payload.assignments) {
          const p=people.find(x=>x.personId===change.personId);
          p.role=change.role;
          p.version++;
        }
      }
      organization={...organization,version:organization.version+1,positions:payload.positions};
    }
    return route.fulfill({json:organization});
  });
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><circle cx="24" cy="24" r="18"/></svg>';
  await page.route("https://drive.google.com/thumbnail?*", route => {
    const params = new URL(route.request().url()).searchParams;
    assert.equal(params.get("resourcekey"),"test");
    assert.equal(params.get("id"), "fixture1");
    return route.abort();
  });
  await page.route("**/api/directory/photo?*", route => {
    const params = new URL(route.request().url()).searchParams;
    assert.equal(params.get("person"), params.get("file") === "fixture0" ? "test-0" : "test-1");
    return params.get("file") === "fixture0" ? route.fulfill({contentType:"image/svg+xml",body:svg}) : route.abort();
  });
  const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  for (const path of ["cadets","leadership"]) {
    await page.goto(`http://127.0.0.1:${server.address().port}/${path}`);
    if(path==="leadership") {
      await page.getByRole("heading",{name:"Cadet Wing Organization"}).waitFor();
      const region=page.getByRole("region",{name:"Cadet Wing organization"});
      async function assertChartFits(){
        await settle();
        const layout=await region.evaluate(el=>{
          const cards=[...el.querySelectorAll(".command-office")].map(n=>n.getBoundingClientRect()).filter(r=>r.width && r.height);
          const overlap=cards.some((a,i)=>cards.slice(i+1).some(b=>
            Math.min(a.right,b.right)-Math.max(a.left,b.left)>1 && Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1));
          const truncated=[...el.querySelectorAll(".command-office button,.command-office strong")].some(n=>
            n.clientWidth && n.scrollWidth>n.clientWidth+1);
          return {overlap,truncated,pageOverflow:document.documentElement.scrollWidth>innerWidth};
        });
        assert.deepEqual(layout,{overlap:false,truncated:false,pageOverflow:false});
      }
      async function wingLayout(){
        await settle();
        return region.locator('.org-root:has([data-office="wing"]) + ul').evaluate(list=>{
          const root=list.getBoundingClientRect();
          return [...list.querySelectorAll("[data-office]")].map(office=>{
            const r=office.getBoundingClientRect();
            return [office.dataset.office,Math.round(r.left-root.left),Math.round(r.top-root.top),Math.round(r.width)];
          });
        });
      }
      async function assertReportSpace(){
        const rows=await region.locator('.org-canvas > .org-fork[data-tier="1"]').evaluate(list=>
          [...list.children].map(branch=>{
            const head=branch.querySelector(":scope > .org-post").getBoundingClientRect();
            const fork=branch.querySelector(':scope > .org-fork');
            if(!fork) return {head:head.toJSON()};
            const box=fork.getBoundingClientRect();
            return {head:head.toJSON(),box:box.toJSON(),
              stem:head.left+parseFloat(getComputedStyle(branch.querySelector(":scope > .org-post"),"::after").left)};
          }));
        let reused=false;
        for(const [i,row] of rows.entries()){
          if(!row.box) continue;
          assert(Math.abs(row.stem-(row.head.left+row.head.width/2))<2,"Reporting line starts below its parent");
          if(i && !rows[i-1].box){
            assert(row.box.left<row.head.left-10,"Reports can use the space below a shorter neighbor");
            reused=true;
          }
          if(i+1<rows.length && !rows[i+1].box){
            assert(row.box.right>row.head.right+10,"Reports can use space to the right as well");
            reused=true;
          }
        }
        assert(reused,"Fixture includes adjacent short and deep branches");
      }
      async function assertConnectedRails(){
        const chart=region.locator(".org-canvas");
        await page.evaluate(async()=>{ await document.fonts.ready; });
        await settle();
        const png=(await chart.screenshot({style:".mobile-bar {visibility:hidden}"})).toString("base64");
        const failures=await chart.evaluate(async(el,image)=>{
          const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(image),c=>c.charCodeAt(0))],{type:"image/png"}));
          const canvas=document.createElement("canvas");
          canvas.width=bitmap.width; canvas.height=bitmap.height;
          const context=canvas.getContext("2d");
          context.drawImage(bitmap,0,0);
          const {data}=context.getImageData(0,0,canvas.width,canvas.height);
          // The screenshot includes the pixel containing the top-left edge
          // when the chart starts partway through a device pixel.
          const bounds=el.getBoundingClientRect();
          const origin={left:Math.floor(bounds.left),top:Math.floor(bounds.top),width:bounds.width};
          const isLine=(x,y)=>{
            const i=4*(y*canvas.width+x);
            return data[i]===82 && data[i+1]===111 && data[i+2]===136;
          };
          const missing=[];
          const stacked=getComputedStyle(el).getPropertyValue("--stack-indent");
          const x=node=>node.getBoundingClientRect().left-origin.left;
          const y=node=>node.getBoundingClientRect().top-origin.top;
          const bottom=node=>node.getBoundingClientRect().bottom-origin.top;
          const line=(start,end,axis,horizontal)=>[-1,0,1].some(offset=>{
            for(let step=Math.ceil(start);step<Math.floor(end);step++) {
              const fixed=Math.round(axis)+offset;
              if(!isLine(horizontal ? step : fixed,horizontal ? fixed : step))return false;
            }
            return true;
          });
          if(stacked) {
            for(const list of el.querySelectorAll(".org-fork,.org-rail")) {
              const items=[...list.children].filter(item=>item.getBoundingClientRect().height).sort((a,b)=>y(a)-y(b));
              if(!items.length)continue;
              const spine=x(items[0]);
              const elbows=items.map(item=>y(item)+parseFloat(getComputedStyle(item,"::after").top));
              const continuesToWing=list.matches(".cadre-main > .cadre-reports > .org-rail");
              const top=list.matches(".sibling-rail") ?
                y(list.parentElement)+parseFloat(getComputedStyle(list.parentElement,"::after").top) : y(list);
              if(!line(top,elbows.at(-1),spine,false))missing.push({
                issue:"broken spine",list:list.className,first:items[0].innerText.split("\n")[0],
              });
              for(const [index,item] of items.entries()) {
                const card=item.querySelector(":scope > .org-post > .command-office, :scope > .sibling-rail, :scope > .command-office");
                if(!card || !line(spine,x(card),elbows[index],true))missing.push("missing elbow for "+(item.dataset.branch || card?.textContent.trim()));
              }
              if(!continuesToWing && elbows.at(-1)+5<bottom(items.at(-1)) &&
                [-1,0,1].some(offset=>isLine(Math.round(spine)+offset,Math.round(elbows.at(-1)+4))))
                missing.push("spine extends past the last report in "+list.className);
            }
          } else {
            // Follow a single column of painted pixels from the bottom of the
            // parent through the final elbow. A stepped join fails this check.
            for(const list of el.querySelectorAll(".org-post + .org-rail")) {
              if(!list.offsetWidth)continue;
              const parent=list.previousElementSibling.querySelector(".command-office");
              const spine=x(list.firstElementChild);
              const cards=[...list.children].map(li=>li.querySelector(":scope > .org-post > .command-office"));
              const center=card=>(y(card)+bottom(card))/2;
              if(spine<x(parent)+4 || !line(bottom(parent),center(cards.at(-1))-1,spine,false))
                missing.push("Broken or misaligned line under "+parent.dataset.office);
              for(const card of cards){
                if(!line(spine,x(card),center(card)-.5,true))missing.push("Missing connection to "+card.dataset.office);
              }
            }
          }
          const ops=el.querySelector(".cadre-main > .cadre-reports");
          const wing=el.querySelector('.org-root > [data-office="wing"]');
          if(ops && wing) {
            const stem=x(ops)+parseFloat(getComputedStyle(ops,"::before").left);
            const staff=ops.querySelectorAll(":scope > ul > li > .org-post > .command-office");
            const rem=parseFloat(getComputedStyle(document.documentElement).fontSize);
            if(origin.width>=65*rem && staff.length===1 && ops.closest(".cadre-fork")){
              const center=x(wing)+wing.getBoundingClientRect().width/2;
              const turn=y(wing)-rem;
              const card=staff[0];
              if(!line(y(ops),turn,stem,false) || !line(stem,center,turn-.5,true) || !line(turn,y(wing),center,false))
                missing.push("Operations Officer line must turn back to the Wing Commander");
              if(!line(stem,x(card),(y(card)+bottom(card))/2-.5,true))
                missing.push("Missing connection to the single cadre report");
            } else if(!line(y(ops),y(wing),stem,false))missing.push("Operations Officer line stops before the Wing");
            if(origin.width>=48*rem && staff.length>=2){
              const right=x(staff[0])+staff[0].getBoundingClientRect().width;
              if(right>=stem || stem>=x(staff[1]) || y(staff[0])!==y(staff[1]))
                missing.push("Operations Officer reports should flank the center line on wide charts");
              for(const card of staff){
                const edge=x(card)<stem ? x(card)+card.getBoundingClientRect().width : x(card);
                if(!line(Math.min(edge,stem),Math.max(edge,stem),(y(card)+bottom(card))/2-.5,true))
                  missing.push("Missing Operations Officer connection to "+card.dataset.office);
              }
            }
          }
          if(stacked)return missing;
          for(const fork of el.querySelectorAll(".org-fork[data-tier]")){
            const box=fork.getBoundingClientRect();
            if(!box.width || getComputedStyle(fork).display==="block")continue;
            const parent=fork.previousElementSibling.querySelector(".command-office");
            const card=parent.getBoundingClientRect();
            const stem=card.left+card.width/2-origin.left;
            const anchors=[stem,...Array.from(fork.children,child=>{
              const grouped=child.querySelector(":scope > .sibling-rail");
              const rect=(grouped || child).getBoundingClientRect();
              return rect.left-origin.left+(grouped ? 0 : rect.width/2);
            })];
            const y=Math.round(box.top+parseFloat(getComputedStyle(fork).paddingTop)-origin.top);
            // Locate each painted stem within one pixel of its CSS position.
            // A half-pixel canvas origin can shift the screenshot's first column.
            const painted=anchors.map((x,index)=>{
              const column=Math.round(x);
              return [column,column+1,column-1].find(px=>isLine(px,y+(index ? 3 : -3)));
            });
            if(painted.includes(undefined)){
              missing.push({tier:fork.dataset.tier,anchors,painted});
              continue;
            }
            const start=Math.min(...painted),end=Math.max(...painted);
            let joined=false,straight=false;
            for(let offset=-1;offset<=1;offset++){
              let x=start;
              while(x<=end && isLine(x,y+offset))x++;
              if(x>end)joined=true;
              let row=Math.ceil(card.bottom-origin.top);
              while(row<y && isLine(Math.round(stem)+offset,row))row++;
              if(row===y)straight=true;
            }
            if(!joined || !straight)missing.push({tier:fork.dataset.tier,joined,straight,start,end});
          }
          return missing;
        },png);
        assert.deepEqual(failures,[], "Every parent stem and its reporting rail are continuous at "+page.viewportSize().width+"px");
      }
      for(const width of [402,1024,1440,1920]){
        await page.setViewportSize({width,height:850});
        await assertChartFits();
        await assertConnectedRails();
        if(width>=1440){
          const reports=await region.locator(".cadre-fork > li > .cadre-reports > ul > li > .org-post > .command-office")
            .evaluateAll(cards=>cards.map(card=>card.getBoundingClientRect().toJSON()));
          assert.equal(reports.length,3);
          for(const card of reports){
            assert(Math.abs(card.top-reports[0].top)<1 && Math.abs(card.width-reports[0].width)<1,
              "The three cadre reports share a row and a common width");
          }
        }
      }
      leadership=largeStaff;
      await page.reload();
      await region.getByText("Instructor 0",{exact:true}).waitFor();
      for(const width of [320,390,640,768,1024,1280,1440,1920]){
        const stacked=width<=768;
        await page.setViewportSize({width,height:850});
        await assertChartFits();
        if(width===1920) await assertReportSpace();
        await assertConnectedRails();
        const before=width>=1280 ? await wingLayout() : null;
        await region.getByRole("button",{name:"Focus on Operations Officer",exact:true}).click();
        if(before) assert.deepEqual(await wingLayout(),before,"The cadre chain leaves the Wing its full width");
        if(stacked) await assertConnectedRails();
        await region.getByRole("button",{name:"Focus on Wing Commander",exact:true}).click();
        if(before) assert.deepEqual(await wingLayout(),before,"Wing branches keep their layout when focused at "+width);
        await assertChartFits();
        if (width === 1024 || width === 1280) {
          const search = await region.locator(".org-search .search").boundingBox();
          assert(search.width >= 150, "Organization search has room for a name or office");
          for (const control of await region.locator(".org-heading button,.org-heading select").all()) {
            const box = await control.boundingBox();
            assert(box.x >= search.x + search.width && Math.abs(box.y - search.y) < 2,
              "Organization controls share the search row at " + width);
          }
        }
        if(stacked) {
          assert.equal(await region.getByRole("button",{name:"Focus on Alpha Flight",exact:true}).count(),0);
          const toolbar=await region.locator(".org-heading").boundingBox();
          assert(toolbar.height<105,"Search, view mode and branch controls fit in two compact rows");
          await assertConnectedRails();
        }
        const title=region.getByRole("button",{name:"Focus on Mission Support Squadron",exact:true});
        assert.equal(await title.locator("svg").count(),0);
        await title.focus();
        await page.keyboard.press("Enter");
        await region.getByText("ExtendedOperationalCoordinationAssignment",{exact:true}).waitFor();
        await assertChartFits();
        if(stacked) await assertConnectedRails();
        await page.getByLabel("Organization branch").selectOption("");
      }
      for (const width of [320,390,1024,1440]) {
        await page.setViewportSize({width,height:850});
        await page.getByLabel("Find a person or office").fill("Sample Cadet 0");
        if(width<=390) await assertConnectedRails();
        const person=page.getByRole("button",{name:"Contact details for Sample Cadet 0",exact:true}).first();
        await person.click();
        const contact=page.getByRole("dialog",{name:"Sample Cadet 0"});
        await contact.getByText("Office symbol",{exact:true}).waitFor();
        await contact.getByText("225 OG/OGV",{exact:true}).waitFor();
        await page.keyboard.press("Escape");
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      }
      await page.getByLabel("Find a person or office").fill("");
      await region.getByRole("button",{name:"Job roster",exact:true}).click();
      for (const width of [320,390,402,1440]) {
        await page.setViewportSize({width,height:850});
        await settle();
        const roster = region.locator(".org-job-roster");
        assert(await roster.evaluate(el=>{
          const headers=[...el.querySelectorAll("th")];
          return headers.length===3 && el.scrollWidth<=el.clientWidth+1 &&
            headers.every(h=>(innerWidth>700 || h.clientWidth>=el.clientWidth*.23) && h.offsetHeight<=64);
        }),"Job titles and office symbols must stay readable at "+width+"px");
      }
      const evaluation=region.getByRole("row").filter({hasText:"Chief, Operations Group Evaluations"});
      await evaluation.getByText("225 OG/OGV",{exact:true}).waitFor();
      await evaluation.getByRole("button",{name:"Contact details for Sample Cadet 0",exact:true}).waitFor();
      await region.getByRole("button",{name:"Edit organization",exact:true}).click();
      const editor=page.getByRole("dialog",{name:"Edit Wing organization",exact:true});
      const button=(name,scope=editor)=>scope.getByRole("button",{name,exact:true});
      const dialog=name=>page.getByRole("dialog",{name,exact:true});
      const search=editor.getByLabel("Search positions");
      const position=dialog("Edit position"), add=dialog("Add position");
      const save=button("Save organization");
      assert(await save.isDisabled());
      await search.fill("Sample Cadet 0");
      await button("Edit Chief, Operations Group Evaluations").click();
      assert.match(await position.locator(".wing-people").innerText(),/Sample Cadet 0/);
      await position.getByLabel("Office symbol").fill("225 OG/TEST");
      await button("Apply changes",position).click();
      await search.fill("OG/TEST");
      assert.equal(await editor.locator("[data-changed=true]").count(),1);
      await button("Undo").click();
      assert(await save.isDisabled());
      await button("Chart").click();
      const alpha=button("Edit Alpha Flight Commander");
      for(const width of [320,390,768,1440]){
        await page.setViewportSize({width,height:800});
        await settle();
        assert(await alpha.isVisible());
        assert(await editor.evaluate(el=>el.clientWidth===innerWidth && ![el,...el.querySelectorAll(".wing-preview,.wing-tools,footer,.wing-office")]
          .some(n=>n.scrollWidth>n.clientWidth+1)), "Editor fits at "+width);
      }
      await button("Edit Cadet Wing Commander").click();
      await button("Add direct report",position).click();
      await add.getByLabel("Duty title").fill("Wing Commander");
      await button("Add position",add).click();
      await add.getByRole("alert").filter({hasText:/already in use/}).waitFor();
      await add.getByLabel("Duty title").fill("Sample Planning Officer");
      await add.getByLabel("Office symbol").fill("225 XX/X");
      await button("Add position",add).click();
      await button("Edit Sample Planning Officer").click();
      await button("Change reporting position",position).click();
      const parent=dialog("Reports to");
      assert.equal(await parent.getByText("Sample Planning Officer").count(),0);
      await parent.getByLabel("Find a reporting position").fill("225 OG/CC");
      await parent.getByRole("button",{name:/Operations Group Commander/}).click();
      await button("Apply changes",position).click();
      await editor.locator('[data-branch="operations"] [data-changed=true]').getByText("Sample Planning Officer").waitFor();
      await button("Undo").click();
      await page.setViewportSize({width:390,height:800});
      await editor.getByRole("button",{name:/^Vacant/}).click();
      assert.equal(await button("Edit Chief, Operations Group Evaluations").count(),0);
      await button("Edit Sample Planning Officer").click();
      await button("Remove position",position).click();
      assert(await save.isDisabled());
      await button("Undo").click();
      await button("Import positions").click();
      const upload=dialog("Import positions");
      const file=content=>upload.getByLabel("CSV or TSV file").setInputFiles({
        name:"positions.csv",mimeType:"text/csv",buffer:Buffer.from(content),
      });
      await file("Invalid\nHeader");
      await button("Preview import",upload).click();
      await upload.getByRole("alert").waitFor();
      await file("Position,Office symbol,Reports to\nTest Analyst,XX/TA,Sample Planning Officer");
      await button("Preview import",upload).click();
      await dialog("Organization changes").getByText("Test Analyst",{exact:true}).waitFor();
      await page.keyboard.press("Escape");
      await button("Edit Sample Planning Officer").click();
      assert.equal(await button("Remove position",position).count(),0);
      await button("Change reporting position",position).click();
      assert.equal(await parent.getByText("Test Analyst").count(),0);
      await page.keyboard.press("Escape");
      await button("Cancel",position).click();
      await button("Undo").click();
      await button("Close editor").click();
      await button("Keep editing",dialog("Discard changes?")).click();
      assert.equal(organization.version,0);
      assert.equal(await editor.locator("select,details").count(),0);
      if (process.env.SHAMROCK_ORG_SCREENSHOT)
        await page.screenshot({path:process.env.SHAMROCK_ORG_SCREENSHOT.replace(".png","-editor.png")});
      await editor.getByRole("button",{name:"Save organization",exact:true}).click();
      const vacant=region.getByRole("row").filter({hasText:"Sample Planning Officer"});
      await vacant.getByText("225 XX/X",{exact:true}).waitFor();
      await vacant.getByText("Vacant",{exact:true}).waitFor();
      assert.equal(organization.positions[0].parentId,"wing");
      assert.equal(organization.positions.length,1);
      assert.equal(organization.version,1);
      await page.setViewportSize({width:1440,height:850});
      if (process.env.SHAMROCK_ORG_SCREENSHOT) {
        await page.getByLabel("Find a person or office").fill("evaluations");
        await evaluation.getByText("225 OG/OGV",{exact:true}).waitFor();
        await page.screenshot({path:process.env.SHAMROCK_ORG_SCREENSHOT});
      }
      organization={...organization,flightPlan:{flights:[{id:"blue-flight",label:"Aurora"},{id:"gold-flight",omit:true}],squadrons:[]},
        positions:[...organization.positions,{id:"wing",semester:true,code:"225 CW/CC",title:"",parentId:""},
          {id:"job:assigned",title:"Chief, Operations Group Evaluations",code:"ORG/TEST",parentId:"wing"}]};
      await page.reload();
      await region.getByRole("button",{name:"Edit organization",exact:true}).click();
      await button("Edit Aurora Flight Commander").waitFor();
      assert.equal(await button("Edit Delta Flight Commander").count(),0);
      await button("Edit Chief, Operations Group Evaluations").click();
      await position.getByLabel("Duty title").fill("Test position");
      await position.getByText(/Directory roles will stay the same/).waitFor();
      await button("Apply changes",position).click();
      await button("1 change").click();
      await dialog("Organization changes").getByText(/Sample Cadet 0 will no longer/).waitFor();
      await button("Back to editor",dialog("Organization changes")).click();
      await button("Close editor").click();
      await button("Discard changes",dialog("Discard changes?")).click();
      assert.equal(organization.version,1);
      await region.getByRole("button",{name:"Edit organization",exact:true}).click();
      await search.fill("Aurora");
      await button("Edit Aurora Flight Commander").click();
      await position.getByLabel("Office symbol").fill("TEST/A");
      await button("Apply changes",position).click();
      await save.click();
      await editor.getByRole("alert").filter({hasText:"Test interruption"}).waitFor();
      assert.equal(organization.version,1);
      await save.click();
      await editor.waitFor({state:"hidden"});
      assert.equal(organization.positions.find(job=>job.id==="wing").semester,true);
      assert.equal(organization.positions.find(job=>job.id==="blue-flight").code,"TEST/A");
      await region.getByRole("button",{name:"Edit organization",exact:true}).click();
      const office=button("Edit Chief, Operations Group Evaluations");
      await office.click();
      await button("Remove Sample Cadet 0",position).click();
      await button("Assign cadet",position).waitFor();
      await button("Apply changes",position).click();
      assert.match(await office.innerText(),/Vacant/);
      await button("Undo").click();
      await office.click();
      await button("Replace",position).click();
      const picker=dialog("Choose a cadet");
      await page.setViewportSize({width:360,height:760});
      await picker.getByRole("searchbox").fill("Cadet 41");
      assert.equal(await picker.locator(".wing-choices button").count(),1);
      assert(await picker.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      if(process.env.SHAMROCK_QA_DIR) await page.screenshot({animations:"disabled",path:process.env.SHAMROCK_QA_DIR+"/cadet-picker.png"});
      await button("Choose Sample Cadet 41",picker).click();
      await button("Apply changes",position).click();
      assert.match(await office.innerText(),/Sample Cadet 41/);
      await button("Review assignments").click();
      const review=dialog("Organization changes");
      assert.match(await review.innerText(),/MSS - Support office 41; Chief, Operations Group Evaluations/);
      assert.equal(roleSave,undefined);
      await button("Save assignments",review).click();
      await editor.waitFor({state:"hidden"});
      assert.equal(roleSave.assignments.length,2);
      assert.equal(roleSave.assignments[0].role,"");
      assert.equal(roleSave.versions.length,58);
      assert.ok(!roleSave.assignments.some(p=>p.personId.startsWith("former-")));
      await region.getByRole("button",{name:"Contact details for Sample Cadet 41",exact:true}).first().waitFor();
      await page.setViewportSize({width:1440,height:850});
      continue;
    }
    await page.getByRole("button",{name:"Sample Cadet 0",exact:true}).waitFor();
    const searchField = page.locator(".page-controls .search");
    const searchTop = (await searchField.boundingBox()).y;
    for (const width of [1920,1440,1320,1319,1200,1024,861,860,641]) {
      await page.setViewportSize({width,height:850});
      await settle();
      assert.equal((await searchField.boundingBox()).y, searchTop, "Directory search stays level at " + width);
    }
    for (const width of [390,1440]) {
      await page.setViewportSize({width,height:850});
      await page.getByRole("button",{name:"Sample Cadet 0",exact:true}).click();
      const editor=page.getByRole("dialog",{name:"Cadet profile"});
      const tools=editor.locator(".cadet-profile-tools");
      await tools.scrollIntoViewIfNeeded();
      await editor.evaluate(el=>el.scrollTo(0,el.scrollHeight));
      const spacing=await tools.evaluate(el=>{
        const photo=el.querySelector(".photo-trigger").getBoundingClientRect(),summary=el.querySelector("summary").getBoundingClientRect();
        const footer=el.closest("form").querySelector("footer"),divider=footer.getBoundingClientRect().top;
        return {top:summary.top-photo.top,gap:divider-Math.max(summary.bottom,photo.bottom),actions:footer.querySelector(".actions").getBoundingClientRect().top-divider};
      });
      assert(Math.abs(spacing.top)<1 && spacing.gap>=-1 && spacing.gap<=12 && spacing.actions<=12,JSON.stringify({width,spacing}));
      await tools.locator("summary").click();
      await editor.getByLabel("Photo link",{exact:true}).waitFor();
      await page.keyboard.press("Escape");
      const row=page.getByRole("row").filter({has:page.getByRole("button",{name:"Edit Sample Cadet 0",exact:true})});
      for(const [column,field] of [["squadron","flight"],["flightPathStatus","flightPathStatus"],["afsc","afsc"]]) {
        const cell=row.locator(`td[data-column="${column}"]`);
        await cell.click();
        await editor.waitFor();
        const control=editor.locator(`[name="${field}"]`);
        await control.waitFor();
        assert(await control.evaluate(input=>{
          const field=input.closest("label"),drawer=input.closest("dialog"),rect=field.getBoundingClientRect();
          return document.activeElement===field && rect.top>=drawer.querySelector("header").getBoundingClientRect().bottom-1 &&
            rect.bottom<=drawer.querySelector("footer").getBoundingClientRect().top+1;
        }),column+" should open at the editable field at "+width);
        assert.equal(await editor.locator('input[name="lastName"]').inputValue(),"Cadet 0");
        await page.keyboard.press("Escape");
      }
    }
    await page.evaluate(() => document.fonts.ready);
    for (const width of [1280,1440,1600]) {
      await page.setViewportSize({width,height:850});
      const measure = () => page.evaluate(() => {
        const rect = s => document.querySelector(s).getBoundingClientRect();
        return [rect(".page-controls").top,rect(".toolbar-actions").top,rect("thead th").top,rect("thead th").width];
      });
      const scroll = top => page.evaluate(y => {
        const roster = document.querySelector('.table-scroll[data-horizontal="true"]');
        if (roster) roster.scrollTo(0,y); else scrollTo(0,y);
      }, top);
      await scroll(0);await settle();const start = await measure();
      await scroll(300);await settle();const end = await measure();
      assert(await page.evaluate(() => scrollY > 0 || document.querySelector(".table-scroll")?.scrollTop > 0));
      assert.equal(start[0],0);
      assert(start[3] <= 240);
      if (path==="cadets") {
        const heights=await page.locator(".cadet-roster tbody tr").evaluateAll(rows=>rows.map(row=>row.getBoundingClientRect().height));
        assert(Math.max(...heights)-Math.min(...heights)<=1, "uniform desktop rows: "+[Math.min(...heights),Math.max(...heights)]);
      }
      start.forEach((value,i) => assert(Math.abs(value-end[i]) < 1,`${path} at ${width}px, metric ${i}`));
    }
    if (path==="cadets") {
      await page.evaluate(() => scrollTo(0,0));
      const squadron = page.getByRole("combobox",{name:"Squadron",exact:true});
      const status = page.getByRole("combobox",{name:"Roster",exact:true});
      assert.deepEqual(await status.locator("option").allTextContents(),["Current cadets","All cadets","Inactive","Dropped","Commissioned"]);
      await status.selectOption("Commissioned");
      assert.equal(await page.getByRole("button",{name:"Sample Cadet 0",exact:true}).count(),0);
      assert.equal(await page.locator(".cadet-roster tbody tr").count(),1);
      await status.selectOption("Dropped");
      await page.getByRole("button",{name:"Edit Sample Dropped",exact:true}).click();
      await page.getByRole("dialog",{name:"Cadet profile"}).waitFor();
      await page.keyboard.press("Escape");
      await status.selectOption("All");
      assert.equal(await page.locator(".cadet-roster tbody tr").count(),58);
      await status.selectOption("Current");
      const flight = page.getByRole("combobox",{name:"Flight",exact:true});
      await squadron.selectOption("blue");
      assert.equal(await page.locator(".cadet-roster tbody tr").count(),27);
      assert.deepEqual(await flight.locator("option").allTextContents(),["All flights","Alpha"]);
      await flight.selectOption("blue-flight");
      await squadron.selectOption("gold");
      assert.equal(await flight.inputValue(),"");
      assert.equal(await page.locator(".cadet-roster tbody tr").count(),28);
      await squadron.selectOption("");
      assert.equal(await page.locator(".cadet-roster tbody tr").count(),55);
      await page.waitForFunction(() => document.querySelector('.directory-avatar img')?.naturalWidth > 0);
      await page.getByRole("button",{name:"Edit Sample Cadet 0",exact:true}).click();
      const editor=page.getByRole("dialog",{name:"Cadet profile"});
      const photo=editor.getByRole("button",{name:"Preview photo of Sample Cadet 0"});
      assert((await photo.boundingBox()).height>=44);
      await photo.click();
      const editorPhoto=page.getByRole("dialog",{name:"Photo of Sample Cadet 0"});
      await editorPhoto.locator("img").click();
      assert(await editorPhoto.isVisible());
      await page.mouse.click(3,3);
      await editorPhoto.waitFor({state:"detached"});
      assert(await editor.isVisible());
      assert(await photo.evaluate(el=>el===document.activeElement));
      await editor.getByRole("button",{name:"Close editor"}).click();
      const failedRow = page.getByRole("row").filter({has:page.getByRole("button",{name:"Sample Cadet 1",exact:true})});
      await failedRow.locator(".directory-avatar").getByText("SC").waitFor();
      await page.getByRole("button",{name:"Columns",exact:true}).click();
      const selected = page.getByRole("region",{name:"Columns"}).getByRole("checkbox",{checked:true});
      assert.deepEqual(await selected.evaluateAll(boxes=>boxes.map(box=>box.parentElement.textContent)),["Cadet","AS year","Flight","Squadron","Status","Role","University","Email","Phone","Dorm","CIP broad area","CIP code","AFSC","Home Town","Home State","Graduation year","Date of birth","Photo link"]);
      await page.keyboard.press("Escape");
      assert.equal(await failedRow.getByRole("link").count(),0);
      await page.route("https://drive.google.com/file/d/fixture1/preview?*",route => route.fulfill({contentType:"text/html",body:"Image preview"}));
      await failedRow.locator(".directory-avatar").click();
      assert.equal(await editor.count(),0);
      const preview=page.getByRole("dialog",{name:"Photo of Sample Cadet 1"});
      assert.equal(await preview.getByRole("link",{name:"Open original photo"}).getAttribute("href"),people[1].photoLink);
      await preview.frameLocator("iframe").getByText("Image preview").waitFor();
      await preview.getByRole("button",{name:"Close preview"}).click();
      assert.equal(await preview.count(),0);
      assert.deepEqual((await page.locator(".cadet-roster thead th").allTextContents()).slice(0,5),["Cadet","AS year","Flight","Squadron","Status"]);
      const columns=page.getByRole("button",{name:"Columns",exact:true});
      await columns.click();
      const picker=page.getByRole("region",{name:"Columns"});
      for(const field of ["Last name","AFSC"])await picker.getByRole("checkbox",{name:field,exact:true}).check();
      for (const box of await picker.getByRole("checkbox").all())
        if (!["Last name","AFSC"].includes((await box.locator("..").innerText()).trim())) await box.uncheck();
      const table=page.locator(".cadet-roster");
      assert.deepEqual(await table.locator("thead th").allTextContents(),["Last name","AFSC"]);
      await page.keyboard.press("Escape");
      await page.getByLabel("Find a cadet",{exact:true}).fill("Sample Cadet 0");
      assert.equal(await table.locator("tbody tr").count(),1);
      const specialty=table.locator('tbody td[data-column="afsc"]');
      await specialty.click();
      await editor.getByLabel("AFSC",{exact:true}).waitFor();
      assert.equal(await editor.getByLabel("AFSC",{exact:true}).inputValue(),"14N, Intelligence");
      await page.keyboard.press("Escape");
      await specialty.evaluate(cell=>{
        const range=document.createRange();
        range.selectNodeContents(cell);
        const selection=window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        cell.dispatchEvent(new MouseEvent("click",{bubbles:true}));
        selection.removeAllRanges();
      });
      assert.equal(await editor.count(),0);
      await columns.click();
      await page.context().grantPermissions(["clipboard-read","clipboard-write"]);
      const pickerBounds = await picker.boundingBox();
      await picker.getByRole("button",{name:"Copy table"}).click();
      await page.locator(".workspace-toast").getByRole("status").getByText("Copied to clipboard.").waitFor();
      assert.deepEqual(await picker.boundingBox(), pickerBounds, "copy feedback keeps the Columns popover in place");
      assert.equal((await page.evaluate(()=>navigator.clipboard.readText())).replaceAll("\r\n","\n"),"Last name\tAFSC\nCadet 0\t14N, Intelligence");
      const download=page.waitForEvent("download");
      await picker.getByRole("button",{name:"Download CSV"}).click();
      assert.equal(await readFile(await (await download).path(),"utf8"),'Last name,AFSC\r\nCadet 0,"14N, Intelligence"');
      await page.reload();
      await table.locator("tbody tr").first().waitFor();
      assert.deepEqual(await table.locator("thead th").allTextContents(),["Last name","AFSC"]);
      assert.equal(await table.locator(".directory-avatar").count(),0);
      await page.evaluate(()=>{
        localStorage.removeItem("shamrock.cadets.columns.v2");
        localStorage.setItem("shamrock.cadets.columns.v1", JSON.stringify(["afsc","rank"]));
      });
      await page.reload();
      await table.locator("tbody tr").first().waitFor();
      assert.deepEqual(await table.locator("thead th").allTextContents(),["Cadet","Rank","AFSC",""]);

    }
    for (const width of [320,390,430]) {
      await page.setViewportSize({width,height:844});
      const filters = page.getByRole("button",{name:"Filters",exact:true});
      await filters.waitFor();
      if (path==="cadets" && width===320) {
        await filters.click();
        await page.getByLabel("Table zoom").selectOption("85");
        assert.equal(await page.locator(".cadet-roster table").evaluate(el=>Number(getComputedStyle(el).zoom)),.85);
        await page.getByRole("combobox",{name:"Squadron",exact:true}).selectOption("blue");
        await filters.click();
        await page.getByLabel("Find a cadet",{exact:true}).fill("Sample");
        assert.equal(await page.locator(".search-count").textContent(),"27 matches");
      }
      if(path==="cadets"){
        const heights=await page.locator(".cadet-roster tbody tr").evaluateAll(rows=>rows.map(row=>row.getBoundingClientRect().height));
        assert(Math.max(...heights)-Math.min(...heights)<=1, "uniform phone rows: "+[Math.min(...heights),Math.max(...heights)]);
      }
      assert(await page.locator(".person-cell .text-button").evaluateAll(elements=>elements.every(el=>{
        const td=el.closest("td").getBoundingClientRect(), box=el.getBoundingClientRect();
        return box.right<=td.right+1 && el.scrollWidth<=el.clientWidth+1;
      })));
      const search = await page.locator(".toolbar .search").boundingBox();
      const buttons = page.locator(".toolbar > button, .toolbar-actions > button");
      for (const button of await buttons.all()) {
        const box = await button.boundingBox();
        assert(Math.abs(box.y-search.y)<1 && box.width>=44 && box.x+box.width<=width);
      }
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
  }
  await page.setViewportSize({width:1280,height:850});
  const catalog={
    flights:[{flightId:"blue-flight",label:"Alpha",squadronId:"blue",active:true,version:1}],
    squadrons:[{squadronId:"blue",label:"Blue",version:1},{squadronId:"gold",label:"Gold",version:1}],
  };
  await page.route("**/api/organization-catalog",route=>{
    if (route.request().method()==="GET") return route.fulfill({json:catalog});
    const change=route.request().postDataJSON();
    assert.equal(change.payload.expectedVersion,1);
    assert.equal(change.payload.squadronId,"gold");
    return route.fulfill({json:{providerReview:change}});
  });
  await page.route("**/api/semester/current*",route=>route.fulfill({json:{allowed:false}}));
  await page.goto(`http://127.0.0.1:${server.address().port}/semester`);
  await page.getByRole("button",{name:"Permanent catalog"}).click();
  const hierarchy=page.getByRole("dialog",{name:"Permanent Flight and Squadron catalog"});
  await hierarchy.getByRole("button",{name:"Alpha Flight",exact:true}).click();
  await hierarchy.getByLabel("Squadron",{exact:true}).selectOption("gold");
  await hierarchy.getByLabel("Reason for change").fill("Fictional semester rollover");
  await hierarchy.getByRole("button",{name:"Review change",exact:true}).click();
  await hierarchy.getByText("Blue → Gold",{exact:true}).waitFor();
  await hierarchy.getByRole("button",{name:"Apply catalog change",exact:true}).click();
  await hierarchy.getByRole("button",{name:"Download change for permission manager",exact:true}).waitFor();
  await hierarchy.getByRole("button",{name:"Done",exact:true}).click();
  await page.getByRole("button",{name:"Import OPLAN and assignments",exact:true}).click();
  const assignments=page.locator("dialog:has(.semester-import)");
  await assignments.getByLabel("Flight assignments",{exact:true}).setInputFiles({
    name:"assignments.csv",mimeType:"text/csv",buffer:Buffer.from("Name,Flight,Squadron,Appointment\nSample Cadet 0,Alpha,Blue,Sample Planning Officer"),
  });
  await assignments.getByRole("button",{name:"Preview assignments",exact:true}).click();
  await assignments.getByText("Ready",{exact:true}).waitFor();
  await assignments.getByRole("button",{name:"Add assignments to plan",exact:true}).click();
  assert.equal(await page.getByLabel("Duty title for Sample Cadet 0",{exact:true}).inputValue(),"Sample Planning Officer");
  assert.equal(await page.getByLabel("Flight for Sample Cadet 0",{exact:true}).inputValue(),"blue-flight");
  await page.setViewportSize({width:390,height:844});
  await page.route("**/api/state*", async route => {
    const request = snapshot.requests[0];
    const requests = ["Blue","Gold"].map(squadron => ({...request, requestId:squadron, canDecide:true, capturedSquadronLabel:squadron,
      flightId:squadron, capturedFlightLabel:squadron === "Blue" ? "Alpha" : "Delta", reason:squadron+" request"}));
    await route.fulfill({json:{snapshot:{...snapshot,requests}, reporting:{}, history:[], meta:{hosted:true}}});
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/excusals`);
  const filters = page.getByRole("button",{name:"Filters",exact:true});
  await filters.click();
  await page.getByLabel("Squadron",{exact:true}).selectOption("Gold");
  await filters.click();
  assert.equal(await page.locator(".excusal-queue tbody tr").count(),1);
  await page.locator(".excusal-queue").getByText("Gold request").waitFor();
  for (const width of [320,390,1024,1440]) {
    await page.setViewportSize({width,height:850});await settle();
    const more=page.getByLabel("More decisions").first();
    const compact=width<=1024;
    assert.equal(await more.isVisible(),!compact);
    if(compact) {
      const buttons=page.locator(".excusal-controls").getByRole("button");
      assert.deepEqual(await buttons.allTextContents(),["Approve","Deny","Withdraw","Supersede"]);
      for(const button of await buttons.all()){
        assert(await button.evaluate(el=>{
          const box=el.getBoundingClientRect(),cell=el.closest("td").getBoundingClientRect();
          return box.height>=44 && el.scrollWidth<=el.clientWidth+1 && box.right<=cell.right+1 && box.left>=cell.left-1;
        }));
      }
    } else {
      const moreFits=await more.evaluate(el=>{
        const box=el.getBoundingClientRect(),cell=el.closest("td").getBoundingClientRect();
        return {width:box.width, right:box.right-cell.right, left:box.left-cell.left, needed:parseFloat(getComputedStyle(el).fontSize)*4.9};
      });
      assert(moreFits.width>=moreFits.needed && moreFits.right<=1 && moreFits.left>=-1, JSON.stringify({width,moreFits}));
    }
    assert.equal(await page.locator("td.excusal-reason").innerText(),"Gold request");
  }
  console.log("Desktop header positions, roster widths, mobile overflow, Leadership organization, semester planning and private-photo fallback passed.");
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
  service.close();
  await local.dispose();
}
