import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { createPanelServer } from "../server.mjs";

const server=createPanelServer();
const servers=[server];
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const browser=process.env.SHAMROCK_WEBKIT_PATH ? await webkit.launch({executablePath:process.env.SHAMROCK_WEBKIT_PATH}) : await chromium.launch(process.env.SHAMROCK_CHROMIUM_PATH ?
  {executablePath:process.env.SHAMROCK_CHROMIUM_PATH} : {});
try {
  for(const width of [1440,900,390]){
    const page=await browser.newPage({viewport:{width,height:850},isMobile:width===390,hasTouch:width===390});
    const threads=new Map();
    let administrator=true,chatReads=0;
    let paidCalls=0, failHistory=width===390;
    await page.route("**/api/**",route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==="/api/session")return route.fulfill({json:{csrf:"fixture",hosted:true,schoolLogin:false,cadetWorkspace:true,schoolWingAccess:true}});
      if(path==="/api/navigation")return route.fulfill({json:{personal:{registration:false}}});
      if(path==="/api/state")return route.fulfill({json:{
        ...(new URL(route.request().url()).searchParams.get("profile")==="overview" ? {browse:{profile:"overview",tables:{terms:"[]"}}} : {}),
        meta:{hosted:true,assistantAvailable:administrator},transport:"paged-v1",manifest:{access:{capabilities:{fullSnapshot:true}}},history:[]}});
      if(path==="/api/chat/history"){
        chatReads++;
        if(failHistory){failHistory=false;return route.fulfill({status:503,json:{error:{message:"Try again."}}});}
        const id=new URL(route.request().url()).searchParams.get("id");
        return route.fulfill({json:id ? {messages:threads.get(id).messages} : {chats:[...threads.values()].map(({messages,...chat})=>chat)}});
      }
      if(path==="/api/chat"){
        paidCalls++;
        const body=route.request().postDataJSON();
        const content=[
        "### Compared with prior terms","- **Overall**","  - Up **1.2 percentage points**","",
        "| Term | LLAB |","|---|---|","| Spring | 98% |","","```js","const rate = 0.98;","```"
      ].join("\n");
        threads.set(body.chatId,{id:body.chatId,title:body.chatTitle,at:Date.now(),messages:[...body.messages,{role:"assistant",content}]});
        return route.fulfill({json:{content,saved:true,chatId:body.chatId}});
      }
      return route.abort();
    });
    await page.goto((process.env.SHAMROCK_TEST_ORIGIN || "http://127.0.0.1:"+server.address().port)+"/overview");
    if(width===390)await page.getByRole("button",{name:"Open navigation"}).click();
    await page.getByRole("navigation",{name:"Main navigation"}).getByRole("link",{name:"Assistant",exact:true}).click();
    const heading=page.getByRole("heading",{name:"Assistant",exact:true}), input=page.getByLabel("Ask SHAMROCK");
    await input.waitFor();
    const recent=page.getByRole("button",{name:"Recent chats",exact:true});
    const drawer=page.getByRole("dialog",{name:"Recent chats"});
    if(width===390){
      await recent.click();
      await page.getByRole("button",{name:"Retry loading recent chats"}).click();
      await drawer.getByText("No conversations yet.").waitFor();
      await page.keyboard.press("Escape");
    }
    const box=await input.boundingBox();
    const form=page.locator(".chat-form");
    const send=page.getByRole("button",{name:"Send question",exact:true});
    const sendBox=await send.boundingBox();
    const textCenter=await input.evaluate(field=>{
      const style=getComputedStyle(field);
      return field.getBoundingClientRect().top+parseFloat(style.paddingTop)+parseFloat(style.lineHeight)/2;
    });
    assert(Math.abs(textCenter-sendBox.y-sendBox.height/2)<1,"Single-line input should align with the send arrow");
    assert(await send.isDisabled());
    if(width===390){
      assert.equal(sendBox.width,44);
      assert.equal(sendBox.height,44);
      await input.focus();
      await page.evaluate(()=>{
        const viewport=window.visualViewport;
        Object.defineProperty(viewport,"height",{value:384,configurable:true});
        viewport.dispatchEvent(new Event("resize"));
        Object.defineProperty(viewport,"offsetTop",{value:330,configurable:true});
        viewport.dispatchEvent(new Event("scroll"));
      });
      const shifted=await input.boundingBox();
      assert.ok(shifted.y>=330 && shifted.y+shifted.height<=714,"Keep the message box above the keyboard");
      assert.ok((await page.locator(".mobile-bar").boundingBox()).y>=330,"Keep the menu in view");
      await page.evaluate(()=>{
        delete window.visualViewport.height;
        delete window.visualViewport.offsetTop;
        window.visualViewport.dispatchEvent(new Event("resize"));
      });
      assert.deepEqual(await input.boundingBox(),box,"Restore the message box after dismissing the keyboard");
      const face=await send.evaluate(button=>({width:button.clientWidth,clip:getComputedStyle(button).backgroundClip}));
      assert.deepEqual(face,{width:36,clip:"padding-box"});
    }
    const workspace=await page.locator(".workspace").boundingBox();
    const centered=await form.boundingBox();
    assert(Math.abs(centered.x+centered.width/2-workspace.x-workspace.width/2)<2);
    await recent.click();
    assert.deepEqual(await form.boundingBox(),centered);
    await page.keyboard.press("Escape");
    assert.equal(await recent.getAttribute("aria-expanded"),"false");
    assert(width===390 ? box.y>700 && box.y+box.height<=850 : box.y>300 && box.y<600,JSON.stringify(box));
    assert.equal(await input.evaluate(el=>getComputedStyle(el).resize),"none");
    await input.fill("First line");
    await input.press("Shift+Enter");
    await input.pressSequentially("Second line");
    assert((await input.boundingBox()).height>box.height);
    await input.fill("How is the detachment doing?");
    await input.press("Enter");
    const answer=page.locator(".assistant-answer");
    await answer.getByRole("heading",{name:"Compared with prior terms"}).waitFor();
    const followup=await input.boundingBox();
    assert(followup.y>720 && followup.y+followup.height<=850,JSON.stringify(followup));
    assert.equal(await answer.locator("li li strong").textContent(),"1.2 percentage points");
    assert.equal(await answer.getByRole("cell",{name:"98%"}).count(),1);
    assert.equal(await answer.locator("pre code").textContent(),"const rate = 0.98;\n");
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await recent.click();
    await drawer.getByRole("button",{name:"New chat"}).click();
    assert.equal(await answer.count(),0);
    async function reloadChat(){
      // WebKit can reuse the reply renderer on reload, skipping the delayed
      // or failed request that these two phone tests need to exercise.
      if(width!==390 || !process.env.SHAMROCK_WEBKIT_PATH || process.env.SHAMROCK_TEST_ORIGIN)return page.reload();
      const fresh=createPanelServer();
      servers.push(fresh);
      await new Promise(resolve=>fresh.listen(0,"127.0.0.1",resolve));
      await page.goto("http://127.0.0.1:"+fresh.address().port+"/assistant");
    }
    let releaseRenderer;
    if(width===390){
      const held=new Promise(resolve=>{releaseRenderer=resolve});
      await page.route("**/assets/AssistantResponse-*.js",async route=>{await held;await route.continue();},{times:1});
    }
    await reloadChat();
    if(width===390){
      const composerBefore=await form.boundingBox();
      await recent.click();
      await drawer.getByRole("button",{name:/How is the detachment/}).click();
      const indicator=page.getByRole("status",{name:"Loading chat"});
      await indicator.waitFor();
      assert.equal(await answer.count(),0);
      assert.deepEqual(await form.boundingBox(),composerBefore);
      releaseRenderer();
      await answer.getByRole("cell",{name:"98%"}).waitFor();
      assert.equal(await page.locator(".plain-reply").count(),0);
      assert.equal(await indicator.count(),0);
      await input.focus();
      await page.setViewportSize({width,height:460});
      await page.waitForFunction(()=>{const r=document.querySelector(".chat-form textarea").getBoundingClientRect();return r.top>=0 && r.bottom<=460;},null,{timeout:4000});
    }
    await recent.click();
    await drawer.getByRole("heading",{name:"Today",exact:true}).waitFor();
    await drawer.getByRole("button",{name:/How is the detachment/}).click();
    await answer.getByRole("cell",{name:"98%"}).waitFor();
    if(width===390){
      await page.route("**/assets/AssistantResponse-*.js",route=>route.abort());
      await reloadChat();
      await recent.click();
      await Promise.all([page.waitForEvent("requestfailed",r=>r.url().includes("AssistantResponse")),
        drawer.getByRole("button",{name:/How is the detachment/}).click()]);
      await page.locator(".plain-reply").filter({hasText:"Compared with prior terms"}).waitFor();
      await recent.click();
    await drawer.getByRole("button",{name:"New chat"}).click();
      await input.fill("Another question");
      assert(await page.getByRole("button",{name:"Send question"}).isEnabled());
    }
    assert.equal(paidCalls,1);
    administrator=false;
    const priorReads=chatReads;
    await page.goto("http://127.0.0.1:"+server.address().port+"/assistant");
    await page.waitForURL("**/overview");
    assert.equal(await page.getByLabel("Ask SHAMROCK").count(),0);
    assert.equal(await page.getByRole("link",{name:"Assistant",exact:true}).count(),0);
    assert.equal(chatReads,priorReads);
    await page.close();
  }
  console.log("Assistant composer and formatted responses passed at desktop and phone widths.");
} finally {
  await browser.close();
  await Promise.all(servers.map(instance=>new Promise(resolve=>instance.close(resolve))));
}
