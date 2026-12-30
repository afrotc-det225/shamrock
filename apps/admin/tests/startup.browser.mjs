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
            if (node instanceof Element && (node.matches(".login:not(.sign-in-startup)") || node.querySelector(".login:not(.sign-in-startup)")))
              window.signInRenders++;
          }
        }
      }).observe(document, {childList:true,subtree:true});
    });
  }

  const bundle = Promise.withResolvers();
  const session = Promise.withResolvers();
  const overview = Promise.withResolvers();
  await desktop.route("**/assets/main-*.js", async route => { await bundle.promise; await route.continue(); });
  await desktop.route("**/api/session", async route => { await session.promise; await route.continue(); });
  await desktop.route("**/api/state?profile=overview", async route => { await overview.promise; await route.continue(); });
  await desktop.goto(origin + "/overview", {waitUntil:"commit"});
  await desktop.locator(".workspace-start .page-skeleton[data-layout=dashboard]").waitFor();
  assert.equal(await desktop.title(), "SHAMROCK");
  assert.equal(desktop.url(), origin + "/overview");
  const checking = desktop.waitForRequest("**/api/session");
  bundle.resolve();
  await checking;

  assert.equal(await desktop.locator("nav a, .login, dialog[open]").count(), 0);
  session.resolve();
  await desktop.locator(".workspace-start").waitFor({state:"detached"});
  await desktop.locator(".page-skeleton[data-layout=dashboard] .skeleton-plot").first().waitFor();
  assert.equal(await desktop.locator(".overview-roster").count(), 0);
  overview.resolve();
  await desktop.locator(".overview-roster").waitFor();
  assert.equal(await desktop.evaluate(() => window.signInRenders), 0);
  assert.equal(await desktop.locator(".page-skeleton, vite-error-overlay").count(), 0);

  const verified = Promise.withResolvers();
  const cadet = Promise.withResolvers();
  await phone.route("**/api/session", async route => {
    await verified.promise;
    await route.fulfill({json:{hosted:true,schoolLogin:true,csrf:"fixture"}});
  });
  await phone.route("**/api/semester/current*", route => route.fulfill({json:{allowed:false}}));
  await phone.route("**/api/cadet?section=attendance", async route => {
    await cadet.promise;
    await route.fulfill({json:{registration:true, profile:null, flights:[], writable:true}});
  });
  let accountReads = 0;
  await phone.route("**/api/account", route => {
    accountReads++;
    return route.fulfill({json:{canSetPassword:true,emails:[]}});
  });
  const signingIn = phone.waitForRequest("**/api/session");
  await phone.goto(origin + "/?password=setup");
  await signingIn;
  assert.equal(await phone.locator("dialog[open], .login:not(.sign-in-startup)").count(), 0);
  assert.equal(accountReads, 0, "password setup waits for session verification");
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  verified.resolve();
  await phone.getByRole("dialog",{name:"Choose a password"}).getByLabel("New password").waitFor();
  assert.equal(accountReads, 1);
  await phone.getByRole("button",{name:"Close account settings"}).click();
  cadet.resolve();
  await phone.getByRole("heading",{name:"Create profile",exact:true}).first().waitFor();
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
  attendance.resolve();
  await phone.getByRole("rowheader",{name:"Fictional LLAB"}).waitFor();
  assert.equal(await phone.evaluate(() => window.signInRenders), 0);

  await phone.unroute("**/api/session");
  await phone.route("**/api/session", route => route.fulfill({json:{hosted:true,csrf:"fixture",
    viewAs:{status:"ready",personId:"fixture",entryAuditId:"preview"}}}));
  await phone.goto(origin + "/me/attendance?account=1");
  await phone.getByRole("rowheader",{name:"Fictional LLAB"}).waitFor();
  assert.equal(accountReads, 1, "View as cannot open personal account settings");
  assert.equal(await phone.locator("dialog[open]").count(), 0);

  await phone.unroute("**/api/session");
  const guest = Promise.withResolvers();
  await phone.route("**/api/session", async route => {
    await guest.promise;
    await route.fulfill({status:401,json:{error:{code:"SIGN_IN_REQUIRED",message:"Sign in to SHAMROCK."}}});
  });
  await phone.route("**/auth/providers", route => route.fulfill({json:{password:true}}));
  await phone.goto(origin + "/?password=setup");
  await phone.locator(".sign-in-startup").waitFor();
  assert.equal(await phone.locator(".login:not(.sign-in-startup)").count(), 0);
  guest.resolve();
  await phone.getByRole("heading",{name:"Sign in",exact:true}).waitFor();
  assert.equal(await phone.getByLabel("School email",{exact:true}).count(), 0);
  await phone.getByRole("button",{name:"Sign in with Email",exact:true}).click();
  await phone.getByLabel("School email",{exact:true}).waitFor();
  assert.equal(await phone.locator(".page-skeleton, dialog[open]").count(), 0);
  assert.equal(await phone.evaluate(() => window.signInRenders), 1);
  assert.equal(accountReads, 1, "expired links do not request account details");
  assert.deepEqual(errors, []);
  console.log("PASS: pre-bundle and authenticated skeletons, first-time cadet password setup, and confirmed guest sign-in.");
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  service.close();
  await local.dispose();
}
