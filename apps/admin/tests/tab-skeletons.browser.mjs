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
  let eventRevisit;
  let chartRevisit;
  const mail = Promise.withResolvers();
  let mailResponse = mail.promise;
  const message = {
    noticeId:"fixture-mail", subject:"Fictional notice", state:"sent",
    to:[], cc:[], updatedAt:"2026-12-09T12:00:00Z",
  };
  const assistantCode = Promise.withResolvers();
  let assistantLoads = 0;
  await desktop.route("**/assets/Assistant-*.js", async route => {
    assistantLoads++;
    await assistantCode.promise;
    await route.continue();
  });
  await desktop.route("**/api/mail/search", async route => {
    const details = await mailResponse;
    await route.fulfill({json:{production:true,deliveryEnabled:true,...details}});
  });
  await desktop.route("**/api/chat/history", route => route.fulfill({json:{chats:[]}}));
  const manifest = await backend.panelAuthority();
  await desktop.route("**/api/state?*", async route => {
    const profile = new URL(route.request().url()).searchParams.get("profile");
    if (profile === "overview") await overview.promise;
    if (profile === "attendance") await attendance.promise;
    if (profile === "events" && eventRevisit) await eventRevisit.promise;
    // Returning a paged view exercises the hosted tab transition instead of the local full snapshot.
    const browse = ["events","access"].includes(profile) ? undefined :
      await backend.post("/v1/admin/panel/browse", {...backend.identity(),profile});
    await route.fulfill({json:{manifest:profile === "events" ? await backend.panelManifest() : manifest,
      browse, captureKey:"fictional-tab-switch", transport:"paged-v1", reportingTime:Date.now(),
      history:[], meta:{hosted:true,assistantAvailable:true,environment:"local"}}});
  });
  await desktop.route("**/api/page", async route =>
    route.fulfill({json:await backend.page(route.request().postDataJSON())}));
  await desktop.route("**/api/wing-charts", async route => {
    if (chartRevisit) await chartRevisit.promise;
    const result = await (await route.fetch({url:origin+"/api/state"})).json();
    await route.fulfill({json:{dashboard:result.reporting.dashboard,history:[],
      captureKey:"fictional-tab-switch",revision:manifest.revision}});
  });

  const tab = async (page, name) => {
    if (name==="Signature Block") {
      await tab(page,"Resources");
      return page.getByRole("link",{name,exact:true}).click();
    }
    await openNavigation(page);
    await page.getByRole("navigation").getByRole("link",{name,exact:true}).click();
  };
  async function bounds(locator) {
    await locator.waitFor();
    const box = await locator.boundingBox();
    assert(box);
    return {x:box.x,width:box.width};
  }
  function matchBounds(loading, loaded, page, tolerance = 1) {
    assert(Math.abs(loading.x-loaded.x) <= 1 && Math.abs(loading.width-loaded.width) <= tolerance,
      `${page} loading bounds ${JSON.stringify(loading)} differ from ${JSON.stringify(loaded)}`);
  }

  await desktop.goto(origin + "/events");
  const events = desktop.getByRole("button",{name:"Edit Veterans Day",exact:true});
  await events.waitFor();
  await tab(desktop,"Wing overview");
  await desktop.locator(".page-skeleton[data-layout=dashboard] .skeleton-plot").first().waitFor();
  assert.equal(await desktop.title(), "Wing overview | SHAMROCK");
  assert.equal(await desktop.getByRole("link",{name:"Wing overview",exact:true}).getAttribute("aria-current"), "page");
  assert.equal(await events.count(), 0);
  assert.equal(await desktop.locator("main .page-transfer").count(), 0);
  await desktop.screenshot({path:"/tmp/shamrock-tab-overview.png",animations:"disabled"});
  overview.resolve();
  const overviewRoster = desktop.locator(".overview-roster");
  await overviewRoster.waitFor();
  const overviewTop = (await overviewRoster.boundingBox()).y;
  assert(overviewTop >= 24, "The desktop Wing roster has a top inset");
  assert.equal(await desktop.locator(".page-skeleton").count(), 0);
  await desktop.locator(".attendance-rates").waitFor();
  eventRevisit = Promise.withResolvers();
  const eventsRequested = desktop.waitForRequest("**/api/state?profile=events");
  await tab(desktop,"Events");
  await eventsRequested;
  await events.waitFor({timeout:2000});
  assert.equal(await desktop.locator(".page-skeleton:visible").count(), 0);
  eventRevisit.resolve();
  chartRevisit = Promise.withResolvers();
  const chartsRequested = desktop.waitForRequest("**/api/wing-charts");
  await tab(desktop,"Wing overview");
  await chartsRequested;
  await desktop.locator(".attendance-rates").waitFor({timeout:2000});
  assert.equal(await desktop.getByRole("status",{name:"Loading Wing charts"}).count(), 0);
  chartRevisit.resolve();


  const attendanceRequested = desktop.waitForRequest(request => request.url().endsWith("/api/state?profile=attendance"));
  await tab(desktop,"Attendance records");
  await attendanceRequested;
  await desktop.locator(".page-skeleton[data-layout=matrix] .skeleton-table").waitFor();
  await tab(desktop,"Leadership");
  await desktop.getByRole("button",{name:"Add contact",exact:true}).waitFor();
  attendance.resolve();
  await desktop.waitForFunction(() => document.title === "Leadership | SHAMROCK");
  assert.equal(await desktop.locator(".page-skeleton, vite-error-overlay").count(), 0);

  assert.equal(assistantLoads, 0, "non-Assistant tabs do not load the Assistant bundle");
  await tab(desktop,"Assistant");
  const chatLoading = await bounds(desktop.locator(".skeleton-chat"));
  assistantCode.resolve();
  await desktop.getByLabel("Ask SHAMROCK").waitFor();
  matchBounds(chatLoading, await bounds(desktop.locator(".chat-main")), "Assistant");
  assert.equal(assistantLoads, 1);
  await tab(desktop,"Mail");
  const mailLoading = desktop.getByRole("status",{name:"Loading mail",exact:true});
  const mailRow = desktop.locator(".mail-loading-row").first();
  const search = desktop.getByRole("searchbox",{name:"Find mail"});
  await mailLoading.waitFor();
  await mailRow.waitFor();
  assert.equal(await mailRow.locator("td:visible").count(), 4);
  await desktop.setViewportSize({width:768,height:850});
  assert.equal(await mailRow.locator("td:visible").count(), 2);
  assert(await mailRow.locator(".mail-mobile-details").isVisible());
  await desktop.setViewportSize({width:1440,height:950});
  assert(await search.isEnabled());
  const dates = desktop.getByRole("button",{name:"Dates",exact:true});
  const dateBox = await dates.boundingBox();
  const refreshBox = await desktop.getByRole("button",{name:"Refresh",exact:true}).boundingBox();
  assert.equal(dateBox.y, refreshBox.y);
  assert.equal(dateBox.height, refreshBox.height);
  await dates.click();
  await desktop.getByLabel("Updated from").waitFor();
  await desktop.keyboard.press("Escape");
  mail.resolve({messages:[message],nextCursor:"fixture-next"});
  await desktop.getByText(message.subject,{exact:true}).waitFor();

  const next = Promise.withResolvers();
  mailResponse = next.promise;
  await desktop.getByRole("button",{name:"Next",exact:true}).click();
  await mailRow.waitFor();
  assert(await desktop.getByRole("button",{name:"Previous",exact:true}).isDisabled());
  assert.equal(await desktop.getByText(message.subject,{exact:true}).count(), 0);
  next.resolve({messages:[{...message,subject:"Fictional second page"}]});
  await desktop.getByText("Fictional second page",{exact:true}).waitFor();
  assert(await desktop.getByRole("button",{name:"Previous",exact:true}).isEnabled());

  await desktop.setViewportSize({width:390,height:844});
  const refresh = Promise.withResolvers();
  mailResponse = refresh.promise;
  await desktop.getByRole("button",{name:"Refresh",exact:true}).click();
  await mailRow.waitFor();
  assert.equal(await mailRow.locator("td:visible").count(), 2);
  assert.equal(await mailRow.locator(".mail-mobile-details .skeleton-block:visible").count(), 2);
  assert(await desktop.getByRole("button",{name:"Refresh",exact:true}).isDisabled());
  assert.equal(await desktop.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await desktop.screenshot({path:"/tmp/shamrock-mail-skeleton-mobile.png",animations:"disabled"});
  refresh.resolve({messages:[{...message,subject:"Fictional refreshed notice"}]});
  await desktop.getByText("Fictional refreshed notice",{exact:true}).waitFor();

  const mailRevisit = Promise.withResolvers();
  mailResponse = mailRevisit.promise;
  await tab(desktop,"Events");
  await events.waitFor();
  const mailRequested = desktop.waitForRequest("**/api/mail/search");
  await tab(desktop,"Mail");
  await mailRequested;
  await desktop.getByText("Fictional refreshed notice",{exact:true}).waitFor({timeout:2000});
  assert.equal(await mailLoading.count(), 0);
  assert.equal(await desktop.getByText("Page 2",{exact:true}).count(), 1);
  mailRevisit.resolve({messages:[{...message,subject:"Fictional returned notice"}]});
  await desktop.getByText("Fictional returned notice",{exact:true}).waitFor();

  const filtered = Promise.withResolvers();
  mailResponse = filtered.promise;
  await search.fill("Fictional");
  await search.press("Enter");
  await mailRow.waitFor();
  assert(await search.isEnabled());
  filtered.resolve({messages:[]});
  await desktop.getByText("No matching mail.").waitFor();
  assert.equal(await mailLoading.count(), 0);

  await desktop.route("**/api/semester/current*",route=>route.fulfill({json:{allowed:false}}));
  const wingTabs = ["Wing overview","Events","Attendance records","Excusal queue","Cadet directory","Leadership",
    "Assistant","Semester planning","Mail","System tools"];
  const listTabs = ["Events","Cadet directory","Attendance records","Excusal queue","Mail"];
  for (const width of [1440,768,1024,390]) {
    await desktop.setViewportSize({width,height:850});
    await desktop.locator(".mobile-bar").waitFor({state:width === 390 ? "visible" : "hidden"});
    const intermediate = width === 768 || width === 1024;
    for (const title of wingTabs) {
      await tab(desktop,title);
      await desktop.getByRole("heading",{name:title,level:1,exact:true}).waitFor();
      assert.equal(await desktop.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, title);
      if (width === 1440 && title === "Wing overview") {
        await overviewRoster.waitFor();
        assert.equal((await overviewRoster.boundingBox()).y, overviewTop, "Visiting Mail preserves the Wing roster inset");
      }
      if (title === "Semester planning") {
        const columns = await desktop.locator(".semester-schedule .form-grid").last().evaluate(grid =>
          getComputedStyle(grid).gridTemplateColumns.split(" ").filter(track => parseFloat(track) > 0).length);
        assert.equal(columns, width >= 1024 ? 2 : 1, "Schedule sections at "+width+"px");
      }
      if (intermediate && listTabs.includes(title)) {
        const toolbar = desktop.locator(".page-controls:visible .toolbar");
        await toolbar.getByRole("button",{name:"Filters"}).waitFor();
        assert(await toolbar.evaluate(el => {
          const search = el.querySelector(".search").getBoundingClientRect();
          return [...el.querySelectorAll(":scope > button, .toolbar-actions > button")].every(button => {
            const box = button.getBoundingClientRect();
            return box.left >= search.right && box.top < search.bottom && box.bottom > search.top;
          });
        }), title + " keeps search and buttons on one row at " + width + "px");
      }
    }
  }

  const signature = Promise.withResolvers();
  const personalAttendance = Promise.withResolvers();
  const widthChecks = [
    ["My profile","profile",".profile-form",".skeleton-fields"],
    ["Submit attendance","report",".cadet-form",".cadet-form"],
    ["My Flight",null,".flight-roll",".skeleton-table"],
    ["My excusals",null,".cadet-compose .cadet-form",".skeleton-fields"],
  ].map(([title, section, ready, skeleton]) => ({title, section, ready, skeleton, gate:Promise.withResolvers()}));
  const directory = Promise.withResolvers();
  let personalRevisit;
  let revokeAttendance;
  let holdFlight = false;
  await phone.route("**/api/session", route => route.fulfill({json:{hosted:true,schoolLogin:true,csrf:"fictional"}}));
  let role = "Flight";
  await phone.route("**/api/cadet**", async route => {
    const section = new URL(route.request().url()).searchParams.get("section");
    if (section === "signature") await signature.promise;
    if (section === "attendance") {
      await personalAttendance.promise;
      if (personalRevisit) await personalRevisit.promise;
      if (revokeAttendance) {
        await revokeAttendance.promise;
        return route.fulfill({status:403,json:{error:{code:"FORBIDDEN",message:"Attendance access revoked."}}});
      }
    }
    if (section === "directory") await directory.promise;
    const widthCheck = widthChecks.find(check => check.section === section && !check.released);
    if (widthCheck && (section !== null || holdFlight)) await widthCheck.gate.promise;
    await route.fulfill({json:{section, linked:true, writable:true, profile:{personId:"fixture",firstName:"Fictional"},
      flights:[], actions:[], requests:[], events:[], directory:[], leadership:[],
      flightCommander:role === "Flight", squadron:role === "Squadron" ? "Blue" : null,
      overview:{activeCadets:1}, compiled:{history:[]},
      attendance:[{eventId:"event",label:section === "attendance" && personalRevisit ? "Updated fictional LLAB" : "Fictional LLAB",eventType:"llab",code:"P"}]}});
  });
  await phone.goto(origin + "/me/requests");
  await phone.getByRole("heading",{name:"My excusals",level:1,exact:true}).waitFor();
  await tab(phone,"My attendance");
  await phone.locator(".page-skeleton[data-layout=personal-attendance] .skeleton-table").waitFor();
  assert.equal(await phone.getByRole("heading",{name:"My excusals",exact:true}).count(), 0);
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await phone.screenshot({path:"/tmp/shamrock-tab-attendance-mobile.png",animations:"disabled"});
  await phone.setViewportSize({width:1600,height:900});
  await phone.locator(".mobile-bar").waitFor({state:"hidden"});
  const attendanceLoading = await bounds(phone.locator(".page-skeleton .skeleton-table"));
  await phone.screenshot({path:"/tmp/shamrock-attendance-skeleton-desktop.png",animations:"disabled"});
  personalAttendance.resolve();
  matchBounds(attendanceLoading, await bounds(phone.locator(".personal-events")), "My attendance");
  await tab(phone,"Signature Block");
  const signatureLoading = await bounds(phone.locator(".page-skeleton .skeleton-fields"));
  signature.resolve();
  matchBounds(signatureLoading, await bounds(phone.locator(".signature-workspace")), "Signature Block");
  personalRevisit = Promise.withResolvers();
  const personalRequested = phone.waitForRequest("**/api/cadet?section=attendance");
  await tab(phone,"My attendance");
  await personalRequested;
  await phone.getByText("Fictional LLAB",{exact:true}).waitFor({timeout:2000});
  assert.equal(await phone.locator(".page-skeleton:visible").count(), 0);
  personalRevisit.resolve();
  await phone.getByText("Updated fictional LLAB",{exact:true}).waitFor();
  holdFlight = true;
  for (const check of widthChecks) {
    const { title, ready, skeleton, gate } = check;
    if (check.section === null) {
      await phone.goto(origin + "/me/attendance");
      await phone.locator(".personal-events").waitFor();
    }
    await tab(phone,title);
    const loading = await bounds(phone.locator(".page-skeleton "+skeleton));
    check.released = true;
    gate.resolve();
    await phone.locator(".page-skeleton").waitFor({state:"detached"});
    matchBounds(loading, await bounds(phone.locator(ready)), title);
  }
  await phone.evaluate(() => {
    localStorage.setItem("shamrock.member.columns.v1", JSON.stringify(["cadet","asYear","flight"]));
    localStorage.setItem("shamrock.tableZoom.cadets", "60");
  });
  await tab(phone,"Cadet directory");
  const directorySkeleton = phone.locator(".page-skeleton .cadet-roster");
  const directoryLoading = await bounds(directorySkeleton);
  assert.equal(await directorySkeleton.locator("thead th").count(), 3);
  assert.equal(await directorySkeleton.locator("table").evaluate(table => getComputedStyle(table).zoom), "0.6");
  directory.resolve();
  await directorySkeleton.waitFor({state:"detached"});
  matchBounds(directoryLoading, await bounds(phone.locator(".cadet-roster")), "Cadet directory", 24);
  assert.equal(await phone.locator(".page-skeleton, .page-transfer, vite-error-overlay").count(), 0);
  const memberTabs = ["My excusals","My attendance","My profile","Submit attendance",
    "Excusal queue","Wing overview","Cadet directory","Leadership","Signature Block","Resources"];
  for (const width of [1440,1024,768,390]) {
    await phone.setViewportSize({width,height:850});
    role = "Flight";
    await phone.goto(origin + "/me/attendance");
    await phone.getByRole("heading",{name:"My attendance",level:1,exact:true}).waitFor();
    for (const title of [...memberTabs,"My Flight"]) {
      await tab(phone,title);
      await phone.getByRole("heading",{name:title,level:1,exact:true}).waitFor();
      assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, title);
      if (title === "Signature Block") {
        const cards = phone.locator(".signature-outputs");
        await cards.waitFor();
        assert.equal(await cards.evaluate(grid => getComputedStyle(grid).gridTemplateColumns.split(" ").length),
          width === 1440 ? 2 : 1, "Signature previews at "+width+"px");
      }
    }
    role = "Squadron";
    await phone.goto(origin + "/me/attendance");
    await phone.getByRole("heading",{name:"My attendance",level:1,exact:true}).waitFor();
    await tab(phone,"Attendance corrections");
    await phone.getByText("No attendance corrections awaiting Squadron review.").waitFor();
    assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  }
  revokeAttendance = Promise.withResolvers();
  await tab(phone,"My attendance");
  await phone.locator(".personal-events").waitFor({timeout:2000});
  revokeAttendance.resolve();
  await phone.getByRole("alert").filter({hasText:"Attendance access revoked."}).waitFor();
  assert.equal(await phone.locator(".personal-events").count(), 0);

  // A retired or failed optional chunk must leave the other tabs usable.
  await desktop.route("**/assets/Assistant-*.js", route => route.abort());
  await desktop.goto(origin + "/events");
  await events.waitFor();
  await tab(desktop,"Assistant");
  await desktop.getByRole("button",{name:"Reload SHAMROCK",exact:true}).waitFor();
  await tab(desktop,"Events");
  await events.waitFor();
  assert.deepEqual(errors, []);
  console.log("PASS: all Wing and cadet tabs at desktop and phone widths, cold and warm tab visits, delayed reads, rapid switches, and on-demand Assistant code.");
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  service.close();
  await local.dispose();
}
