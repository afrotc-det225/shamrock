import {chromium} from "playwright";
import assert from "node:assert/strict";
import {createPanelServer} from "../server.mjs";
import {fixture} from "./feedback-fixture.mjs";

const f=await fixture(), server=createPanelServer();
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const origin="http://127.0.0.1:"+server.address().port;
const browser=await chromium.launch(process.env.SHAMROCK_CHROMIUM_PATH ? {executablePath:process.env.SHAMROCK_CHROMIUM_PATH}:{});
const evidence=process.env.SHAMROCK_QA_DIR;
let user="ogv";
const page=await browser.newPage({viewport:{width:1280,height:880}});
page.setDefaultTimeout(25000);
const errors=[];
page.on("pageerror",e=>errors.push(e.message));
page.on("console",m=>{if (["warning","error"].includes(m.type())) errors.push(m.text().slice(0,160));});
const button=name=>page.getByRole("button",{name,exact:true});
const shot=async name=>{
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.equal(await page.locator("vite-error-overlay").count(),0);
  if (evidence) await page.screenshot({path:evidence+"/"+name+".png"});
};
await page.route("**/*",async route=>{
  const req=route.request(),url=new URL(req.url());
  if (url.origin!==origin) return route.abort();
  if (!url.pathname.startsWith("/api/")) return route.continue();
  const json=value=>route.fulfill({json:value});
  if (url.pathname==="/api/session") return json({csrf:"fixture",schoolLogin:true,guideProgress:{offered:true}});
  if (url.pathname==="/api/cadet") return json({...f.users[user],section:"profile",events:[],actions:[],requests:[],queue:[],roster:[]});
  if (url.pathname!=="/api/feedback") return route.abort();
  try {
    const header=req.headers()["x-shamrock-sheet"];
    const body=header ? JSON.parse(decodeURIComponent(header)) : req.method()==="POST" ? req.postDataJSON() : undefined;
    if (body) {
      assert.equal(req.headers()["x-shamrock-csrf"],"fixture");
      assert.equal(body.personIdForSession,user);
      assert.equal(body.termId,"spring");
    }
    return json(await f.call(user,body,header ? req.postDataBuffer() : undefined));
  } catch(e) {
    errors.push(e.message);
    return route.fulfill({status:400,json:{error:{message:"Fixture failure."}}});
  }
});
async function open(id,width) {
  user=id;
  await page.setViewportSize({width,height:880});
  await page.goto(origin+"/me/feedback");
  await page.getByRole("heading",{name:"Spring 2027"}).waitFor();
  assert.equal(await page.title(),"My feedback | SHAMROCK");
  assert.equal(page.url(),origin+"/me/feedback");
}
try {
  await open("ogv",1280);
  await button("LLAB plans").click();
  await page.getByLabel("Add evaluator").selectOption("eval");
  await page.getByLabel("TO 3.5 BC",{exact:true}).selectOption("yes");
  await button("Save LLAB plan").click();
  await page.getByText("LLAB plan saved.").waitFor();
  await page.getByLabel("Add evaluator").locator("option[value=eval]").waitFor({state:"detached"});
  await page.evaluate(()=>window.scrollTo(0,0));
  await shot("llab-plan");
  if (evidence) await page.pdf({path:evidence+"/blank-sheet.pdf",format:"Letter",margin:{top:".45in",bottom:".45in",left:".5in",right:".5in"}});
  await open("eval",390);
  await button("Submit feedback").click();
  await shot("mobile-submit");
  const image=await page.evaluate(()=>{
    const canvas=document.createElement("canvas");
    canvas.width=600;canvas.height=500;
    const ctx=canvas.getContext("2d");
    ctx.fillStyle="white";ctx.fillRect(0,0,600,500);
    ctx.fillStyle="black";ctx.font="24px sans-serif";ctx.fillText("Reed   3.5   Clear brief",30,60);
    ctx.fillText("Lake   3.1   Ask for input",30,160);
    return canvas.toDataURL("image/jpeg").split(",")[1];
  });
  await page.getByLabel("Evaluation sheets").setInputFiles({name:"sheet.jpg",mimeType:"image/jpeg",buffer:Buffer.from(image,"base64")});
  const cadets=page.getByLabel("Cadet",{exact:true});
  await page.getByText("Check handwriting",{exact:false}).waitFor();
  assert.equal(await cadets.first().inputValue(),"cadet");
  assert.equal(await cadets.last().inputValue(),"");
  assert.equal(await button("Publish 2 comments").isDisabled(),true);
  await page.setViewportSize({width:1280,height:880});
  await page.evaluate(()=>window.scrollTo(0,0));
  await shot("evaluation-review");
  await page.setViewportSize({width:390,height:880});
  page.once("dialog",d=>d.dismiss());
  await button("Received").click();
  await button("Evaluator sheet 1 Enlarge photo").click();
  await button("Zoom in").click();
  await page.locator(".fb-zoom.expanded").waitFor();
  await button("Fit photo").click();
  await button("Close editor").click();
  await cadets.last().selectOption("other");
  await page.locator(".fb-row textarea").first().fill("You explained the mission clearly and gave each team a specific task. Next time, ask for a readback before the team starts.");
  await page.getByLabel(/I checked the recipients/).check();
  await button("Publish 2 comments").click();
  await page.getByText("Published 2 comments.").waitFor();
  assert.equal(f.provider.uploads,1);
  await open("commander",1280);
  await button("My Flight").click();
  await page.getByLabel("Cadet",{exact:true}).selectOption("cadet");
  await page.getByText(/You explained/).waitFor();
  assert.doesNotMatch(await page.locator("main").innerText(),/Ask for input|Correct feedback|OGV records/);
  await shot("flight-feedback");
  await open("ogv",1280);
  await button("OGV records").click();
  await page.locator(".fb-log article").filter({hasText:"You explained"}).getByText("Correct").click();
  await page.locator(".fb-editor textarea").fill("Your briefing gave each team a specific task. Next time, ask each lead to repeat their assignment before starting.");
  await button("Save correction").click();
  await page.getByText("Correction published.").waitFor();
  await open("cadet",390);
  await page.getByText(/Your briefing/).waitFor();
  assert.equal(await page.locator(".fb-log article").count(),1);
  await shot("cadet-feedback");
  await page.reload();
  await page.getByText(/Your briefing/).waitFor();
  assert.deepEqual(errors,[]);
  console.log(origin+"/me/feedback","passed LLAB assignments, review, publication, Flight and cadet scopes, correction and reload");
} catch(e) {
  console.error(errors,await page.locator("body").innerText().then(s=>s.slice(-750)));
  throw e;
} finally {
  await browser.close();server.close();await f.dispose();
}
