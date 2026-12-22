import assert from "node:assert/strict";
import {chromium} from "playwright";
import {createLocalBackend} from "../backend.mjs";
import {AdminService} from "../service.mjs";
import {createPanelServer} from "../server.mjs";

const local=await createLocalBackend(),service=new AdminService(local.backend),server=createPanelServer(service);
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const browser=await chromium.launch({executablePath:process.env.SHAMROCK_CHROMIUM_PATH});
try {
  const url="http://127.0.0.1:"+server.address().port;
  const snapshot=await service.snapshot(),term=snapshot.terms.find(t=>t.isCurrent);
  const plan={transitionId:"next",planHash:"review",version:1,target:"Next Spring",schedule:{firstTrainingWeek:17,weeks:16,firstSunday:"2028-01-09"}};
  const people=snapshot.people.slice(0,4).map((p,i)=>({...p,active:true,role:i?"":"Alpha Flight Commander",flightId:i?null:"alpha"}));
  const flights=["Alpha","Bravo"].map(label=>({label,flightId:label.toLowerCase(),squadronId:"blue"}));
  const errors=[];
  for(const admin of [true,false]) {
    const page=await browser.newPage({viewport:admin?{width:1340,height:860}:{width:390,height:844},hasTouch:!admin});
    page.on("pageerror",e=>errors.push(e.message));
    page.setDefaultTimeout(8000);
    const changes=[];
    const data={allowed:true,term,admin,plan:admin?plan:null,revision:null,basis:"base",moves:[],flightPlan:{flights:[],squadrons:[]},
      snapshot:{people,flights,squadrons:[{squadronId:"blue",label:"Blue"}]}};
    await page.route("**/api/session",async route=>{
      const response=await route.fetch(),json=await response.json();
      await route.fulfill({response,json:{...json,hosted:true,schoolLogin:!admin,cadetWorkspace:!admin}});
    });
    await page.route("**/api/state*",async route=>{
      const response=await route.fetch(),json=await response.json();
      await route.fulfill({response,json:{...json,meta:{...json.meta,hosted:true}}});
    });
    await page.route("**/api/cadet*",route=>route.fulfill({status:403,json:{error:{message:"No Flight"}}}));
    await page.route("**/api/semester/current*",route=>{
      if(route.request().method()==="GET")return route.fulfill({json:data});
      const body=route.request().postDataJSON();
      changes.push(body);
      if(body.action==="save") {data.revision="one";data.moves=body.moves;}
      return route.fulfill({json:{revision:data.revision}});
    });
    const button=name=>page.getByRole("button",{name,exact:true});
    const next=page.getByRole("button",{name:/^Next semester/});
    const current=page.locator(".semester-switch button").first();
    await page.goto(url+(admin?"/semester":"/me"));
    await button("Flight assignments").waitFor();
    if(admin) {
      await page.getByText("1 of 4 assigned").waitFor();
      assert.equal(await page.getByLabel("New semester name").count(),0);
      await next.click();
      assert.equal(await button("Flight assignments").count(),0);
      await page.getByLabel("New semester name").fill("Next term proposal");
      await current.click();
      await next.click();
      assert.equal(await page.getByLabel("New semester name").inputValue(),"Next term proposal");
      await button("Start Next Spring").click();
      assert.equal(changes.length,0);
      await button("Back up and activate").waitFor();
      await button("Back").click();
      data.job={operation:"transition.accept",state:"failed",updated:Date.now()};
      data.plan={...plan,state:"ready",version:2};
      await page.reload();
      await next.click();
      await page.getByText("Backup verified. Select Start Next Spring to retry with this plan.").waitFor();
      await button("Start Next Spring").click();
      await button("Activate semester").waitFor();
      assert.equal(changes.length,0);
      await button("Back").click();
      await current.click();
      await button("Plan Bravo Flight").click();
      await page.waitForFunction(()=>document.activeElement?.id==="plan-bravo");
      await button("Close").click();
    } else assert.equal(await button("Start Next Spring").count(),0);
    await button("Flight assignments").click();
    const person=page.locator(".flight-pool .plan-member").first();
    const target=page.getByRole("navigation",{name:"Flight rosters"}).getByRole("button",{name:"Bravo Flight"});
    if(admin) await person.dragTo(target);
    else {
      const cdp=await page.context().newCDPSession(page);
      const send=async(type,locator)=>{
        const b=await locator?.boundingBox();
        await cdp.send("Input.dispatchTouchEvent",{type,touchPoints:b?[{x:b.x+b.width/2,y:b.y+b.height/2}]:[]});
      };
      await send("touchStart",person);
      await page.locator(".flight-touch-preview").waitFor({state:"visible"});
      await send("touchMove",target);
      await send("touchEnd");
    }
    await button("Review changes (1)").waitFor();
    assert.equal(await page.locator("#plan-bravo .plan-member").count(),1);
    await button("Undo").click();
    await button("Balance unassigned (3)").click();
    assert.equal(await button("Edit Flights and Squadrons").count(),0);
    assert.equal(await page.getByRole("button",{name:/Remove duty/}).count(),0);
    await button("Save shared draft").click();
    await button("Draft saved").waitFor();
    await button(admin?"Close":"Close editor").click();
    if(admin) {
      await page.getByText("3 unpublished changes").waitFor();
      await page.getByText("1 of 4 assigned").waitFor();
      await button("Draft").click();
      await page.getByText("4 of 4 assigned").waitFor();
      await button("Published").click();
      await page.getByText("1 of 4 assigned").waitFor();
      assert.equal(changes.length,1);
    }
    await button(admin?"Resume shared draft":"Flight assignments").click();
    await button("Review changes (3)").click();
    assert.equal(await page.locator(".term-changes>div").count(),3);
    assert.equal(await page.locator(".term-changes").evaluate(e=>e.scrollWidth<=e.clientWidth),true);
    assert.equal(changes.length,1);
    await button("Publish Flight assignments").click();
    await page.locator(".term-changes").waitFor({state:"detached"});
    assert.deepEqual(changes.map(c=>c.action),["save","publish"]);
    assert.equal(changes[1].revision,"one");
    assert.ok(changes[1].moves.every(m=>m.personId!==people[0].personId));
    if(admin) {
      await next.click();
      await button("Start Next Spring").click();
      await button("Activate semester").click();
      await page.locator(".term-confirm").waitFor({state:"detached"});
      assert.equal(changes[2].planHash,"review");
      assert.equal(changes[2].version,2);
      // The active board has no import review bar. Exercise both edge
      // scrolling and direct navigation with a pool taller than the board.
      data.plan=null;
      data.job={state:"done",operation:"transition.accept",updated:Date.now()};
      data.moves=[];
      data.revision=null;
      data.snapshot.flights=["Charlie","Bravo","Alpha","Foxtrot","Delta","Echo"].map(label=>({
        label,flightId:label.toLowerCase(),squadronId:/^[ABC]/.test(label)?"blue":"gold"
      }));
      data.snapshot.squadrons.push({squadronId:"gold",label:"Gold"});
      data.snapshot.people=Array.from({length:90},(_,i)=>{
        const flight=i<12?data.snapshot.flights[i>>1]:null;
        return {...people[1],personId:"test-"+i,lastName:"Example "+i,
          flightId:flight?.flightId || null,role:flight?flight.label+(i%2?" Deputy":"")+" Flight Commander":""};
      });
      await page.reload();
      await page.getByText("12 of 90 assigned").waitFor();
      assert.deepEqual(await page.locator(".flight-overview-item strong").allTextContents(),
        ["Alpha","Bravo","Charlie","Delta","Echo","Foxtrot"].map(f=>f+" Flight"));
      for(const width of [1280,820,390,320]) {
        await page.setViewportSize({width,height:720});
        await button("Plan Foxtrot Flight").click();
        await page.waitForFunction(()=>{
          const nav=document.querySelector(".flight-shortcuts");
          const b=document.activeElement.getBoundingClientRect();
          return document.activeElement.id==="plan-foxtrot" && b.top>=nav.getBoundingClientRect().bottom &&
            b.top<document.querySelector(".active-assignments").getBoundingClientRect().bottom;
        });
        assert(await page.locator(".flight-shortcuts").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        await button("Close editor").click();
      }
      await page.setViewportSize({width:1280,height:800});
      await button("Flight assignments").click();
      const row=await person.boundingBox(),area=await page.locator(".active-assignments").boundingBox();
      await page.mouse.move(row.x+35,row.y+18);
      await page.mouse.down();
      await page.mouse.move(row.x+50,row.y+18,{steps:4});
      await page.mouse.move(row.x+50,area.y+area.height-32);
      await page.waitForFunction(()=>document.querySelector(".active-assignments").scrollTop>120);
      const dest=await target.boundingBox();
      await page.mouse.move(dest.x+20,dest.y+15);
      await page.mouse.up();
      await button("Review changes (1)").waitFor();
      await button("Undo").click();
      await button("Balance unassigned (78)").click();
      await button("Review changes (78)").waitFor();
      assert.deepEqual(await page.locator(".flight-pile header b").allTextContents(),Array(6).fill("15"));
      assert.equal(changes.length,3);
    }
    await page.close();
  }
  assert.deepEqual(errors,[]);
  console.log("Desktop admin and mobile unassigned leader passed.");
} finally {await browser.close();server.close();await local.dispose();}
