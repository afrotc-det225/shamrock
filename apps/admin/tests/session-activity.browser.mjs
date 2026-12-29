import assert from "node:assert/strict";
import {chromium} from "@playwright/test";
import {createPanelServer} from "../server.mjs";

const server=createPanelServer();
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const browser=await chromium.launch({executablePath:process.env.SHAMROCK_CHROMIUM_PATH});
try {
  for (const idleSession of [true,false]) {
    const page=await browser.newPage();
    await page.clock.install();
    const activity=[];
    await page.route("**/api/**",route=>{
      const req=route.request(),path=new URL(req.url()).pathname;
      if(path==="/api/session")return route.fulfill({json:{idleSession,csrf:"fixture",hosted:true,schoolLogin:true}});
      if(path==="/api/session/activity"){
        activity.push(req.headers()["x-shamrock-csrf"]);
        return route.fulfill({json:{renewed:true}});
      }
      return route.fulfill({status:503,json:{error:{code:"SERVICE_UNAVAILABLE"}}});
    });
    await page.goto("http://127.0.0.1:"+server.address().port+"/me");
    await page.waitForLoadState("networkidle");
    assert.deepEqual(activity,idleSession?["fixture"]:[]);
    await page.keyboard.press("Shift");
    await page.clock.fastForward(3600000);
    await page.evaluate(()=>window.dispatchEvent(new Event("pointerdown")));
    await page.waitForLoadState("networkidle");
    assert.equal(activity.length,idleSession?1:0);
    const next=idleSession?page.waitForRequest("**/api/session/activity",{timeout:5000}):null;
    await page.keyboard.press("Shift");
    await next;
    await page.waitForLoadState("networkidle");
    assert.deepEqual(activity,idleSession?["fixture","fixture"]:[]);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
