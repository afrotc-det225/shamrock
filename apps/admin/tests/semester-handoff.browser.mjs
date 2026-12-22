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
    const page=await browser.newPage({viewport:admin?{width:1340,height:860}:{width:390,height:844}});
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
    await page.goto(url+(admin?"/semester":"/me"));
    await button("Flight assignments").waitFor();
    if(admin) {
      await button("Start Next Spring").click();
      assert.equal(changes.length,0);
      await button("Back up and activate").waitFor();
      await button("Back").click();
      data.job={operation:"transition.accept",state:"failed",updated:Date.now()};
      data.plan={...plan,state:"ready",version:2};
      await page.reload();
      await page.getByText("Backup verified. Select Start Next Spring to retry with this plan.").waitFor();
      await button("Start Next Spring").click();
      await button("Activate semester").waitFor();
      assert.equal(changes.length,0);
      await button("Back").click();
    } else assert.equal(await button("Start Next Spring").count(),0);
    await button("Flight assignments").click();
    await button("Balance unassigned (3)").click();
    assert.equal(await button("Edit Flights and Squadrons").count(),0);
    assert.equal(await page.getByRole("button",{name:/Remove duty/}).count(),0);
    await button("Save shared draft").click();
    await button("Draft saved").waitFor();
    await button("Close").click();
    await button("Flight assignments").click();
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
      await button("Start Next Spring").click();
      await button("Activate semester").click();
      await page.locator(".term-confirm").waitFor({state:"detached"});
      assert.equal(changes[2].planHash,"review");
      assert.equal(changes[2].version,2);
    }
    await page.close();
  }
  assert.deepEqual(errors,[]);
  console.log("Desktop admin and mobile unassigned leader passed.");
} finally {await browser.close();server.close();await local.dispose();}
