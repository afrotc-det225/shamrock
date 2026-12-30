import assert from "node:assert/strict";
import {chromium,devices,webkit} from "playwright";
import {createPanelServer} from "../server.mjs";
import {AdminService} from "../service.mjs";
import {createLocalBackend} from "../backend.mjs";
import {feedbackGuideAccess} from "../hosted/feedback.mjs";
import {fixture} from "./feedback-fixture.mjs";
import {mergeGuideProgress} from "../guide-progress.mjs";
import {personalGuides} from "../src/guides/personal.js";
import {dutyGuides} from "../src/guides/duties.js";
import {wingGuides} from "../src/guides/wing.js";
import {openNavigation} from "./navigation.mjs";

const local=await createLocalBackend(),service=new AdminService(local.backend);
const server=createPanelServer(service), f=await fixture();
await f.assign();
const snapshot=await service.snapshot();
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const origin="http://127.0.0.1:"+server.address().port;
const evidence=process.env.SHAMROCK_SCREENSHOT_DIR;
const safari=process.env.SHAMROCK_WEBKIT==="1";
const browser=await (safari ? webkit : chromium).launch(safari ? {} : {executablePath:process.env.SHAMROCK_CHROMIUM_PATH});
const events=[{eventId:"llab",label:"TW-22 LLAB",eventType:"llab",version:1}];
const member={personId:"member",firstName:"Sample",lastName:"Cadet",asYear:"AS200",flightId:"alpha",flight:"Alpha",code:"P",version:1};
const cadetState=(persona,section)=>{
  const waiting=persona==="awaiting",squadron=persona==="squadron";
  const user=f.users[persona] || f.users.cadet;
  if (section==="flight") return {eventsForFlight:events,asOf:new Date().toISOString(),flightEvent:events[0],members:[member]};
  return {...user,section,awaitingFlight:waiting,writable:!waiting,registration:persona==="register",
    profile:persona==="register" ? null : {...user.profile,university:"Notre Dame",rank:"C/Capt",asYear:"AS200",role:"Training Officer",flightId:waiting?null:"alpha"},
    attendance:events.map(e=>({...e,code:"P"})),events,reportEvents:events,reportRoster:[member],reportDirectory:[member],
    positions:[{id:"job:training",title:"Training Officer",code:"225 CW/XX",parentId:"plans"}],
    overview:{activeCadets:1},directory:[member],leadership:[],roster:[member],
    squadron:squadron?"Blue":null,squadronId:squadron?"blue":null,
    actions:[{kind:"flag",actionId:"test",event:"TW-22 LLAB",personId:"member",person:"Sample Cadet",flightId:"alpha",change:{code:"P",squadronId:"blue"},detail:"Checked in"}],
    requests:[{requestId:"personal",event:"TW-22 LLAB",requestedOutcome:"E",status:"Submitted",reason:"Schedule conflict"}],
    queue:[{requestId:"example",version:1,personId:"member",eventId:"llab",event:"TW-22 LLAB",eventStartAt:"2027-02-16T13:00:00Z",
      personDisplayName:"Sample Cadet",requestedOutcome:"E",status:"Submitted",submittedAt:"2027-02-10T13:00:00Z",reason:"Schedule conflict",flightId:"alpha",capturedFlightLabel:"Alpha",capturedSquadronLabel:"Blue"}]};
};

const catalog=[...personalGuides,...dutyGuides,...wingGuides];
const roles=["cadet","commander","squadron","eval","planner","ogv","administrator"];
const pagesFor=role=>role==="cadet"?personalGuides:role==="administrator"?wingGuides:dutyGuides.filter(g=>({
  flight:"commander",squadron:"squadron",flightFeedback:"commander",evaluator:"eval",planner:"planner",
  ogv:"ogv",records:"ogv",demo:"ogv",
})[g.gate]===role);
const saved=new Map();
async function scenario(width,persona) {
  const admin=persona==="administrator",reader=persona==="reader",preview=persona==="preview";
  const mobile=width===390;
  const page=await browser.newPage(mobile ? {
    ...devices[safari ? "iPhone 13" : "Pixel 5"], viewport:{width,height:844}, screen:{width,height:844}
  } : {viewport:{width,height:940}});
  const activate=control=>mobile ? control.tap() : control.click();
  const account="fictional-"+width+"-"+persona,errors=[];
  // WebKit injects an inline stylesheet when capturing a screenshot. Keep CSP checks enabled.
  const shot=name=>evidence && !safari && page.screenshot({path:evidence+"/"+width+"-"+name+".png",caret:"initial",animations:"disabled"});
  page.setDefaultTimeout(6000);
  page.on("pageerror",e=>errors.push(e.message));
  page.on("console",m=>{if(["error","warning"].includes(m.type()))errors.push(m.text().slice(0,155));});
  const id=f.users[persona]?persona:"cadet";
  const submitted=[];
  const visitor=persona==="submitter";
  await page.route("**/api/**",async route=>{
    const req=route.request(),{pathname,searchParams}=new URL(req.url());
    const json=data=>route.fulfill({json:data});
    switch(pathname) {
      case "/api/session": {
        const response=await route.fetch();
        return route.fulfill({response,json:{...await response.json(),hosted:true,schoolLogin:!admin&&!reader,
          guideAccount:account,guideProgress:saved.get(account)||{},viewAs:preview?{status:"ready",personId:"cadet",entryAuditId:"entry"}:null}});
      }
      case "/api/guide-progress": {
        const input=req.postDataJSON();
        assert.equal(input.account,account);
        assert.ok(req.headers()["x-shamrock-csrf"]);
        saved.set(account,mergeGuideProgress(saved.get(account),input.changes));
        return json({guideProgress:saved.get(account)});
      }
      case "/api/state": {
        const response=await route.fetch(),data=await response.json();
        Object.assign(data.meta,{hosted:true,assistantAvailable:admin,viewAsEnabled:admin,feedbackAvailable:false});
        (data.snapshot||data.manifest).access={capabilities:{fullSnapshot:true,canViewAs:admin,canDecideWingExcusals:admin,attendanceCorrectionFlightIds:admin?["alpha"]:[]}};
        return route.fulfill({response,json:data});
      }
      case "/api/navigation":return json({});
      case "/api/semester/current":return json({allowed:admin,admin,term:snapshot.terms.find(t=>t.isCurrent),moves:[],basis:"base",
        flightPlan:{flights:[],squadrons:[]},snapshot});
      case "/api/history/list":return json({semesters:[{version:"spring",label:"Spring"}]});
      case "/api/wing-charts":return json({history:[]});
      case "/api/chat/history":return json({chats:[]});
      case "/api/mail/search":return json({messages:[]});
      case "/api/account":return json({email:f.users.cadet.profile.email,emails:[],hasPassword:true});
      case "/api/feedback":return json(searchParams.has("guides")
        ? await feedbackGuideAccess(f.env,id,f.users[id]) : await f.call(id));
      case "/api/cadet": {
        const section=searchParams.get("section");
        const state=cadetState(persona,section);
        if(!visitor) return json(state);
        if(req.method()==="POST"){
          submitted.push(req.postDataJSON());
          return json({ok:true});
        }
        const extra={...member,personId:"extra",flightId:"bravo",firstName:"Other",lastName:"Visitor",automatic:0};
        const expanded=section?.startsWith("report-all:");
        return json({...state,events:[...events,{eventId:"pt",eventType:"mando",label:"TW-22 Mando PT",version:1}],
          flights:[{flightId:"alpha",label:"Alpha",rosterVersion:1},{flightId:"bravo",label:"Bravo",rosterVersion:1}],
          ...(expanded?{reportRoster:[member,extra],reportDirectory:[member,extra]}:{})});
      }
      default:
        if(req.method()==="GET" && ["/api/system/status","/api/system/usage","/api/wing-organization","/api/semester/draft"].includes(pathname))
          return route.continue();
        errors.push(req.method()+" "+pathname);
        return route.abort();
    }
  });
  const panel=page.locator(".guide-panel");
  const button=name=>panel.getByRole("button",{name,exact:true});
  const item=key=>panel.locator('[data-guide-id="'+key+'"]');
  const open=async()=>{
    await openNavigation(page);
    await activate(page.getByRole("button",{name:"Getting started",exact:true}));
    await panel.getByRole("searchbox").waitFor();
  };
  try {
    if(persona==="login") {
      await page.route("**/api/session",r=>r.fulfill({status:401,json:{error:{code:"SIGN_IN_REQUIRED",message:"Sign in to SHAMROCK."}}}));
      await page.route("**/auth/providers",r=>r.fulfill({json:{email:true,password:true}}));
      await page.route("**/api/account/login",r=>r.fulfill({status:401,json:{error:{code:"INVALID_CREDENTIALS",message:"Email or password is incorrect."}}}));
      await page.goto(origin);
      const checkScreen=async name=>{
        await page.getByRole("heading",{name,exact:true}).waitFor();
        assert.equal(await page.locator(".sign-in-help").count(),0);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      };
      const emailSignIn=page.getByRole("button",{name:"Sign in with Email"});
      await emailSignIn.waitFor();
      await checkScreen("Sign in");
      const google=page.getByRole("link",{name:"Sign in with Google"});
      assert.equal(await google.getAttribute("href"),"/auth/login");
      assert.equal(await page.getByText(/school gave you a Google account/).count(),0);
      assert.equal(await google.getAttribute("aria-describedby"),null);
      const checkCreate=async()=>{
        await checkScreen("Create account");
        assert.equal(await page.getByRole("link",{name:"Continue with Google"}).getAttribute("href"),"/auth/login");
        assert.match(await page.locator("#google-hint").innerText(),/school gave you a Google account/);
        assert.match(await page.locator("#verify-hint").innerText(),/aren’t sure.*verify your school email.*SHAMROCK password/);
        assert.equal(await page.getByRole("link",{name:"Verify school email"}).getAttribute("href"),"/auth/email/login?intent=create");
      };
      await shot("login");
      await activate(page.getByRole("button",{name:"Create account"}));
      await checkCreate();
      await activate(page.getByRole("button",{name:"Back to sign in",exact:true}));
      assert.equal(await page.getByText(/school gave you a Google account/).count(),0);
      await activate(emailSignIn);
      await checkScreen("Sign in with Email");
      const email=page.getByLabel("School email"),alert=page.getByRole("alert");
      const forgot=page.getByRole("button",{name:"Forgot password?"});
      const attempt=async(expectReset=false)=>{
        const response=page.waitForResponse("**/api/account/login");
        await activate(page.locator(".password-login button"));
        await response;
        await alert.waitFor();
        assert.equal(await forgot.count(),1);
        assert.equal(await alert.locator("button").count(),expectReset ? 1 : 0);
      };
      await email.fill("first@example.invalid");
      await page.getByLabel("Password",{exact:true}).fill("incorrect");
      await attempt();
      await page.route("**/api/account/login",r=>r.fulfill({status:503,body:"Unavailable"}),{times:1});
      await attempt();
      await attempt();
      await email.fill("second@example.invalid");
      await attempt();
      await attempt(true);
      await checkScreen("Sign in with Email");
      await shot("recovery");
      await activate(forgot);
      await checkScreen("Reset password");
      assert.equal(await page.getByRole("link",{name:"Verify school email"}).getAttribute("href"),"/auth/email/login?intent=reset");
      await activate(page.getByRole("button",{name:"Back to email sign in"}));
      await activate(page.getByRole("button",{name:"Create account"}));
      await checkCreate();
      await page.goto(origin+"/?join=1");
      await page.getByRole("link",{name:"Verify school email"}).waitFor();
      await checkCreate();
      assert.deepEqual(errors.filter(error=>!error.includes("Failed to load resource")),[]);
      return;
    }
    await page.goto(origin+(preview ? "/me/attendance" : ""));
    await page.locator("main h1").first().waitFor();
    assert.ok((await page.title()).includes("SHAMROCK"));
    if(preview||persona==="register"){
      if(persona==="register"){
        await activate(page.locator(".sign-in-help summary"));
        await page.locator(".sign-in-help h2").last().waitFor();
        assert.equal(await page.locator(".sign-in-help h2").count(),6);
      }
      await openNavigation(page);
      assert.equal(await page.getByRole("button",{name:"Getting started",exact:true}).count(),0);
      return;
    }
    await button("Dismiss").waitFor();
    if(visitor){
      const next=()=>activate(button("Next"));
      const resume=()=>width<1280 ? activate(button("Resume guide")) : undefined;
      const receipt=panel.locator("#getting-started-instruction");
      await activate(button("Request an excusal"));
      await next();
      const first=page.locator('[data-guide-target="excusal-event"]');
      await first.selectOption("type:llab");
      await first.selectOption("event:llab");
      await activate(page.getByRole("button",{name:"Add event"}));
      if(width<1280)await button("Resume guide").waitFor();
      const second=page.locator('[data-guide-target="additional-event"]');
      await second.selectOption("type:mando");
      await second.selectOption("event:pt");
      await page.locator(".cadet-compose textarea").fill("Required class trip");
      await activate(page.locator(".cadet-compose button.primary"));
      await receipt.getByText("You requested an excusal for TW-22 LLAB and TW-22 Mando PT.").waitFor();
      await panel.getByText("Request submitted",{exact:true}).waitFor();
      assert.equal(await first.inputValue(),"");
      assert.equal(await page.locator(".cadet-compose textarea").inputValue(),"");
      assert.equal(await second.count(),0);
      assert.ok(await page.locator(".cadet-compose button.primary").isDisabled());
      assert.equal(await page.locator(".workspace-toast[data-tone]").count(),0);
      await shot("requests-submitted");
      await activate(button("Close guide"));
      await open();
      await activate(item("report-attendance"));
      await page.locator('[data-guide-target="report-event"]').selectOption("llab");
      await page.locator("select[name=event]").selectOption("llab");
      const find=page.getByRole("searchbox",{name:"Find a cadet"});
      await find.waitFor();
      await next();
      assert.doesNotMatch(await panel.innerText(),/Mando PT|Secondary PT|Trine/);
      const checkRosterButtons=async()=>{
        for(const target of ["report-roster","report-draft"]){
          const control=page.locator('[data-guide-target="'+target+'"]');
          if(mobile)await control.tap({trial:true});
          else await control.click({trial:true});
        }
      };
      await checkRosterButtons();
      await shot("check-roster");
      await next();
      await panel.getByText("Search by first or last name and only check off cadets who are present. If a cadet is absent or excused, do not mark them as present.",{exact:true}).waitFor();
      await checkRosterButtons();
      await activate(find);
      await find.fill("Visitor");
      if(width<1280)await button("Resume guide").waitFor();
      await activate(page.locator(".roster-no-matches button"));
      const match=page.getByRole("checkbox",{name:/Visitor/});
      await match.waitFor();
      assert.equal(await find.inputValue(),"Visitor");
      await shot("search-match");
      await activate(match);
      await resume();
      await next();
      await panel.getByText("4 of 4").waitFor();
      if(mobile){
        const top=(await find.boundingBox()).y;
        await find.tap();
        await button("Resume guide").waitFor();
        assert.ok(Math.abs((await find.boundingBox()).y-top)<2,"Search moved when the guide minimized");
      }
      if(mobile)await find.fill("");
      else await find.press("Escape");
      assert.equal(await find.inputValue(),"");
      if(width<1280)await button("Resume guide").waitFor();
      assert.equal(await page.locator(".report-checklist :checked").count(),1);
      const checked=page.getByRole("button",{name:"1 checked",exact:true});
      await resume();
      await page.locator('[data-guide-target="report-checked"][aria-describedby*="getting-started-title"]').waitFor();
      await activate(checked);
      const review=page.getByRole("list",{name:"Cadets marked present"});
      assert.equal(await review.locator("li").count(),1);
      assert.match(await review.innerText(),/Other Visitor[\s\S]*Bravo Flight/);
      await shot("review-checked");
      await activate(page.locator(".attendance-report-actions button.primary"));
      await receipt.getByText("You submitted attendance for 1 cadet at TW-22 LLAB.").waitFor();
      await panel.getByText("Attendance submitted",{exact:true}).waitFor();
      assert.equal(await page.locator(".workspace-toast[data-tone]").count(),0);
      await shot("attendance-submitted");
      await activate(button("Close guide"));
      assert.deepEqual(submitted.map(a=>a.kind),["excusal","report"]);
      assert.deepEqual(submitted[0].fields.events.map(e=>e.eventId),["llab","pt"]);
      assert.deepEqual(submitted[1].fields.present,["extra"]);
      assert.deepEqual(errors,[]);
      return;
    }
    if(persona==="returning"){
      const mark=page.locator('[data-guide-target="attendance-mark"]').first();
      const before=await mark.boundingBox();
      await button("All guides").click();
      await item("check-attendance").click();
      await button("Next").click();
      await button("Back").click();
      await panel.getByText("1 of 4").waitFor();
      await button("Next").click();
      await page.keyboard.press("Escape");
      await panel.waitFor({state:"hidden"});
      await page.waitForLoadState("networkidle");
      assert.equal(saved.get(account)["check-attendance"].step,1);
      await page.evaluate(()=>localStorage.clear());
      await page.reload();
      await mark.waitFor();
      assert.equal(await panel.count(),0);
      await open();
      await button("Resume Check my attendance").click();
      await panel.getByText("2 of 4").waitFor();
      await button("Next").click();
      assert.deepEqual(await mark.boundingBox(),before);
      await mark.click();
      await page.getByRole("dialog",{name:"Request correction"}).waitFor();
      await panel.waitFor({state:"hidden"});
      await page.keyboard.press("Escape");
      await panel.getByText("3 of 4").waitFor();
      await page.keyboard.press("Escape");
      await panel.waitFor({state:"hidden"});
      assert.deepEqual(errors,[]);
      return;
    }
    if(persona==="cadet")await shot("welcome");
    await button("Dismiss").click();
    await open();
    if(persona==="awaiting"){
      await item("request-excusal").click();
      await panel.getByText(/open when you join a Flight/).waitFor();
      assert.equal(await page.locator(".coach-spotlight:visible").count(),0);
      return;
    }
    if(reader||persona==="deputy"){
      await item(reader?"review-records":"flight-roll").waitFor();
      assert.equal(await item(reader?"add-event":"flight-feedback").count(),0);
      return;
    }
    if(persona==="cadet"){
      await shot("library");
      const query=panel.getByRole("searchbox");
      const originalY=(await query.boundingBox()).y;
      if(mobile){
        assert.ok(await query.evaluate(el=>parseFloat(getComputedStyle(el).fontSize)>=16),"Avoid iPhone zoom on focus");
        await query.focus();
        // Mobile Safari can shrink the visual viewport without resizing the layout.
        await page.evaluate(()=>{
          Object.defineProperty(window.visualViewport,"height",{value:384,configurable:true});
          window.visualViewport.dispatchEvent(new Event("resize"));
        });
        await page.waitForFunction(()=>document.querySelector(".guide-library").getBoundingClientRect().bottom<=384);
      }
      await query.fill("secondary");
      await item("report-attendance").waitFor();
      assert.equal(await item("profile").count(),0);
      assert.ok(Math.abs((await query.boundingBox()).y-originalY)<2,"Filtering moved the search box");
      if(mobile){
        const result=await item("report-attendance").boundingBox();
        assert.ok(result.y+result.height<=384,"The first match must be above the keyboard");
        await page.evaluate(()=>{
          delete window.visualViewport.height;
          window.visualViewport.dispatchEvent(new Event("resize"));
        });
      }
      await query.fill("");
      assert.equal(await item("flight-roll").count(),0);
    }
    for(const guide of pagesFor(persona)) {
      console.log(width,persona,guide.id);
      await activate(item(guide.id));
      for(const [index,[title,,selector]] of guide.steps.entries()){
        await panel.getByRole("heading",{name:title,exact:true}).waitFor();
        const report=guide.id==="report-attendance";
        const number=report ? ["1 of 4","2 of 4","3 of 4","Help","Help","4 of 4"][index] : (index+1)+" of "+guide.steps.length;
        await panel.getByText(number,{exact:true}).waitFor();
        if(guide.id==="report-attendance" && index===0) {
          await page.locator('[data-guide-target="report-event"]').selectOption("llab");
          await page.locator("select[name=event]").selectOption("llab");
          await page.getByRole("searchbox",{name:"Find a cadet"}).waitFor();
        }
        await page.waitForFunction(css=>{
          const target=document.querySelector('[aria-describedby*="getting-started-title"]');
          return target && css.split(" || ").some(s=>target.matches(s));
        },selector,{timeout:3000});
        await page.locator(".coach-spotlight:visible").waitFor();
        const [box,anchor]=await Promise.all([panel.boundingBox(),page.locator(".coach-spotlight").boundingBox()]);
        assert.ok(box.x>=0 && box.y>=0 && box.x+box.width<=width+1 && box.y+box.height<=page.viewportSize().height+1);
        assert.ok(box.x>=anchor.x+anchor.width-1 || anchor.x>=box.x+box.width-1 ||
          box.y>=anchor.y+anchor.height-1 || anchor.y>=box.y+box.height-1, "overlay clears target "+title);
        assert.equal(await panel.evaluate(e=>e.scrollWidth>e.clientWidth+1),false);
        if(guide.id==="flight-excusals" && width===390 && !index){
          await page.getByRole("button",{name:"Filters"}).click();
          await page.getByLabel("Sort by",{exact:true}).waitFor();
          await page.keyboard.press("Escape");
          await page.getByLabel("Sort by",{exact:true}).waitFor({state:"hidden"});
          await panel.getByRole("heading",{name:title,exact:true}).waitFor();
        }
        if(!index)await shot(guide.id);
        if(guide.id==="request-excusal" && index===1){
          const event=page.locator('[data-guide-target="excusal-event"]');
          await event.selectOption("type:llab");
          await event.selectOption("event:llab");
        }
        if(guide.id==="request-excusal" && index===4){
          const reason=page.locator(".cadet-compose textarea");
          await reason.focus();
          if(width<1280)await button("Resume guide").waitFor();
          await reason.fill("Class conflict");
          assert.ok(await reason.evaluate(el=>el===document.activeElement));
          await shot("excusal-reason");
          if(width<1280){
            assert.equal(await page.locator(".coach-spotlight:visible").count(),0);
            await activate(button("Resume guide"));
            await panel.getByRole("heading",{name:title,exact:true}).waitFor();
            assert.equal(await reason.inputValue(),"Class conflict");
            const submit=page.locator(".cadet-compose button.primary");
            await submit.tap({trial:true,timeout:3000});
          }
        }
        if (guide.id==="report-attendance" && index===2) {
          await activate(button("Hide guide"));
          await activate(page.locator(".report-checklist input").first());
          await activate(button("Resume guide"));
          assert.ok(await page.locator(".report-checklist input").first().isChecked());
        }
        if(report && index===2)await activate(button("Missing someone?"));
        else if(report && index===3){
          await activate(button("Back"));
          await activate(button("Finish later?"));
        }else await activate(button(index===guide.steps.length-1?"Close guide":"Next"));
      }
      await panel.waitFor({state:"hidden"});
      await open();
      await panel.getByRole("button",{name:"Replay "+guide.title,exact:true}).waitFor();
    }
    assert.equal(await page.locator("vite-error-overlay").count(),0);
    assert.deepEqual(errors,[]);
  }catch(e){
    console.error(width,persona,page.url(),errors,await page.locator("main").innerText({timeout:500}).then(s=>s.slice(0,240)).catch(()=>"no main"),await panel.innerText({timeout:500}).catch(()=>"no panel"));
    await shot("failed-"+persona);
    throw e;
  }finally{await page.close();}
}

try{
  assert.equal(new Set(roles.flatMap(pagesFor).map(g=>g.id)).size,catalog.length);
  for(const width of process.env.WIDTH ? [Number(process.env.WIDTH)] : [1440,390]){
    for(const role of ["login","returning","submitter",...roles,"awaiting","deputy","reader","register","preview"]){
      if (!process.env.ROLE || process.env.ROLE.split(",").includes(role)) await scenario(width,role);
    }
    if(!process.env.ROLE)console.log(width,"passed",catalog.length,"guides",catalog.reduce((n,g)=>n+g.steps.length,0),"steps");
  }
}finally{
  await browser.close();server.close();await local.dispose();await f.dispose();
}
