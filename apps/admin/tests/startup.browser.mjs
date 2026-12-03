import assert from "node:assert/strict";
import {chromium} from "playwright";
import {createLocalBackend} from "../backend.mjs";
import {AdminService} from "../service.mjs";
import {createPanelServer} from "../server.mjs";

const local = await createLocalBackend();
const service = new AdminService(local.backend);
const server = createPanelServer(service);
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await chromium.launch(process.env.SHAMROCK_CHROMIUM_PATH
    ? {executablePath:process.env.SHAMROCK_CHROMIUM_PATH} : {});
  const desktop = await browser.newPage({viewport:{width:1440,height:950}, reducedMotion:"reduce"});
  const phone = await browser.newPage({viewport:{width:390,height:844}, reducedMotion:"reduce"});
  const errors = [];
  for (const page of [desktop, phone]) {
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(() => {
      window.signInRenders = 0;
      new MutationObserver(records => {
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (node instanceof Element && (node.matches(".login") || node.querySelector(".login")))
              window.signInRenders++;
          }
        }
      }).observe(document, {childList:true,subtree:true});
    });
  }

  const bundle = Promise.withResolvers();
  const session = Promise.withResolvers();
  const overview = Promise.withResolvers();
  await desktop.route("**/assets/index-*.js", async route => { await bundle.promise; await route.continue(); });
  await desktop.route("**/api/session", async route => { await session.promise; await route.continue(); });
  await desktop.route("**/api/state?profile=overview", async route => { await overview.promise; await route.continue(); });
  await desktop.goto(origin + "/overview", {waitUntil:"commit"});
  await desktop.locator(".startup-shell .skeleton-panels").waitFor();
  assert.equal(await desktop.title(), "SHAMROCK");
  assert.equal(desktop.url(), origin + "/overview");
  await desktop.screenshot({path:"/tmp/shamrock-first-paint-desktop.png",animations:"disabled"});
  bundle.resolve();
  await desktop.locator(".page-skeleton[data-layout=dashboard] .skeleton-title").waitFor();
  assert.equal(await desktop.locator(".startup-shell, .login, dialog[open]").count(), 0);
  session.resolve();
  await desktop.waitForFunction(() => document.title === "Overview · SHAMROCK");
  await desktop.locator(".page-skeleton[data-layout=dashboard] .skeleton-plot").first().waitFor();
  assert.equal(await desktop.locator(".overview-roster").count(), 0);
  overview.resolve();
  await desktop.locator(".overview-roster").waitFor();
  assert.equal(await desktop.evaluate(() => window.signInRenders), 0);
  assert.equal(await desktop.locator(".page-skeleton, vite-error-overlay").count(), 0);

  const cadet = Promise.withResolvers();
  await phone.route("**/api/session", route => route.fulfill({json:{hosted:true,schoolLogin:true,csrf:"fixture"}}));
  await phone.route("**/api/cadet", async route => {
    await cadet.promise;
    await route.fulfill({json:{registration:true, profile:null, flights:[], writable:true}});
  });
  let accountReads = 0;
  await phone.route("**/api/account", route => {
    accountReads++;
    return route.fulfill({json:{canSetPassword:true,emails:[]}});
  });
  await phone.goto(origin + "/?password=setup");
  await phone.locator(".page-skeleton .skeleton-panels").waitFor();
  assert.equal(await phone.locator("dialog[open], .login").count(), 0);
  assert.equal(accountReads, 0, "password setup waits for the authenticated workspace");
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await phone.screenshot({path:"/tmp/shamrock-first-workspace-mobile.png",animations:"disabled"});
  cadet.resolve();
  await phone.getByRole("dialog",{name:"Choose a password"}).getByLabel("New password").waitFor();
  assert.equal(accountReads, 1);
  await phone.getByRole("button",{name:"Close account settings"}).click();
  await phone.getByRole("heading",{name:"Create profile",exact:true}).waitFor();
  assert.equal(await phone.evaluate(() => window.signInRenders), 0);
  assert.equal(await phone.locator("dialog[open], vite-error-overlay").count(), 0);

  const attendance = Promise.withResolvers();
  await phone.route("**/api/cadet?section=attendance", async route => {
    await attendance.promise;
    await route.fulfill({json:{section:"attendance", profile:{personId:"fixture"}, flights:[], linked:true, writable:true,
      attendance:[{eventId:"event", label:"Fictional LLAB", eventType:"llab", code:"P"}]}});
  });
  await phone.goto(origin + "/me/attendance");
  await phone.locator(".page-skeleton[data-layout=personal-attendance] .skeleton-table[data-columns='2']").waitFor();
  await phone.screenshot({path:"/tmp/shamrock-personal-attendance-mobile.png",animations:"disabled"});
  attendance.resolve();
  await phone.getByRole("rowheader",{name:"Fictional LLAB"}).waitFor();
  assert.equal(await phone.evaluate(() => window.signInRenders), 0);

  await phone.unroute("**/api/session");
  const guest = Promise.withResolvers();
  await phone.route("**/api/session", async route => {
    await guest.promise;
    await route.fulfill({status:401,json:{error:{code:"SIGN_IN_REQUIRED",message:"Sign in to SHAMROCK."}}});
  });
  await phone.route("**/auth/providers", route => route.fulfill({json:{password:true}}));
  await phone.goto(origin + "/");
  await phone.locator(".page-skeleton .skeleton-panels").waitFor();
  assert.equal(await phone.locator(".login").count(), 0);
  guest.resolve();
  await phone.getByRole("heading",{name:"Sign in",exact:true}).waitFor();
  await phone.getByLabel("School email",{exact:true}).waitFor();
  assert.equal(await phone.locator(".page-skeleton, dialog[open]").count(), 0);
  assert.equal(await phone.evaluate(() => window.signInRenders), 1);
  assert.deepEqual(errors, []);
  console.log("PASS: pre-bundle and authenticated skeletons, first-time cadet password setup, and confirmed guest sign-in.");
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  service.close();
  await local.dispose();
}
