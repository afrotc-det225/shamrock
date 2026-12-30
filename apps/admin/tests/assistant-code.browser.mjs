import assert from "node:assert/strict";
import {chromium,webkit} from "@playwright/test";
import {createPanelServer} from "../server.mjs";

const server=createPanelServer();
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const origin="http://127.0.0.1:"+server.address().port;
const browser=process.env.SHAMROCK_WEBKIT_PATH ? await webkit.launch({executablePath:process.env.SHAMROCK_WEBKIT_PATH}) :
  await chromium.launch({executablePath:process.env.SHAMROCK_CHROMIUM_PATH});
try{
  for(const width of [1440,390]){
    const page=await browser.newPage({viewport:{width,height:850},isMobile:width===390,hasTouch:width===390});
    const errors=[],actions=[];
    page.setDefaultTimeout(45000);
    page.on("pageerror",error=>errors.push(error.message));
    page.on("console",msg=>{if(["error","warning"].includes(msg.type()))errors.push(msg.text());});
    const jobId=crypto.randomUUID();
    let state="passed",previous,delivery;
    await page.route("**/api/**",route=>{
      const req=route.request(),path=new URL(req.url()).pathname;
      const respond=json=>route.fulfill({json});
      if(path==="/api/session")return respond({csrf:"fixture",hosted:true,schoolLogin:false,cadetWorkspace:true,schoolWingAccess:true});
      if(path==="/api/semester/current")return respond({allowed:false});
      if(path==="/api/navigation")return respond({personal:{registration:false}});
      if(path==="/api/state")return respond({meta:{hosted:true,assistantAvailable:true},transport:"paged-v1",manifest:{access:{capabilities:{fullSnapshot:true}}},history:[]});
      if(path==="/api/chat/history")return respond({chats:[],automaticDelivery:true});
      if(path==="/api/chat"){
        delivery=req.postDataJSON().delivery;
        previous=req.postDataJSON().previousJobId;
        return respond({content:"The Overview page will show a Flight filter above the attendance chart.",saved:true,
          proposal:{commit:"a1b2c3d4ef".repeat(4),jobId,inspected:["OverviewInsights.jsx","style.css"],steps:2,
            edits:[{path:"apps/admin/src/OverviewInsights.jsx",before:"<WingCharts />",after:"<FlightFilter />\n<WingCharts />"},
              {path:"apps/admin/src/FlightFilter.jsx",before:"",after:"export function FlightFilter() { return <label>Flight<select /></label> }"}]}});
      }
      if(path==="/api/chat/repository-test"){
        if(req.method()==="POST"){
          const body=req.postDataJSON();
          actions.push(body);
          state=body.publishBranch ? "published" : "live";
        }
        return respond({production:true,primary:true,revision:state==="published"?"a".repeat(40):undefined,state,...(state==="failed" && {stage:"candidate/browser"})});
      }
      return route.abort();
    });
    await page.goto(origin+"/assistant");
    const field=page.getByLabel("Ask SHAMROCK"),change=page.getByRole("region",{name:"Website change"});
    const automatic=page.getByRole("checkbox",{name:"Auto-publish branch"});
    await automatic.waitFor();
    assert.ok(await automatic.isChecked());
    await automatic.uncheck();
    await field.fill("Add a Flight filter to the Overview attendance chart.");
    await field.press("Enter");
    await change.getByText("Repository checks passed").waitFor();
    assert.equal(delivery,"review");
    assert.equal(page.url(),origin+"/assistant");assert.equal(await page.title(),"Assistant | SHAMROCK");
    assert.equal(await page.locator("vite-error-overlay").count(),0);
    await change.getByText(/Review 2 files/).click();
    await change.getByText(/new file/i).waitFor();
    const approve=change.getByRole("checkbox"),branch=change.getByRole("button",{name:"Publish review branch"});
    assert.ok(await branch.isDisabled());
    assert.equal(await change.locator("ins").count(),2);
    assert.equal(await change.locator("del").count(),1);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth &&
      document.querySelector(".conversation").scrollWidth<=document.querySelector(".conversation").clientWidth));
    if(process.env.SHAMROCK_QA_DIR)await page.screenshot({path:process.env.SHAMROCK_QA_DIR+"/assistant-"+width+".png"});
    await approve.check();await branch.click();
    const review=change.getByRole("link",{name:"Open pull request"});
    await review.waitFor();
    assert.equal(await review.getAttribute("href"),"https://github.com/afrotc-det225/shamrock/compare/main...proposals/"+jobId+"?expand=1");
    assert.equal(await change.getByRole("button",{name:"Update production website"}).count(),0);
    assert.deepEqual(actions,[{id:jobId,publishBranch:true}]);
    state="failed";
    await page.reload();
    await automatic.waitFor();
    await field.fill("Fix the filter.");await field.press("Enter");
    await change.getByText(/browser checks for the proposed change/).waitFor();
    assert.equal(delivery,"automatic");
    await change.getByRole("button",{name:"Revise change"}).click();
    assert.match(await field.inputValue(),/failing checks/);
    await field.press("Enter");
    await page.locator(".code-change").nth(1).waitFor();
    assert.equal(previous,jobId);
    assert.deepEqual(errors,[]);
    await page.close();
  }
  console.log("Assistant review, approval and revision passed at desktop and phone widths.");
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
