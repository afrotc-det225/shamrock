import { openNavigation } from "./navigation.mjs";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createPanelServer } from "../server.mjs";

// Exercise the built application through its ordinary entry point with fictional sessions.
const server = createPanelServer();
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const browser = await chromium.launch(process.env.SHAMROCK_CHROMIUM_PATH
  ? { executablePath: process.env.SHAMROCK_CHROMIUM_PATH } : {});
const origin = `http://127.0.0.1:${server.address().port}`;
const selfService = ["My attendance","My excusals","My profile"];
const wingResources = ["Wing overview","Cadet directory","Leadership","Resources"];
const requests = [...selfService,"Submit attendance",...wingResources];
const squadronTabs = [...selfService,"Attendance corrections","Excusal queue","Submit attendance",...wingResources];
const scenarios = [
  { role: "View as pending", tabs: ["My attendance","My profile",...wingResources] },
  { role: "Cadet", tabs: requests },
  { role: "Flight", tabs: [...selfService,"My Flight","Excusal queue","Submit attendance",...wingResources] },
  { role: "Squadron", tabs: squadronTabs },
  { role: "Registration", tabs: [] },
  { role: "View as Squadron", tabs: squadronTabs },
  { role: "View as", tabs: requests },
];
try {
  for (const width of [1440, 390]) {
    for (const { role, tabs } of scenarios) {
      const preview = role.startsWith("View as");
      const squadron = role === "Squadron" ? "Blue" : role === "View as Squadron" ? "Gold" : null;
      const flight = squadron === "Gold" ? "Delta" : "Alpha";
      let decision, correction, interrupted=false, registered=false;
      const schoolEmail="fixture@example.invalid", phone="202-555-0110";
      let accountState={email:schoolEmail,emails:[schoolEmail],hasPassword:false,canSetPassword:false};
      const page = await browser.newPage({ viewport: { width, height: 850 }, hasTouch:width===390 });
      let holdRoster;
      const calls = [], errors = [], flags = [], submissions=[], excusals=[];
      page.on("pageerror", err => errors.push(err.message));
      await page.route("**/api/**", async route => {
        const path = new URL(route.request().url()).pathname;
        if (path==="/api/semester/current") return route.fulfill({json:{allowed:false}});
        calls.push(route.request().method() + " " + path + decodeURIComponent(new URL(route.request().url()).search));
        if(path==="/api/account")return route.fulfill({json:accountState});
        if (path === "/api/session") return route.fulfill({ json: {
          csrf: "fixture", guideProgress:{}, ...(role==="Cadet" ? {hosted:true} : {}), schoolLogin: !preview, viewAs: preview ? {status:"ready", personId:"one",entryAuditId:"entry"} : null,
        } });
        if(path==="/api/cadet" && route.request().method()==="POST"){
          const body=route.request().postDataJSON();
          const action = preview ? body.action : body;
          if (action.kind === "decide") {
            assert.equal(decision,undefined);
            if (preview) assert.equal(body.entryAuditId,"entry");
            decision = action.fields;
          } else if(action.kind==="report") submissions.push(action.fields);
          else if (action.kind === "excusal") excusals.push(action.fields);
          else if(action.kind==="correctAttendance") correction=action.fields;
          else if(action.kind==="register") registered=true;
          else flags.push(action.fields.eventId);
          return route.fulfill({json:{ok:true}});
        }
        if (path !== "/api/cadet" || route.request().method() !== "GET") return route.abort();
        assert.equal(route.request().headers()["x-shamrock-workspace"],preview ? "entry" : "self");
        if(preview && !interrupted){
          interrupted=true;
          return route.fulfill({status:409,json:{error:{code:"VIEW_AS_CHANGED",message:"Records changed."}}});
        }
        const section=new URL(route.request().url()).searchParams.get("section");
        if(section==="report:lab16" && holdRoster) await holdRoster.promise;
        if(section==="signature") return route.fulfill({json:{
          section,registration:false,writable:true,linked:true,requests:[],events:[],actions:[],
          profile:{personId:"one",firstName:"Sample",lastName:"Cadet",rank:"C/Capt",role:"Training Officer",
            email:"cadet@example.invalid",phone:"+1 (202) 555-0100",flightId:"alpha"},
          flights:[{flightId:"alpha",label:"Alpha",squadronId:"blue",squadron:"Blue"}],
          positions:[{id:"job:training",title:"Training Officer",code:"225 CW/XX",parentId:"plans"}],
        }});
        if(section==="flight:other") return route.fulfill({json:{eventsForFlight:[{eventId:"other",label:"Earlier Mando"}],asOf:new Date().toISOString(),flightEvent:{eventId:"other",label:"Earlier Mando",startAt:"2026-01-01T14:00:00Z"},members:[{personId:"one",firstName:"Fixture",lastName:"Example",email:schoolEmail,phone,code:correction?.code || "P",eventVersion:2,baseVersion:correction ? 1 : 0}]}});
        if(section==="flight" && calls.filter(c=>c.endsWith("section=flight")).length===1){
          const now=Date.now();
          return route.fulfill({json:{asOf:new Date(now).toISOString(),refreshAt:new Date(now+1200).toISOString(),
            flightEvent:{label:"Fixture roll call",startAt:new Date(now-10000).toISOString()},members:[
              {personId:"member",asYear:"AS200",lastName:"Cadet",firstName:"Test",code:"E"},
              {personId:"second",asYear:"AS100",lastName:"Sample",firstName:"Test",code:"P"}
            ]}});
        }
        const reportRoster=[["AS100","Able","Tom"],["AS400","Zed","Ron"],["AS400","Able","Zoe"],["AS400","Able","Amy"]]
          .map(([asYear,lastName,firstName],i)=>({asYear,lastName,firstName,personId:"fixture"+i,flightId:"alpha",version:1,automatic:1}));
        const expandedRoster=[...reportRoster,{personId:"extra",firstName:"Cadet",lastName:"Cross-Flight",
          flightId:"bravo",asYear:"AS100",version:1,automatic:0}];
        return route.fulfill({ json: {
          section,leadership:[{contactId:"linked-peer",personId:"peer",firstName:"Stale",lastName:"Contact",cellPhone:"obsolete"}],eventsForFlight:[{eventId:"other",label:"Earlier Mando"}],directory:[{personId:"peer",rank:"C/AB",phone:"202-555-0199",role:"Alpha Flight Commander",photoLink:"https://example.org/fictional-photo",firstName:"Directory",lastName:"Peer",asYear:"AS100",flight:"Alpha",squadron:"Blue",flightPathStatus:"Active 3/4",afsc:"13N",university:"Notre Dame"},
            {personId:"senior",rank:"C/Capt",firstName:"Senior",lastName:"Sample",asYear:"AS400",flight:"Delta",squadron:"Gold",afsc:"17S",flightPathStatus:"Ready 4/4"}],attendance:section==="attendance"?[{eventId:"llab",label:"TW-1 LLAB",eventType:"llab",version:1,baseVersion:0,code:"A"},{eventId:"lab2",label:"TW-2 LLAB",eventType:"llab",version:2,baseVersion:0,code:"A"},{eventId:"lab3",label:"TW-3 LLAB",eventType:"llab",version:3,baseVersion:0,code:"P"}]:[],
          linked: true, writable: role!=="View as pending", awaitingFlight:role==="View as pending", readOnly:false, registration: role === "Registration" && !registered,
          profile: role === "Registration" && !registered ? null : {personId:"one", email:role==="Cadet"?"cadet@example.invalid":"cadet@"+"nd.edu", firstName:"Sample", lastName:"Cadet", flightId:"alpha",afsc:"13N – Nuclear and Missile Operations ".repeat(6).trim(),photoLink:"https://drive.google.com/file/d/fictional-photo/view"},
          flights: [{ flightId:"alpha", label:"Alpha" },...(section==="report-all:lab16" ? [{flightId:"bravo",label:"Bravo"}] : [])], events: [
            {eventId:"lab", eventType:"llab", label:"TW-1 LLAB", version:2},
            {eventId:"pt", eventType:"secondary", label:"TW-1 Secondary PT", version:3},
            {eventId:"lab-next", eventType:"llab", label:"TW-2 LLAB", version:4},
          ], actions: role==="Flight" && !section ? [
            {actionId:"flag-example",kind:"flag",personId:"member",person:"Test Cadet",flightId:"alpha",event:"Fictional event",detail:"Check attendance"},
            {actionId:"cell-example",kind:"flag",personId:"member",person:"Test Cadet",flightId:"alpha",event:"Fixture roll call",currentCode:"A",detail:"I attended roll call",change:{code:"P",squadronId:"blue"}},
          ] : [], queue: (squadron || role==="Flight") ? [{requestId:"example",version:3,personId:"cadet",eventId:"llab",event:"TW-2 LLAB",eventStartAt:"2026-10-14T14:00:00Z",
            personDisplayName:"Test Requester",requestedOutcome:"E",status:decision?.decision || "Submitted",
            submittedAt:"2026-10-10T13:20:00Z",reason:"Fixture scheduling conflict",flightId:"test-flight",capturedFlightLabel:flight,capturedSquadronLabel:squadron},
            ...[["earlier","2026-10-12T14:00:00Z"],["undated",null]].map(([id,eventStartAt])=>({
              requestId:id,version:2,eventId:id,event:id,eventStartAt,personDisplayName:id,
              requestedOutcome:"E",status:"Approved",submittedAt:eventStartAt ? "2026-10-11T12:00:00Z" : null,flightId:"test-flight",capturedFlightLabel:flight,capturedSquadronLabel:squadron
            }))] : [],
          requests: [{requestId:"own",event:"TW-3 LLAB",requestedOutcome:"E",reason:"Conflicting lab",status:"Approved",decisionReason:"Reviewed schedule"}], roster: [{name:"Test Cadet",personId:"member",firstName:"Test",lastName:"Cadet",version:1,role:""}], ownFlightCount:4, reportEvents:[{eventId:"lab16",eventType:"llab",label:"TW-16 LLAB"},{eventId:"sec16",eventType:"secondary",label:"TW-16 Secondary"}],
          reportRoster:section==="report-all:lab16" ? expandedRoster : section==="report:lab16" ? reportRoster : [],
          ...(section==="report-all:lab16" ? {reportDirectory:[...expandedRoster,{personId:"outside",
            lastName:"Outside",firstName:"Cadet",asYear:"AS100",flightId:"bravo"}]} : {}),
          flightCommander:role === "Flight",
          ...(role==="View as pending" ? {flights:[],profile:{personId:"one",firstName:"Pending",lastName:"Cadet",flightId:null}} : {}),
          squadron,
        } });
      });
      await page.route("https://drive.google.com/**", route => route.abort());
      await page.route("**/api/directory/photo?*", route => {
        assert.deepEqual([...new URL(route.request().url()).searchParams],[["file","fictional-photo"]]);
        return width === 390 ? route.abort() : route.fulfill({
        contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><circle cx="10" cy="10" r="8"/></svg>',
      }); });
      await page.goto(origin + (preview ? "/?workspace=cadet" : "/"));
      const nav = page.getByRole("navigation", { name:"Main navigation" });
      const heading = title => page.getByRole("heading", {name:title, level:1, exact:true});
      await heading(tabs.length ? "My attendance" : "Create profile").waitFor();
      if (!preview && tabs.length) await page.getByRole("button", {name:"Dismiss",exact:true}).click();
      await openNavigation(page);
      assert.deepEqual(await nav.getByRole("link").allTextContents(), tabs);
      assert.equal(await page.getByRole("link",{name:"View as administrator"}).count(),0);
      if (width === 390) await page.keyboard.press("Escape");
      if(role==="View as pending"){
        await page.getByRole("heading",{name:"Awaiting Flight assignment"}).waitFor();
        await page.getByRole("button",{name:"Leadership",exact:true}).click();
        await page.locator(".wing-organization").waitFor();
        assert.deepEqual(errors,[]);
        await page.close();
        continue;
      }
      if(role==="Cadet"){
        await page.context().grantPermissions(["clipboard-read","clipboard-write"]);
        await page.clock.setFixedTime(new Date("2026-09-18T03:30:00Z"));
        await openNavigation(page);
        await nav.getByRole("link",{name:"Resources",exact:true}).click();
        await page.getByRole("link",{name:"Signature Block",exact:true}).click();
        await heading("Signature Block").waitFor();
        assert.equal(new URL(page.url()).pathname,"/me/signature-block");
        assert.equal(await page.getByLabel("First name",{exact:true}).inputValue(),"Sample");
        assert.equal(await page.getByLabel("Last name",{exact:true}).inputValue(),"Cadet");
        const phone=page.getByLabel("Phone number",{exact:true});
        assert.equal(await phone.inputValue(),"+1 (202) 555-0100");
        const middle = page.getByLabel("Middle name or initial",{exact:true});
        assert.equal(await middle.inputValue(),"");
        assert.equal(await page.getByRole("button",{name:"Copy Email",exact:true}).isEnabled(),true);
        assert.equal(await page.getByRole("checkbox",{name:/middle name/i}).count(),0);
        assert.equal(await page.getByLabel("Paper date",{exact:true}).count(),0);
        assert.equal(await page.getByLabel("Typist’s initials",{exact:true}).count(),0);
        await page.getByRole("button",{name:"Copy Air Force Papers",exact:true}).click();
        assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),"C/Capt Cadet/225 CW/XX/202-555-0100/sc/17 Sep 26");
        await middle.fill("Quinn");
        await phone.fill("");
        await phone.pressSequentially("12025550100");
        assert.equal(await phone.inputValue(),"+1 (202) 555-0100");
        await phone.evaluate(el=>el.setSelectionRange(8,8));
        await phone.press("Backspace");
        assert.equal(await phone.inputValue(),"+1 (205) 550-100");
        await phone.fill("12025550100");
        assert.equal(await page.getByLabel("Office symbol",{exact:true}).inputValue(),"225 CW/XX");
        const cards=page.locator(".signature-outputs");
        assert.equal(await cards.getByText(/Leave four lines|^Identification line$/).count(),0);
        const cardPosition=()=>cards.evaluate(el=>el.getBoundingClientRect().top-el.closest(".signature-workspace").getBoundingClientRect().top);
        const beforeCopy=await cardPosition();
        await page.getByRole("button",{name:"Copy Email",exact:true}).click();
        const toast=page.locator(".workspace-toast");
        await toast.getByRole("status").filter({hasText:"Email copied."}).waitFor();
        assert(Math.abs(await cardPosition()-beforeCopy)<1,"Email copy feedback keeps the cards in place");
        assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),
          "//SIGNED//\nSAMPLE Q. CADET, C/Capt, AFROTC\nTraining Officer\n225th AFROTC Cadet Wing\nComm. 202-555-0100");
        await page.getByRole("button",{name:"Copy Memorandum",exact:true}).click();
        assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),"//SIGNED//\nSAMPLE Q. CADET, C/Capt, AFROTC\nTraining Officer");
        await page.getByRole("button",{name:"Copy Memorandum for record",exact:true}).click();
        assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),"//SIGNED//\nSAMPLE Q. CADET\n225 CW/XX");
        await toast.getByRole("status").filter({hasText:"Memorandum for record copied."}).waitFor();
        assert(Math.abs(await cardPosition()-beforeCopy)<1,"Memorandum copy feedback keeps the cards in place");
        await toast.getByRole("button",{name:"Dismiss notification"}).click();
        assert(Math.abs(await cardPosition()-beforeCopy)<1,"Dismissing copy feedback keeps the cards in place");
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        await page.getByRole("button",{name:"Copy Air Force Papers",exact:true}).click();
        assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),"C/Capt Cadet/225 CW/XX/202-555-0100/sqc/17 Sep 26");
        await toast.getByRole("button",{name:"Dismiss notification"}).click();
        await page.clock.setFixedTime(new Date("2026-09-18T04:30:00Z"));
        await page.getByRole("button",{name:"Copy Air Force Papers",exact:true}).click();
        assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),"C/Capt Cadet/225 CW/XX/202-555-0100/sqc/18 Sep 26");
        await page.getByRole("region",{name:"Air Force Papers",exact:true}).getByText(/18 Sep 26$/).waitFor();
        await toast.getByRole("button",{name:"Dismiss notification"}).click();
        await page.clock.setFixedTime(new Date());
        if (process.env.SHAMROCK_SCREENSHOT_DIR) {
          await page.evaluate(()=>document.querySelector(".workspace").scrollTo(0,0));
          await page.screenshot({path:`${process.env.SHAMROCK_SCREENSHOT_DIR}/signature-${width}.png`});
        }
        await openNavigation(page);
        await nav.getByRole("link",{name:"My excusals",exact:true}).click();
        await heading("My excusals").waitFor();
      }
      if(role==="Flight"){
        await openNavigation(page);
        await nav.getByRole("link",{name:"My Flight"}).click();
        await page.getByRole("button",{name:"Approve correction",exact:true}).waitFor();
        assert.equal(await page.getByRole("button",{name:"Deny request",exact:true}).count(),1);
        await page.getByRole("button",{name:"Approve correction",exact:true}).click();
        const review=page.getByRole("dialog",{name:"Approve this correction?"});
        await review.getByText("Test Cadet",{exact:true}).waitFor();
        assert.match(await review.innerText(),/Fixture roll call for Alpha Flight/);
        assert.match(await review.innerText(),/Current mark: A Absent/);
        assert.match(await review.innerText(),/Requested mark: P Present/);
        assert(await review.getByRole("button",{name:"Confirm approval"}).isVisible());
        assert.equal(calls.includes("POST /api/cadet"),false,"opening the confirmation does not approve the request");
        await review.getByRole("button",{name:"Cancel"}).click();
        await page.getByRole("cell",{name:"E Excused",exact:true}).waitFor();
        await page.getByRole("cell",{name:"P Present",exact:true}).waitFor();
        await page.getByText("No scheduled Flight events remain this semester.").waitFor();
        assert.equal(await page.getByRole("button",{name:"Refresh",exact:true}).count(),0);
        await page.getByLabel("Flight attendance event").selectOption("other");
        const repair=page.getByRole("button",{name:/Fixture Example, P, Present, correct attendance/});
        await repair.waitFor();
        const contact=page.getByRole("button",{name:"Contact details for Fixture Example"});
        await contact.focus();await contact.press("Enter");
        const card=page.getByRole("dialog",{name:"Fixture Example"});
        assert.equal(await card.getByRole("link",{name:schoolEmail}).getAttribute("href"),"mailto:"+schoolEmail);
        assert.equal(await card.getByRole("link",{name:phone}).getAttribute("href"),"tel:"+phone);
        await page.keyboard.press("Escape");
        assert.equal(await card.count(),0);
        const mark=page.locator('.flight-roll [data-mark="P"]');
        assert.ok(await repair.evaluate(button=>button.offsetWidth===button.closest("td").clientWidth));
        const fill=()=>mark.evaluate(cell=>getComputedStyle(cell).backgroundColor);
        const initialFill=await fill();
        assert.equal(initialFill,"rgb(193, 225, 205)");
        await mark.hover();
        assert.equal(await fill(),initialFill);
        const {width:markWidth,height:markHeight}=await repair.boundingBox();
        await repair.click({position:{x:markWidth-8,y:markHeight/2}});
        assert.equal(await repair.getAttribute("aria-pressed"),"true");
        const correct=page.getByRole("dialog",{name:"Correct attendance"});
        await correct.getByRole("heading",{name:"Example, Fixture for Earlier Mando"}).waitFor();
        await correct.getByLabel("Attendance code").selectOption("T");
        await correct.getByLabel("Reason").fill("Verified roll call");
        await correct.getByRole("button",{name:"Save correction"}).click();
        await page.locator('.flight-roll td[data-mark="T"] button').waitFor();
        assert.deepEqual(correction,{eventId:"other",personId:"one",expectedEventVersion:2,expectedBaseVersion:0,code:"T",reason:"Verified roll call"});
        assert.equal(await page.getByRole("button",{name:"Flight roles"}).count(),0);
        await page.locator(".flight-flags form").filter({hasText:"Check attendance"}).getByRole("button",{name:"Contact details for Test Cadet"}).click();
        const flagged=page.getByRole("dialog",{name:"Test Cadet"});
        await flagged.getByText("No email or phone number on file.").waitFor();
        await page.keyboard.press("Escape");
      }
      if (role === "Flight" || squadron) {
        await openNavigation(page);
        await nav.getByRole("link", {name:"Excusal queue",exact:true}).click();
      }
      if (role==="Flight" || squadron) {
        await page.locator(".excusal-queue tbody tr").first().waitFor();
        if(width===390) await page.getByRole("button",{name:"Filters"}).click();
        if (width===390) {
          const row=page.locator(".excusal-queue tbody tr").first();
          const fits=await row.evaluate(tr=>Array.from(tr.children).every(td =>
            td.getBoundingClientRect().right<=tr.getBoundingClientRect().right+1));
          assert(fits,"the full request and decision controls fit on a phone");
          assert.equal(await row.locator(".excusal-reason").evaluate(td=>getComputedStyle(td).gridArea.split(" /")[0]),"reason");
        }
        const sort=page.getByLabel("Sort by",{exact:true});
        assert.equal(await sort.inputValue(),"submission");
        assert.deepEqual(await sort.locator("option").allTextContents(),[
          "Oldest request","Newest request","Earliest event","Latest event",
        ]);
        assert.equal(await page.locator(".excusal-submitted-label").first().isVisible(), width===390);
        const beforeSort=calls.length;
        await page.getByLabel("Decision status").selectOption("");
        const names=page.locator(".excusal-cadet button");
        assert.deepEqual(await names.allTextContents(),["Test Requester","earlier","undated"]);
        await sort.selectOption({label:"Newest request"});
        assert.deepEqual(await names.allTextContents(),["earlier","Test Requester","undated"]);
        assert.equal(await page.locator(".excusal-event time").count(),2);
        await sort.selectOption({label:"Earliest event"});
        assert.deepEqual(await names.allTextContents(),["earlier","Test Requester","undated"]);
        await sort.selectOption({label:"Latest event"});
        assert.deepEqual(await names.allTextContents(),["Test Requester","earlier","undated"]);
        await sort.selectOption("submission");
        await page.getByLabel("Decision status").selectOption("Submitted");
        assert.equal(calls.length,beforeSort);
        if(width===390) await page.keyboard.press("Escape");
      }
      if (role==="Flight") {
        const row=page.locator(".excusal-queue tbody tr");
        for(const cell of [".excusal-reason",".excusal-code",".excusal-event",".excusal-submitted",".excusal-status"]) {
          await row.locator(cell).click();
          await page.getByRole("dialog",{name:"Request details"}).waitFor();
          await page.keyboard.press("Escape");
        }
        await row.getByRole("button",{name:/Request details/}).focus();
        await page.keyboard.press("Enter");
        await page.getByRole("dialog",{name:"Request details"}).waitFor();
        assert.equal(await page.getByRole("button",{name:/^(Approve|Deny)$/}).count(),0);
        assert.equal(await page.getByLabel("More decisions").count(),0);
        await page.keyboard.press("Escape");
      }
      if (squadron) {
        const row = page.locator(".excusal-queue tbody tr");
        await row.getByTitle(flight,{exact:true}).waitFor();
        assert.equal(await row.locator("td").nth(1).innerText(),"E");
        assert.match(await row.locator(".excusal-submitted time").innerText(),/09:20 EDT/);
        assert.match(await row.locator(".excusal-event time").innerText(),/Oct 14, 2026/);
        const bounds=await row.locator(".excusal-status").evaluate(cell=>{
          const pill=cell.firstElementChild.getBoundingClientRect(),box=cell.closest("tr").getBoundingClientRect();
          return {right:box.right-pill.right,left:pill.left-box.left};
        });
        assert(bounds.right>=5 && bounds.left>=0);
        if(width===390) {
          assert.equal(await row.getByRole("combobox",{name:"More decisions"}).count(),0);
          await row.locator(".excusal-event").click();
          const details=page.getByRole("dialog",{name:"Request details"});
          await details.getByRole("button",{name:"Supersede",exact:true}).click();
          await page.getByRole("dialog",{name:"Supersede excusal?"}).getByRole("button",{name:"Cancel"}).click();
          assert.equal(decision,undefined);
        }
        const actions = row.getByRole("button");
        for (const verb of ["Approve","Deny","Withdraw","Supersede"]) {
          if (width > 390 && (verb === "Withdraw" || verb === "Supersede")) await row.getByLabel("More decisions").selectOption({label:verb});
          else await actions.filter({hasText:new RegExp("^"+verb+"$")}).click();
          const confirm = page.getByRole("dialog",{name:verb+" excusal?"});
          await confirm.getByText("Test Requester",{exact:true}).waitFor();
          assert.match(await confirm.locator(".excusal-event-date").innerText(),/Oct 14, 2026/);
          assert.equal(decision,undefined);
          await confirm.getByRole("button",{name:"Cancel"}).click();
        }
        await row.getByRole("button",{name:"Approve",exact:true}).click();
        const confirm = page.getByRole("dialog",{name:"Approve excusal?"});
        if (preview) await confirm.getByLabel("Decision reason (optional)").fill("Reviewed conflict");
        await confirm.getByRole("button",{name:"Confirm decision"}).click();
        await page.getByText("No requests match these filters.",{exact:true}).waitFor();
        assert.deepEqual(decision,{requestId:"example",version:3,decision:"Approved",
          reason:preview ? "Reviewed conflict" : "Approved in the Excusals queue."});
      }
      if (role === "Cadet" && process.env.SHAMROCK_SCREENSHOT_DIR) {
        await page.screenshot({path:`${process.env.SHAMROCK_SCREENSHOT_DIR}/cadet-${width}.png`});
      }
      if (tabs.length) {
        await openNavigation(page);
        await nav.getByRole("link", {name:"My excusals"}).click();
        await heading("My excusals").waitFor();
        const personal=page.locator(".personal-excusals table");
        assert.deepEqual(await personal.locator("th").allTextContents(),["Event","Code","Excusal reason","Status","Decision reason"]);
        assert.deepEqual(await personal.locator("td").allInnerTexts(),[
          "TW-3 LLAB","E","Conflicting lab","Approved",width===390 ? "Decision reason\nReviewed schedule" : "Reviewed schedule",
        ]);
        const compose=page.locator(".cadet-compose");
        assert((await personal.boundingBox()).y < (await compose.boundingBox()).y);
        assert(await compose.getByRole("heading",{name:"Request an excusal"}).isVisible());
        assert(await compose.getByRole("button", {name:"Submit", exact:true}).isDisabled());
        if (role === "Cadet") {
          const event = compose.getByRole("combobox", {name:"Event", exact:true});
          const add = compose.getByRole("button", {name:"Add event", exact:true});
          const [eventBox, addBox, fieldBox] = await Promise.all([
            event.boundingBox(), add.boundingBox(),
            compose.locator(".excusal-event-input").boundingBox(),
          ]);
          assert(addBox.x >= eventBox.x + eventBox.width);
          assert(addBox.x + addBox.width < fieldBox.x + fieldBox.width);
          assert(addBox.y > fieldBox.y && addBox.y + addBox.height < fieldBox.y + fieldBox.height);
          assert.equal(addBox.height, 44);
          assert.equal(await add.locator("svg").evaluate(icon => getComputedStyle(icon).backgroundColor), "rgba(0, 0, 0, 0)");
          if (width === 1440) {
            await add.hover();
            assert.equal(await add.locator("svg").evaluate(icon => getComputedStyle(icon).backgroundColor), "rgb(227, 235, 242)");
          }
          const requestedCode = compose.getByRole("combobox", {name:"Requested code", exact:true});
          for (const picker of [event, requestedCode]) {
            const {appearance,backgroundImage,inset,textGap} = await picker.evaluate(select => {
              const style = getComputedStyle(select);
              const inset = Number(style.backgroundPositionX.match(/([\d.]+)px\)?$/)?.[1]);
              return {appearance:style.appearance,backgroundImage:style.backgroundImage,inset,
                textGap:parseFloat(style.paddingInlineEnd) - inset - parseFloat(style.backgroundSize)};
            });
            assert.equal(appearance,"none");
            assert.match(backgroundImage,/data:image\/svg\+xml/);
            assert(inset >= 10 && textGap >= 6,"leave room on both sides of the chevron");
          }
          assert.deepEqual(await event.locator('option:not([hidden])').allTextContents(), ["Secondary PT", "LLAB"]);
          await event.selectOption("type:llab");
          const llab = event.locator('optgroup[label="LLAB events"]');
          assert.deepEqual(await llab.locator("option").allTextContents(), ["TW-1 LLAB", "TW-2 LLAB"]);
          assert.deepEqual(await event.locator('option[value^="event:"]').allTextContents(), ["TW-1 LLAB", "TW-2 LLAB"]);
          assert.equal(await event.inputValue(), "");
          assert.equal((await event.locator("option[hidden]").textContent()).trim(), "Choose a week for LLAB");
          assert(await compose.getByRole("button", {name:"Submit", exact:true}).isDisabled());
          if (process.env.SHAMROCK_SCREENSHOT_DIR) {
            await page.screenshot({path:`${process.env.SHAMROCK_SCREENSHOT_DIR}/my-excusals-picker-${width}.png`});
          }
          await event.selectOption("type:secondary");
          assert.equal((await event.locator("option[hidden]").textContent()).trim(), "Choose a week for Secondary PT");
          assert.deepEqual(await event.locator('option[value^="event:"]').allTextContents(), ["TW-1 Secondary PT"]);
          await event.selectOption("type:llab");
          await event.selectOption("event:lab");
          assert.equal(await event.inputValue(), "event:lab");
          assert.deepEqual(await event.locator('option:not([hidden])').allTextContents(), ["Secondary PT", "LLAB"]);
          await event.focus();
          await page.keyboard.press("Tab");
          assert(await add.evaluate(button => button === document.activeElement));
          await page.keyboard.press("Enter");
          const second = compose.getByRole("combobox", {name:"Event 2", exact:true});
          assert(await second.evaluate(select => select === document.activeElement));
          assert.equal(await compose.getByRole("button", {name:"Remove event 1", exact:true}).count(), 0);
          const remove = compose.getByRole("button", {name:"Remove event 2", exact:true});
          const [removeBox, nextAddBox] = await Promise.all([remove.boundingBox(), add.boundingBox()]);
          assert.deepEqual(nextAddBox, addBox);
          assert.equal(removeBox.height, 44);
          assert(removeBox.y > nextAddBox.y + nextAddBox.height);
          await second.selectOption("type:llab");
          assert(await second.locator('option[value="event:lab"]').isDisabled());
          await second.selectOption("event:lab-next");
          await add.click();
          const third = compose.getByRole("combobox", {name:"Event 3", exact:true});
          assert(await third.locator('option[value="type:llab"]').isDisabled());
          await third.selectOption("type:secondary");
          await third.selectOption("event:pt");
          assert.equal(await add.count(), 0);
          await remove.click();
          const first = compose.getByRole("combobox", {name:"Event 1", exact:true});
          assert.equal(await first.inputValue(), "event:lab");
          assert.equal(await second.inputValue(), "event:pt");
          assert(await second.evaluate(select => select === document.activeElement));
          await compose.getByLabel("Reason", {exact:true}).fill("Fixture conflict");
          if (process.env.SHAMROCK_SCREENSHOT_DIR) {
            await page.screenshot({path:`${process.env.SHAMROCK_SCREENSHOT_DIR}/my-excusals-${width}.png`});
          }
          await compose.getByRole("button", {name:"Submit", exact:true}).click();
          await page.locator(".workspace-toast").getByText("You requested an excusal for TW-1 LLAB and TW-1 Secondary PT.", {exact:true}).waitFor();
          assert.equal(await compose.locator(".excusal-event-row").count(),1);
          assert.equal(await compose.getByLabel("Reason",{exact:true}).inputValue(),"");
          assert.ok(await compose.getByRole("button",{name:"Submit",exact:true}).isDisabled());
          assert.deepEqual(excusals, [{
            events: [{eventId:"lab", version:2}, {eventId:"pt", version:3}],
            outcome:"E", reason:"Fixture conflict",
          }]);
        }
        await openNavigation(page);
        await nav.getByRole("link", {name:"My profile"}).click();
        assert.equal(await page.locator('nav [aria-current="page"]').textContent(), "My profile");
        await page.getByLabel("First name", {exact:true}).waitFor();
        if (role === "Cadet" && width === 1440) {
          const profileFields = page.locator(".profile-section .cadet-fields").first();
          for (const [viewport,columns] of [[768,1],[1440,2]]) {
            await page.setViewportSize({width:viewport,height:850});
            assert.equal(await profileFields.evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(" ").length),columns);
          }
        }
        assert(await page.getByText("Other cadets see this address in the directory. To change how you sign in, open Account settings.").isVisible());
        const saveProfile=page.getByRole("button",{name:"Save changes",exact:true});
        assert(await saveProfile.isDisabled());
        const firstName=page.getByLabel("First name",{exact:true});
        await firstName.fill("Fixture");
        assert(await saveProfile.isEnabled());
        await firstName.fill("Sample");
        assert(await saveProfile.isDisabled());
        assert.equal(await page.getByText(/Have your school email/).count(),0,"Sign-in email management no longer uses a profile banner");
        if(role==="Cadet"){
          const settings=page.getByRole("dialog",{name:"Account settings"});
          const openSettings=()=>page.getByRole("button",{name:"Account settings",exact:true}).click();
          await openSettings();
          await settings.getByRole("heading",{name:"School email",exact:true}).waitFor();
          assert.equal(await settings.getByText(schoolEmail,{exact:true}).count(),1);
          assert(await settings.getByRole("button",{name:"Add another school email"}).isVisible());
          assert.equal(await settings.getByRole("link").count(),1);
          assert.equal(await settings.getByRole("link",{name:"Continue to password setup"}).getAttribute("href"),"/auth/email/login?intent=reset");
          if(process.env.SHAMROCK_SCREENSHOT_DIR)await settings.screenshot({path:process.env.SHAMROCK_SCREENSHOT_DIR+"/school-email-"+width+".png"});
          await page.keyboard.press("Escape");
          accountState={...accountState,emails:[schoolEmail,"alias@example.invalid"],canSetPassword:true};
          await openSettings();
          await settings.getByText("alias@example.invalid").waitFor();
          assert(await settings.getByLabel("New password",{exact:true}).isVisible());
          assert.equal(await settings.getByRole("link").count(),0);
          await page.keyboard.press("Escape");
          accountState={...accountState,hasPassword:true,canSetPassword:false};
          await openSettings();
          await settings.getByLabel("Current password").waitFor();
          assert(await settings.getByRole("link",{name:"Forgot your password?"}).isVisible());
          await page.keyboard.press("Escape");
        }
        if (preview) assert.equal(await page.getByText("Acting as Sample Cadet").count(),0);
        for (const field of ["First name","Last name","AS year","Rank","Role","University","Contact email"])
          assert(await page.getByLabel(field,{exact:true}).isVisible());
        const afsc = page.getByLabel("Air Force Specialty Code (AFSC)");
        assert(await page.locator(".profile-header").getByLabel("Directory photo link").isVisible());
        for(const [field,resource] of [["CIP code","Find your major’s CIP code"],["Air Force Specialty Code (AFSC)","Officer classification directory (DAFOCD)"]]){
          const input=page.locator(".profile-input").filter({has:page.getByLabel(field,{exact:true})});
          assert(await input.getByRole("link",{name:resource}).isVisible());
        }
        const gap=await page.locator(".profile-form").evaluate(form=>
          form.querySelector(".profile-actions").getBoundingClientRect().top-form.querySelector(":scope > fieldset").getBoundingClientRect().bottom);
        assert(gap>=0 && gap<=18,"profile footer gap "+gap);
        assert.equal(await afsc.inputValue(),"13N – Nuclear and Missile Operations ".repeat(6).trim());
        assert(await afsc.evaluate(el => el.validity.valid && el.list.options.length > 10));
        await afsc.fill("Typo");
        assert.equal(await afsc.evaluate(el=>el.checkValidity()),false);
        await afsc.fill("Undecided");
        assert(await afsc.evaluate(el=>el.checkValidity()));
        if (width === 390) await page.getByLabel("Profile initials").waitFor();
        else await page.waitForFunction(() => document.querySelector(".profile-portrait img")?.naturalWidth > 0);
        assert.equal(await afsc.evaluate(el => el.tagName), "INPUT");
        assert.equal(await page.getByRole("link",{name:"Open original photo"}).count(),0);
        await page.getByRole("button",{name:"Preview photo of Sample Cadet"}).click();
        assert.equal(await page.getByRole("link",{name:"Open original photo"}).getAttribute("href"), "https://drive.google.com/file/d/fictional-photo/view");
        const previewDialog=page.getByRole("dialog",{name:"Photo of Sample Cadet"});
        const box=await previewDialog.boundingBox();
        if(width===390) await page.touchscreen.tap(2,Math.max(1,box.y-2));
        else await page.keyboard.press("Escape");
        await previewDialog.waitFor({state:"detached"});
        assert.equal(new URL(page.url()).pathname,"/me/profile");
        await page.goBack();
        await heading("My excusals").waitFor();
        await page.goForward();
        await heading("My profile").waitFor();
        await openNavigation(page);
        await nav.getByRole("link",{name:"My attendance",exact:true}).click();
        const matrix=page.getByRole("table",{name:"Attendance",exact:true});
        const before=await matrix.boundingBox();
        await page.getByRole("button",{name:/TW-1 LLAB.*A, Absent/}).click();
        const after=await matrix.boundingBox();
        assert.equal(after.y,before.y);
        await page.getByRole("dialog",{name:"Request correction"}).waitFor();
        await page.getByLabel("Requested code").selectOption("P");
        await page.getByLabel("Reason",{exact:true}).fill("Fixture review");
        if(width===390){
          const initialScroll=await page.evaluate(()=>window.scrollY);
          await page.evaluate(()=>{
            Object.defineProperty(window.visualViewport,"offsetTop",{value:100,configurable:true});
            window.scrollBy(0,100);
          });
          await page.getByLabel("Reason",{exact:true}).blur();
          assert.equal(await page.evaluate(()=>window.scrollY),initialScroll,"Keep the selected week in view");
          await page.evaluate(()=>{delete window.visualViewport.offsetTop;});
          const sheet=page.getByRole("dialog",{name:"Request correction"});
          const send=sheet.getByRole("button",{name:"Send for Flight review"});
          const bounds=await sheet.boundingBox(), action=await send.boundingBox();
          assert.ok(action.y+action.height<=Math.min(bounds.y+bounds.height,page.viewportSize().height),
            "The correction form should show the whole review button");
          const firstMark=page.getByRole("button",{name:/TW-1 LLAB.*A, Absent/});
          const presentMark=page.getByRole("button",{name:/TW-3 LLAB.*P, Present/});
          await presentMark.tap();
          await firstMark.tap();
          const requested=page.getByLabel("Requested code");
          assert.equal(await requested.inputValue(),"");
          assert.equal(await requested.evaluate(node=>node.validity.valueMissing),true);
          assert.equal(await page.getByLabel("Reason",{exact:true}).inputValue(),"Fixture review");
          await firstMark.tap();
          await presentMark.tap();
          await requested.selectOption("P");
        }
        const secondMark=page.getByRole("button",{name:/TW-2 LLAB.*A, Absent/});
        if(width===390) await secondMark.tap();
        else await secondMark.click({modifiers:["Shift"]});
        assert.equal(await page.getByRole("group",{name:"Attendance selection"}).count(),0);
        assert.equal(await page.getByLabel("Requested code").inputValue(),"P");
        assert.equal(await page.getByLabel("Reason",{exact:true}).inputValue(),"Fixture review");
        await page.getByRole("button",{name:"Send for Flight review"}).click();
        const saved = page.getByRole("status").filter({hasText:"You sent 2 correction requests for Flight review."});
        await saved.waitFor();
        assert.deepEqual(await matrix.boundingBox(), before, "the save confirmation keeps the attendance table in place");
        const toast = page.locator(".workspace-toast[data-tone]");
        const bounds = await toast.boundingBox();
        assert(bounds.x >= 0 && bounds.x + bounds.width <= width && bounds.y + bounds.height <= 850);
        if (process.env.SHAMROCK_SCREENSHOT_DIR && role === "Cadet")
          await page.screenshot({path:`${process.env.SHAMROCK_SCREENSHOT_DIR}/saved-${width}.png`});
        const dismiss = toast.getByRole("button", {name:"Dismiss notification"});
        if (width === 390) await dismiss.tap();
        else if (role !== "Cadet") await dismiss.click();
        await saved.waitFor({state:"hidden", timeout:9000});
        assert.deepEqual(await matrix.boundingBox(), before, "hiding the confirmation keeps the attendance table in place");
        assert.deepEqual(flags,["llab","lab2"]);
        await openNavigation(page);
        await nav.getByRole("link",{name:"Submit attendance",exact:true}).click();
        const picker=page.getByLabel("Attendance event");
        await page.getByLabel("Event type",{exact:true}).waitFor();assert.equal(await picker.count(),0);
        await page.getByLabel("Event type",{exact:true}).selectOption("llab");
        assert.deepEqual(await picker.locator("option").allTextContents(),["Choose a training week","TW-16 LLAB"]);
        holdRoster=Promise.withResolvers();
        await picker.selectOption("lab16");
        await page.getByRole("status",{name:"Loading event roster"}).waitFor();
        const submitPosition=page.locator(".cadet-inline-actions .primary");
        const searchBox=page.getByRole("searchbox",{name:"Find a cadet"});
        const formBounds=async()=>Promise.all([submitPosition,searchBox].map(control=>control.boundingBox()));
        const pendingBounds=await formBounds();
        assert(await submitPosition.isDisabled() && await searchBox.isDisabled());
        holdRoster.resolve();
        const seniors=page.getByRole("group",{name:"AS400",exact:true});
        await seniors.waitFor();
        assert.deepEqual(await formBounds(),pendingBounds,"loading the roster must not move the search or submit controls");
        const reportActions = page.locator(".attendance-report-actions");
        const actions = await reportActions.boundingBox();
        const rosterHeading = await page.getByRole("heading",{name:"Alpha Flight",exact:true}).boundingBox();
        assert(rosterHeading.y - (actions.y + actions.height) >= 16, "leave space between the report actions and roster heading");
        const checkPhoneActions = async labels => {
          for (const phoneWidth of [390, 320]) {
            await page.setViewportSize({width:phoneWidth,height:850});
            await page.evaluate(() => document.fonts.ready);
            const buttons = await reportActions.getByRole("button").evaluateAll(elements => elements.map(button => {
              const {top,left,right,height} = button.getBoundingClientRect();
              const label = button.querySelector(".attendance-action-short");
              const text = document.createRange();
              text.selectNodeContents(label);
              const bounds = text.getBoundingClientRect();
              return {top,left,right,height,label:label.textContent,lines:text.getClientRects().length,
                inlinePadding:Math.min(bounds.left-left,right-bounds.right)};
            }));
            assert.deepEqual(buttons.map(button => button.label), labels);
            assert(buttons.every(button => button.top === buttons[0].top), "keep all report actions on one row");
            assert(buttons.every(button => button.left >= 0 && button.right <= phoneWidth && button.height >= 48),
              "keep report actions readable and tappable within the viewport");
            assert(buttons.every(button => button.lines === 1 && button.inlinePadding >= 10),
              "keep each label on one line with breathing room on both sides");
          }
          await page.setViewportSize({width,height:850});
        };
        if (width === 390) await checkPhoneActions(["Submit","Save draft","All cadets"]);
        assert.deepEqual(await seniors.locator("label").allTextContents(),["Able, Amy","Able, Zoe","Zed, Ron"]);
        assert.deepEqual(await page.locator(".cadet-form legend").allTextContents(),["AS400","AS100"]);
        const rosterLayout=()=>page.locator('.report-roster-heading, [data-guide-target="report-search"], .report-checklist label')
          .evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().top+window.scrollY));
        const positions=await rosterLayout();
        const firstCadet=seniors.getByLabel("Able, Amy");
        await firstCadet.check();
        assert.deepEqual(await rosterLayout(),positions,"Checking the first name moved the roster");
        await firstCadet.uncheck();
        assert.deepEqual(await rosterLayout(),positions,"Clearing all checkmarks moved the roster");
        await firstCadet.check();
        const reviewButton=page.locator('[data-guide-target="report-checked"]');
        await reviewButton.click();
        const reviewPositions=await rosterLayout();
        const secondCadet=seniors.getByLabel("Able, Zoe");
        await secondCadet.check();
        assert.deepEqual(await rosterLayout(),reviewPositions,"Review must stay put when adding a cadet");
        await secondCadet.uncheck();
        await firstCadet.uncheck();
        assert.deepEqual(await rosterLayout(),reviewPositions,"Review must stay put when clearing the last checkmark");
        await firstCadet.check();
        await reviewButton.click();
        if(width===390){
          await searchBox.focus();
          await searchBox.evaluate(el=>window.scrollTo(0,el.getBoundingClientRect().top+window.scrollY-172));
        }
        const searchTop=(await searchBox.boundingBox()).y;
        await searchBox.fill("Tom");
        assert.equal(await seniors.count(),0);
        assert.equal(await page.locator(".report-presence-count").count(),0);
        assert.equal((await rosterLayout())[2],positions[2],"Searching moved the first row");
        if(width===390){
          assert.ok(Math.abs(searchTop-172)<2,"Leave room for the keyboard below roster search");
          assert.ok(Math.abs((await searchBox.boundingBox()).y-searchTop)<2,"Filtering moved roster search");
          const match=page.getByLabel("Able, Tom");
          await match.tap();
          assert.ok(await match.isChecked(),"The tap that leaves the search field should check the cadet");
          await match.tap();
        }
        await page.getByLabel("Find a cadet").fill("");
        assert(await seniors.getByLabel("Able, Amy").isChecked());
        const target=seniors.locator("label");
        if(width===390){
          await target.last().scrollIntoViewIfNeeded();
          const taps=await target.evaluateAll(labels=>labels.slice(1).map(label=>{
            const box=label.getBoundingClientRect();
            return [box.right-8,box.y+box.height/2,box.height];
          }));
          for(const [x,y,height] of taps){assert(height>=44);await page.touchscreen.tap(x,y);}
        } else {await target.nth(1).click();await target.nth(2).click();}
        assert.equal(await page.getByLabel("Report coverage").count(),0);
        assert.equal(await page.getByRole("button",{name:"Submission options"}).count(),0);
        assert.equal(await page.getByLabel("Entire Flight accounted for").count(),0);
        await page.getByRole("button",{name:width===390?"All cadets":"Show all cadets"}).click();
        await page.getByRole("heading",{name:"All active cadets"}).waitFor();
        const outside=page.locator(".report-checklist label").filter({hasText:"Outside, Cadet"});
        const crossFlight=page.locator(".report-checklist label").filter({hasText:"Cross-Flight, Cadet"});
        await crossFlight.waitFor();
        if (width === 390) await checkPhoneActions(["Submit","Save draft","My Flight"]);
        for(const row of [outside,crossFlight]) assert.deepEqual(await row.locator("small").allTextContents(),["Bravo"]);
        assert(await outside.getByRole("checkbox").isDisabled());
        await crossFlight.getByRole("checkbox").check();
        await page.getByRole("button",{name:width===390?"My Flight":"Return to event roster"}).click();
        await page.getByText(/Uncheck Cadet Cross-Flight before switching back/).waitFor();
        assert.equal(await page.locator(".report-checklist input:checked").count(),4);
        await page.getByRole("button",{name:width===390?"Save draft":"Save for later"}).click();
        await page.getByRole("button",{name:"Draft saved",exact:true}).waitFor();
        await openNavigation(page);
        await nav.getByRole("link",{name:"Cadet directory",exact:true}).click();
        const directory=page.locator(".cadet-roster");
        await directory.getByText("Directory Peer",{exact:true}).waitFor();
        const names=directory.locator(".member-name");
        await names.first().click();
        assert.equal(await page.getByRole("dialog",{name:"Cadet profile"}).count(),0);
        assert.deepEqual(await names.allTextContents(),["Senior Sample","Directory Peer"]);
        if (width===390) await page.getByRole("button",{name:"Filters",exact:true}).click();
        assert.equal(await page.getByLabel("Roster status").count(),0);
        await page.getByRole("combobox",{name:"Squadron",exact:true}).selectOption("Blue");
        assert.deepEqual(await names.allTextContents(),["Directory Peer"]);
        assert.deepEqual(await page.getByRole("combobox",{name:"Flight",exact:true}).locator("option").allTextContents(),["All flights","Alpha"]);
        await page.getByRole("combobox",{name:"Squadron",exact:true}).selectOption("");
        if (width===390) await page.keyboard.press("Escape");
        await directory.getByRole("button",{name:"Sort by AFSC",exact:true}).click();
        assert.deepEqual(await names.allTextContents(),["Directory Peer","Senior Sample"]);
        const peerRow=directory.getByRole("row").filter({hasText:"Directory Peer"});
        for (const value of ["Blue","Notre Dame","13N","Active 3/4"]) {
          assert(await peerRow.locator(".profile-tag,.status").filter({hasText:value}).count());
        }
        assert.equal(await peerRow.locator("td.formation").count(),2);
        await page.getByRole("button",{name:"Columns",exact:true}).click();
        const options=page.getByRole("region",{name:"Columns"});
        assert(await options.getByLabel("Phone",{exact:true}).isChecked());
        assert(await peerRow.getByText("202-555-0199",{exact:true}).count());
        assert(await peerRow.getByRole("button",{name:"Preview photo of Directory Peer"}).count());
        await options.getByLabel("Filter column",{exact:true}).selectOption("afsc");
        await options.getByLabel("Filter by AFSC",{exact:true}).fill("17S");
        assert.deepEqual(await names.allTextContents(),["Senior Sample"]);
        await page.keyboard.press("Escape");
        assert.equal(await page.getByRole("button",{name:"Add cadet"}).count(),0);
        await openNavigation(page);
        await nav.getByRole("link",{name:"Leadership",exact:true}).click();
        await page.getByRole("button",{name:"Focus on Operations Group",exact:true}).click();
        await page.getByRole("button",{name:"Focus on Blue Squadron",exact:true}).click();
        await page.getByRole("button",{name:"Focus on Alpha Flight",exact:true}).click();
        const chart=page.locator(".org-canvas");
        await chart.locator(".org-root").getByText("Alpha Flight",{exact:true}).waitFor();
        assert.equal(await chart.getByText("Gold Squadron",{exact:true}).count(),0);
        await page.getByRole("button",{name:"Back to Blue Squadron"}).click();
        await chart.locator(".org-root").getByText("Blue Squadron",{exact:true}).waitFor();
        await page.getByRole("button",{name:"Contact details for Directory Peer",exact:true}).click();
        await page.getByRole("link",{name:"202-555-0199",exact:true}).waitFor();
        assert.equal(await page.getByRole("button",{name:"Add contact",exact:true}).count(),0);
        await page.keyboard.press("Escape");
        if(width===390) await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));

        await openNavigation(page);
        await nav.getByRole("link",{name:"Submit attendance",exact:true}).click();
        await page.getByRole("button",{name:"Draft saved",exact:true}).waitFor();
        assert.equal(await page.evaluate(()=>window.scrollY),0);
        await page.getByLabel("Event type",{exact:true}).selectOption("secondary");
        const banner=page.locator(".draft-banner");
        const fits=await banner.evaluate(el=>{
          const [label,resume,discard]=Array.from(el.children,node=>node.getBoundingClientRect());
          return resume.y===discard.y && label.left<resume.left && resume.right<=discard.left && discard.right<=innerWidth;
        });
        assert(fits,"draft actions share one row");
        if(width===390) {
          await page.setViewportSize({width:320,height:844});
          assert(await banner.evaluate(el=>el.scrollWidth<=el.clientWidth && el.querySelectorAll("button")[0].offsetTop===el.querySelectorAll("button")[1].offsetTop));
          await page.setViewportSize({width,height:844});
        }
        assert.equal(await page.locator(".workspace-toast[data-tone]").count(),0,"earlier page notices do not precede the draft");
        if(process.env.SHAMROCK_SCREENSHOT_DIR && role==="Cadet")await page.screenshot({path:process.env.SHAMROCK_SCREENSHOT_DIR+"/draft-"+width+".png"});
        await banner.getByRole("button",{name:"Resume draft"}).click();
        await page.getByRole("button",{name:"Draft saved",exact:true}).waitFor();
        assert.equal(await page.locator(".report-checklist input:checked").count(),4);
        const rosterSearch=page.getByLabel("Find a cadet");
        await rosterSearch.fill("No matching cadet");
        await rosterSearch.press("Enter");
        assert.equal(submissions.length,0);
        assert.equal(await rosterSearch.inputValue(),"No matching cadet");
        await rosterSearch.fill("Tom");
        await page.getByRole("button",{name:"Submit attendance",exact:true}).click();
        await page.waitForFunction(()=>!document.querySelector('[name="event"]')?.value);
        const confirmation=page.locator(".workspace-toast");
        await confirmation.getByRole("status").filter({hasText:"You submitted attendance for 4 cadets at TW-16 LLAB."}).waitFor();
        assert.equal(await confirmation.evaluate(el=>getComputedStyle(el).position),"fixed");
        const resetField=page.getByLabel("Event type",{exact:true});
        const resetBounds=await resetField.boundingBox();
        await confirmation.getByRole("button",{name:"Dismiss notification"}).click();
        assert.deepEqual(await resetField.boundingBox(),resetBounds,"Dismissing feedback moved the event picker");
        assert.deepEqual(submissions[0].present.sort(),["extra","fixture1","fixture2","fixture3"]);
        assert.equal(submissions[0].completeness,"partial");
        assert.equal(submissions[0].showAll,true);
        assert(await page.evaluate(()=>[localStorage,sessionStorage].every(store=>Object.keys(store).every(k=>!k.startsWith("shamrock.reportDraft.")))));
        await page.getByLabel("Event type",{exact:true}).selectOption("secondary");
        assert.equal(await picker.inputValue(),"");
        assert.equal(await page.getByRole("checkbox").count(),0);
      } else {
        await page.getByRole("heading",{name:"Step 1 of 2"}).waitFor();
        for(const [name,value] of [["University","Notre Dame"],["First name","Sample"],["Last name","Cadet"],
          ["Graduation year","2029"],["Phone",phone],["Date of birth","2006-03-12"]]) await page.getByLabel(name,{exact:true}).fill(value);
        await page.getByLabel("AS year",{exact:true}).selectOption("AS100");
        await page.getByLabel("Flight",{exact:true}).selectOption("alpha");
        await page.getByRole("button", {name:"Continue"}).click();
        await page.getByRole("heading",{name:"Step 2 of 2"}).waitFor();
        await page.getByLabel("Hometown",{exact:true}).fill("Example");
        await page.getByLabel("Home state",{exact:true}).fill("Indiana");
        await page.getByRole("button",{name:"Create profile",exact:true}).click();
        const receipt=page.getByText("Your SHAMROCK profile is ready.");
        await receipt.waitFor();
        await page.getByRole("button",{name:"Dismiss",exact:true}).waitFor();
        assert(await receipt.evaluate(el=>{
          const r=el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        }),"the welcome guide must leave the registration result visible");
        await page.getByRole("button",{name:"Dismiss",exact:true}).click();
      }
      await openNavigation(page);
      await page.getByRole("button", {name:preview ? "Exit view" : "Sign out"}).waitFor();
      if (width === 390) await page.keyboard.press("Escape");
      const layout = await page.evaluate(() => {
        const sidebar = document.querySelector(".mobile-bar, .sidebar").getBoundingClientRect();
        const main = document.querySelector(".workspace").getBoundingClientRect();
        return { alongside:sidebar.right <= main.left + 1, stacked:sidebar.bottom <= main.top + 1,
          fits:document.documentElement.scrollWidth <= innerWidth };
      });
      assert(layout.fits && (width === 390 ? layout.stacked : layout.alongside), JSON.stringify(layout));
      assert.deepEqual(errors, []);
      const expectedCalls = ["POST /api/session", "GET /api/cadet?section=attendance"];
      if (preview) expectedCalls.push("GET /api/cadet?section=attendance");
      if (role === "Cadet") expectedCalls.push("GET /api/cadet?section=resources","GET /api/cadet?section=signature");
      if (registered) expectedCalls.push("POST /api/cadet","GET /api/cadet?section=attendance");
      if (role === "Flight") expectedCalls.push(
        "GET /api/cadet", "GET /api/cadet?section=flight", "GET /api/cadet?section=flight",
        "GET /api/cadet?section=flight:other", "POST /api/cadet", "GET /api/cadet",
        "GET /api/cadet?section=flight:other", "GET /api/cadet?section=excusals",
      );
      if (squadron) expectedCalls.push("GET /api/cadet?section=excusals", "POST /api/cadet", "GET /api/cadet?section=excusals");
      if (tabs.length) expectedCalls.push(
        "GET /api/cadet", ...(role === "Cadet" ? ["POST /api/cadet", "GET /api/cadet"] : []), "GET /api/cadet?section=profile", ...(role === "Cadet" ? Array(3).fill("GET /api/account") : []), "GET /api/cadet", "GET /api/cadet?section=profile",
        "GET /api/cadet?section=attendance", "POST /api/cadet", "POST /api/cadet", "GET /api/cadet?section=attendance",
        "GET /api/cadet?section=report", "GET /api/cadet?section=report:lab16", "GET /api/cadet?section=report-all:lab16",
        "GET /api/cadet?section=directory", "GET /api/cadet?section=leadership",
        "GET /api/cadet?section=report", "GET /api/cadet?section=report-all:lab16", "GET /api/cadet?section=report-all:lab16",
        "POST /api/cadet",
      );
      if (tabs.length) {
        // Returning to the cached form can start the draft roster and section
        // reads in either order. Both must finish before the submission.
        const draftReads = expectedCalls.lastIndexOf("GET /api/cadet?section=leadership") + 1;
        const nextAction = expectedCalls.lastIndexOf("POST /api/cadet");
        assert.deepEqual(calls.slice(0, draftReads), expectedCalls.slice(0, draftReads));
        assert.deepEqual(calls.slice(draftReads, nextAction).sort(), expectedCalls.slice(draftReads, nextAction).sort());
        assert.deepEqual(calls.slice(nextAction), expectedCalls.slice(nextAction));
      } else {
        assert.deepEqual(calls, expectedCalls);
      }
      await page.close();
    }
  }
  // A Directory member with panel permissions can move between both sets of
  // pages in one menu and session, including via browser history.
  for (const width of [1440,390]) {
    const page=await browser.newPage({viewport:{width,height:850}});
    let sessions=0, documents=0, full=false, failMenu=false, menuFailures=0, active=false;
    const errors=[],views=[];
    let releaseMain,releaseFlight;
    const mainGate=new Promise(resolve=>{releaseMain=resolve;});
    const flightGate=new Promise(resolve=>{releaseFlight=resolve;});
    page.on("pageerror", error => errors.push(error.message));
    page.on("request",r=>{if(r.resourceType()==="document") documents++;});
    await page.route("**/api/**",async route=>{
      const url=new URL(route.request().url());
      if(url.pathname==="/api/session"){
        sessions++;
        return route.fulfill({json:{hosted:true,analytics:true,csrf:"fixture",guideProgress:{},cadetWorkspace:true,schoolLogin:false,schoolWingAccess:full,
          administratorView:full ? active && route.request().headers()["x-shamrock-view"]==="fixture-view" : undefined}});
      }
      if(url.pathname==="/api/analytics/view"){
        const view=route.request().postDataJSON();
        assert.equal(route.request().headers()["x-shamrock-csrf"],"fixture");
        assert(Object.keys(view).every(k=>["page","workspace","ttfb","paint","switchMs"].includes(k)));
        views.push(view);
        return route.fulfill({json:{ok:true}});
      }
      if(url.pathname==="/api/semester/current"){
        if(active) await flightGate;
        return route.fulfill({json:{allowed:active}});
      }
      if(url.pathname==="/api/state" && active) await mainGate;
      if(url.pathname==="/api/administrator-view"){
        assert.equal(route.request().headers()["x-shamrock-csrf"],"fixture");
        active=route.request().postDataJSON().active;
        return route.fulfill({json:{id:active?"fixture-view":""}});
      }
      if(url.pathname==="/api/navigation" && failMenu) {
        failMenu=false; menuFailures++;
        return route.fulfill({status:503,json:{error:{message:"Unavailable"}}});
      }
      if(url.pathname==="/api/navigation")return route.fulfill({json:url.searchParams.get("include")==="personal"
        ? {personal:{name:"Sample Cadet",role:"Alpha Flight Commander",flightCommander:true,squadron:false}} : {leadership:{full,canViewAs:full}}});
      if(url.pathname==="/api/cadet")return route.fulfill({json:{
        linked:true,writable:true,profile:{personId:"fixture",flightId:"alpha"},flights:[],requests:[],queue:[],actions:[],events:[],flightCommander:true,section:url.searchParams.get("section"),
      }});
      if(url.pathname==="/api/state" && full)return route.fulfill({json:{
        meta:{hosted:true,viewAsEnabled:true},manifest:{access:{capabilities:{fullSnapshot:true,canViewAs:true}}},
        browse:{profile:"overview"},overview:{activeCadets:4},birthdayCalendar:[]
      }});
      if(url.pathname==="/api/wing-charts")return route.fulfill({json:{history:[]}});
      if(url.pathname==="/api/state")return route.fulfill({json:{
        meta:{hosted:true},manifest:{access:{capabilities:{fullSnapshot:false}}},browse:{profile:"attendance"},
        list:{access:{capabilities:{fullSnapshot:false}},people:[],events:[],terms:[],flights:[],requests:[],attendance:[]},
      }});
      return route.abort();
    });
    await page.goto(origin+"/me/requests");
    const nav=page.getByRole("navigation",{name:"Main navigation"});
    const checkMenu=async()=>{
      await openNavigation(page);
      await nav.getByRole("link",{name:"My profile",exact:true}).waitFor();
      await nav.getByRole("link",{name:"Attendance records",exact:true}).waitFor();
      assert.deepEqual(await nav.getByRole("link").allTextContents(),[...selfService,"My Flight","Excusal queue","Submit attendance","Attendance records",...wingResources]);
    };
    await page.getByRole("heading",{name:"My excusals",level:1,exact:true}).waitFor();
    await page.getByRole("button",{name:"Dismiss",exact:true}).click();
    await checkMenu();
    await nav.getByRole("link",{name:"Attendance records",exact:true}).click();
    await page.getByRole("heading",{name:"Attendance records",level:1}).waitFor();
    assert.equal(new URL(page.url()).pathname,"/attendance");
    await checkMenu();
    await nav.getByRole("link",{name:"My excusals",exact:true}).click();
    await page.getByRole("heading",{name:"My excusals",level:1,exact:true}).waitFor();
    await page.goBack();
    await page.getByRole("heading",{name:"Attendance records",level:1}).waitFor();
    assert.equal(sessions,1);
    assert.equal(documents,1);
    full=true; failMenu=true;
    const recoveredMenu = page.waitForResponse(response => response.ok() && response.url().endsWith("/api/navigation?include=leadership"));
    await page.goto(origin+"/me/requests");
    await page.getByRole("heading",{name:"My excusals",level:1}).waitFor();
    await openNavigation(page);
    assert.equal(await page.getByRole("button",{name:"Retry loading menu"}).count(),0);
    await recoveredMenu;
    assert.equal(menuFailures,1,"the menu recovers after a transient failure");
    const switcher=page.getByRole("button",{name:"View as administrator",exact:true});
    await switcher.waitFor();
    assert.equal(await page.getByRole("link",{name:"Assistant",exact:true}).count(),0);
    const flightFirst=width===1440;
    const first=page.waitForResponse(r=>r.ok() && r.url().includes(flightFirst ? "/api/semester/current" : "/api/state"));
    if(flightFirst) releaseFlight(); else releaseMain();
    await switcher.click();
    await first;
    await page.waitForFunction(()=>document.querySelector('nav[aria-label="Main navigation"]')?.getAttribute("aria-busy")==="true");
    assert.equal(await nav.getByRole("link",{includeHidden:true}).count(),0,"no partial menu during switch");
    releaseMain();
    releaseFlight();
    await page.getByRole("heading",{name:"Wing overview",level:1}).waitFor();
    assert.equal(new URL(page.url()).pathname,"/overview");
    await openNavigation(page);
    await nav.getByRole("link",{name:"Flight assignments",exact:true}).waitFor();
    await nav.getByRole("link",{name:"System tools",exact:true}).waitFor();
    assert(views.some(v=>v.workspace==="cadet" && v.page==="My excusals"));
    const homeLink=page.locator(".sidebar").getByRole("link",{name:"SHAMROCK home",exact:true});
    await page.getByRole("button",{name:"View as",exact:true}).waitFor();
    assert.equal(await homeLink.getAttribute("href"),"/overview");
    assert.equal(await page.getByRole("link",{name:"Assistant",exact:true}).count(),0);
    assert.equal(sessions,3,"recheck the workspace after switching");
    assert.equal(active,true);
    assert.equal(await nav.getByRole("link",{name:"My Flight",exact:true}).count(),0);
    assert.equal(await nav.getByRole("link",{name:"My profile",exact:true}).count(),0);
    assert.equal(await nav.getByRole("link",{name:"Signature Block",exact:true}).count(),0);
    await page.locator(".sidebar-bottom").getByRole("button",{name:"Exit view",exact:true}).click();
    await page.waitForURL("**/me/attendance");
    await openNavigation(page);
    await switcher.waitFor();
    assert.equal(await nav.getByRole("link",{name:"System tools",exact:true}).count(),0);
    assert.equal(active,false);
    await page.goto(origin+"/overview");
    await page.waitForURL("**/me/overview");
    assert.equal(active,false,"a direct URL does not re-enter administrator view");
    const preview={personId:"fixture",status:"ready",entryAuditId:"entry"};
    let currentPreview={...preview,status:"starting"}, unavailable=false, entries=0, exits=0;
    await page.route("**/api/session",route=>route.fulfill({json:{hosted:true,cadetWorkspace:true,csrf:"fixture",viewAs:currentPreview}}));
    await page.route("**/api/view-as",route=>{
      const request=route.request().postDataJSON();
      assert.equal(request.entryAuditId,"entry");
      if(request.personId===null) { currentPreview=null; exits++; }
      else {
        assert.equal(request.personId,"fixture");
        if (++entries===1) return route.fulfill({status:503,json:{error:{message:"Unavailable"}}});
        currentPreview=preview;
      }
      return route.fulfill({json:{viewAs:currentPreview,directoryWorkspace:!!currentPreview}});
    });
    await page.route("**/api/cadet**",route=>unavailable
      ? route.fulfill({status:403,json:{error:{code:"VIEW_AS_UNAVAILABLE",message:"Stale preview"}}})
      : route.fallback());
    await page.goto(origin+"/me/requests");
    await page.getByRole("heading",{name:"My excusals",level:1}).waitFor();
    assert.equal(entries,2,"an interrupted entry resumes using the existing audit");
    assert.equal(await page.title(),"My excusals | SHAMROCK");
    await openNavigation(page);
    const targetSwitcher=page.getByRole("link",{name:"View as administrator",exact:true});
    await targetSwitcher.waitFor();
    const exit = page.locator(".sidebar-bottom").getByRole("button",{name:"Exit view",exact:true});
    await exit.waitFor();
    const style = element => element.evaluate(node => {
      const {fontSize, padding, border, color} = getComputedStyle(node);
      return {fontSize, padding, border, color};
    });
    assert.deepEqual(await style(exit),await style(targetSwitcher));
    if(width===390) {
      await page.locator(".sidebar-bottom").getByRole("link",{name:"View as administrator",exact:true}).waitFor();
      assert.equal(await nav.getByRole("link",{name:"View as administrator",exact:true}).count(),0);
      await exit.scrollIntoViewIfNeeded();
      const bounds=await exit.boundingBox();
      assert(bounds.y >= 0 && bounds.y + bounds.height <= page.viewportSize().height);
    }
    assert.equal(await page.getByRole("link",{name:"Assistant",exact:true}).count(),0);
    if (process.env.SHAMROCK_SCREENSHOT_DIR)
      await page.screenshot({path:`${process.env.SHAMROCK_SCREENSHOT_DIR}/view-as-${width}.png`});
    await exit.click();
    await page.waitForURL("**/overview");
    assert.equal(exits,1);
    currentPreview=preview;
    unavailable=true;
    await page.goto(origin+"/me");
    await page.waitForURL("**/overview");
    await page.getByRole("heading",{name:"Wing overview",level:1}).waitFor();
    assert.equal(exits,2,"a view that lost access returns to the administrator workspace");
    assert.equal(await page.getByText("Stale preview").count(),0);
    await page.goto(origin+"/signature-block");
    await page.waitForURL("**/overview");
    await page.getByRole("heading",{name:"Wing overview",level:1}).waitFor();
    await openNavigation(page);
    assert.equal(await nav.getByRole("link",{name:"Signature Block",exact:true}).count(),0);
    assert.deepEqual(errors,[]);
    await page.close();
  }
  console.log("Cadet, Flight, Squadron, registration and delegated cadet workspace passed on desktop and phone.");
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
