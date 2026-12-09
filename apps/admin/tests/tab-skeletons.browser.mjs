import assert from "node:assert/strict";
import {chromium} from "playwright";
import {createLocalBackend} from "../backend.mjs";
import {HostedBackend} from "../hosted/backend.mjs";
import {AdminService} from "../service.mjs";
import {createPanelServer} from "../server.mjs";
import {openNavigation} from "./navigation.mjs";

const local = await createLocalBackend();
const service = new AdminService(local.backend);
const server = createPanelServer(service);
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const backend = Object.create(HostedBackend.prototype);
backend.identity = () => local.backend.identity();
backend.post = (path, body) => local.backend.post(path, body);
let browser;

try {
  browser = await chromium.launch(process.env.SHAMROCK_CHROMIUM_PATH
    ? {executablePath:process.env.SHAMROCK_CHROMIUM_PATH} : {});
  const desktop = await browser.newPage({viewport:{width:1440,height:950}, reducedMotion:"reduce"});
  const phone = await browser.newPage({viewport:{width:390,height:844}, reducedMotion:"reduce"});
  const errors = [];
  for (const page of [desktop,phone]) page.on("pageerror", error => errors.push(error.message));

  const overview = Promise.withResolvers();
  const attendance = Promise.withResolvers();
  const manifest = await backend.panelAuthority();
  await desktop.route("**/api/state?*", async route => {
    const profile = new URL(route.request().url()).searchParams.get("profile");
    if (profile === "overview") await overview.promise;
    if (profile === "attendance") await attendance.promise;
    // Returning a paged view exercises the hosted tab transition instead of the local full snapshot.
    const browse = profile === "events" ? undefined :
      await backend.post("/v1/admin/panel/browse", {...backend.identity(),profile});
    await route.fulfill({json:{manifest:profile === "events" ? await backend.panelManifest() : manifest,
      browse, captureKey:"fictional-tab-switch", transport:"paged-v1", reportingTime:Date.now(),
      history:[], meta:{hosted:true}}});
  });
  await desktop.route("**/api/page", async route =>
    route.fulfill({json:await backend.page(route.request().postDataJSON())}));
  await desktop.route("**/api/wing-charts", async route => {
    const result = await (await route.fetch({url:origin+"/api/state"})).json();
    await route.fulfill({json:{dashboard:result.reporting.dashboard,history:[],
      captureKey:"fictional-tab-switch",revision:manifest.revision}});
  });

  const tab = async (page, name) => {
    await openNavigation(page);
    await page.getByRole("navigation").getByRole("link",{name,exact:true}).click();
  };
  await desktop.goto(origin + "/events");
  const events = desktop.getByRole("button",{name:"Edit Veterans Day",exact:true});
  await events.waitFor();
  await tab(desktop,"Overview");
  await desktop.locator(".page-skeleton[data-layout=dashboard] .skeleton-plot").first().waitFor();
  assert.equal(await desktop.title(), "Overview · SHAMROCK");
  assert.equal(await desktop.getByRole("link",{name:"Overview",exact:true}).getAttribute("aria-current"), "page");
  assert.equal(await events.count(), 0);
  assert.equal(await desktop.locator("main .page-transfer").count(), 0);
  await desktop.screenshot({path:"/tmp/shamrock-tab-overview.png",animations:"disabled"});
  overview.resolve();
  await desktop.locator(".overview-roster").waitFor();
  assert.equal(await desktop.locator(".page-skeleton").count(), 0);

  const attendanceRequested = desktop.waitForRequest(request => request.url().endsWith("/api/state?profile=attendance"));
  await tab(desktop,"Attendance");
  await attendanceRequested;
  await desktop.locator(".page-skeleton[data-layout=matrix] .skeleton-table").waitFor();
  await tab(desktop,"Leadership");
  await desktop.getByRole("button",{name:"Add contact",exact:true}).waitFor();
  attendance.resolve();
  await desktop.waitForFunction(() => document.title === "Leadership · SHAMROCK");
  assert.equal(await desktop.locator(".page-skeleton, vite-error-overlay").count(), 0);

  const signature = Promise.withResolvers();
  const personalAttendance = Promise.withResolvers();
  await phone.route("**/api/session", route => route.fulfill({json:{hosted:true,schoolLogin:true,csrf:"fictional"}}));
  await phone.route("**/api/cadet**", async route => {
    const section = new URL(route.request().url()).searchParams.get("section");
    if (section === "signature") await signature.promise;
    if (section === "attendance") await personalAttendance.promise;
    await route.fulfill({json:{section, linked:true, writable:true, profile:{personId:"fixture",firstName:"Fictional"},
      flights:[], actions:[], requests:[], events:[],
      attendance:[{eventId:"event",label:"Fictional LLAB",eventType:"llab",code:"P"}]}});
  });
  await phone.goto(origin + "/me/requests");
  await phone.getByRole("heading",{name:"My excusals",level:1,exact:true}).waitFor();
  await tab(phone,"My attendance");
  await phone.locator(".page-skeleton[data-layout=personal-attendance] .skeleton-table").waitFor();
  assert.equal(await phone.getByRole("heading",{name:"My excusals",exact:true}).count(), 0);
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await phone.screenshot({path:"/tmp/shamrock-tab-attendance-mobile.png",animations:"disabled"});
  personalAttendance.resolve();
  await phone.getByRole("rowheader",{name:"Fictional LLAB"}).waitFor();
  await tab(phone,"Signature Block");
  await phone.locator(".page-skeleton[data-layout=form] .skeleton-fields").waitFor();
  signature.resolve();
  await phone.getByLabel("Full name, including middle initial").waitFor();
  assert.equal(await phone.locator(".page-skeleton, .page-transfer, vite-error-overlay").count(), 0);
  assert.deepEqual(errors, []);
  console.log("PASS: delayed Wing and cadet tab switches render destination layouts, keep navigation active and replace skeletons with records.");
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  service.close();
  await local.dispose();
}
