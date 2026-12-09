import assert from "node:assert/strict";
import {chromium} from "playwright";
import {createPanelServer} from "../server.mjs";
import {openNavigation} from "./navigation.mjs";

const server = createPanelServer();
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await chromium.launch(process.env.SHAMROCK_CHROMIUM_PATH
    ? {executablePath:process.env.SHAMROCK_CHROMIUM_PATH} : {});
  for (const width of [1440, 390]) {
    const page = await browser.newPage({viewport:{width, height:850}, hasTouch:width === 390});
    const errors = [];
    const unexpected = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => {
      if (["warn", "error"].includes(message.type())) errors.push(message.text());
    });
    let persona = "cadet";
    await page.route("**/api/**", route => {
      const {pathname, searchParams} = new URL(route.request().url());
      const administrator = persona === "administrator";
      const wingReader = persona === "wing-reader";
      const preview = persona === "preview";
      if (pathname === "/api/session") return route.fulfill({json:{
        csrf:"fixture",
        hosted:administrator || wingReader,
        schoolLogin:!administrator && !wingReader && !preview,
        guideAccount:"fictional-guide-account",
        viewAs:preview ? {status:"ready",personId:"cadet",entryAuditId:"entry"} : null,
      }});
      if (pathname === "/api/state") return route.fulfill({json:{
        meta:{hosted:true}, manifest:{access:{capabilities:{fullSnapshot:true,canViewAs:administrator}}},
        browse:{profile:"overview"}, overview:{activeCadets:1},
      }});
      if (pathname === "/api/wing-charts") return route.fulfill({json:{history:[]}});
      if (pathname === "/api/cadet" && route.request().method() === "GET") return route.fulfill({json:{
        linked:true, writable:true, section:searchParams.get("section"),
        registration:persona === "registration",
        profile:persona === "registration" ? null : {
          personId:preview ? "cadet" : persona, firstName:"Sample", lastName:"Cadet",
          university:persona === "crosstown" ? "Valparaiso" : "Notre Dame",
        },
        flights:[], events:[], queue:[], actions:[], requests:[],
        attendance:[{eventId:"llab",label:"Fixture LLAB",eventType:"llab",code:"P"}],
        flightCommander:persona === "flight", squadron:persona === "squadron" ? "Blue" : null,
      }});
      unexpected.push(route.request().method() + " " + pathname);
      return route.abort();
    });
    const heading = name => page.getByRole("heading", {name, exact:true});
    const guide = page.locator(".guide-panel");
    const button = name => page.getByRole("button", {name,exact:true});
    const showGuides = async () => {
      await openNavigation(page);
      await button("Getting started").click();
      await heading("Getting started").waitFor();
    };

    await page.goto(origin);
    await heading("My attendance").waitFor();
    await page.getByRole("button", {name:/Fixture LLAB.*request correction/}).waitFor();
    assert.equal(await page.title(), "My attendance · SHAMROCK");
    assert.equal(new URL(page.url()).pathname, "/me/attendance");
    await button("Start guide").click();
    await heading("Check your attendance").waitFor();
    assert.equal(await page.locator("vite-error-overlay").count(), 0);
    if (process.env.SHAMROCK_SCREENSHOT_DIR)
      await page.screenshot({path:`${process.env.SHAMROCK_SCREENSHOT_DIR}/shamrock-guide-${width}.png`,animations:"disabled"});
    await button("Next").click();
    await heading("Request a correction").waitFor();
    // The tour leaves the actual page usable and does not mutate records.
    await page.getByRole("button", {name:/Fixture LLAB.*request correction/}).click();
    await page.getByRole("dialog", {name:"Request correction"}).waitFor();
    await page.keyboard.press("Escape");
    await button("Next").click();
    await button("Open My excusals").click();
    await heading("My excusals").first().waitFor();
    assert.equal(new URL(page.url()).pathname, "/me/requests");
    await button("Close guide").click();
    const trigger = width === 390 ? "Open navigation" : "Getting started";
    assert.equal(await button(trigger).evaluate(el => document.activeElement === el), true);
    await page.reload();
    await heading("My excusals").first().waitFor();
    assert.equal(await button("Start guide").count(),0);
    await showGuides();
    await button("Resume Cadet essentials").click();
    await heading("Request an excusal").first().waitFor();
    await button("Next").click();
    await button("Open My profile").click();
    await heading("My profile").waitFor();
    await button("Next").click();
    await button("Finish guide").click();
    await guide.getByText("You’ve completed all guides for this workspace.").waitFor();
    await button("Replay Cadet essentials").click();
    await heading("Check your attendance").waitFor();
    await button("Close guide").click();

    for (const [role, title, lesson, destination] of [
      ["crosstown", "Crosstown attendance", "Check your school", "My profile"],
      ["flight", "Flight Commander and Deputy Flight Commander", "Follow your Flight’s attendance", "My Flight"],
      ["squadron", "Squadron Commander", "Decide attendance corrections", "Attendance corrections"],
      ["administrator", "SHAMROCK administration", "Check Wing activity", null],
    ]) {
      persona = role;
      await page.goto(origin);
      await heading(role === "administrator" ? "Wing overview" : "My attendance").waitFor();
      if (role === "administrator")
        assert.equal(new URL(page.url()).pathname, "/overview");
      await button("Do this later").click();
      await showGuides();
      await button("Start " + title).waitFor();
      assert.equal(await guide.getByText("Required", {exact:true}).count(), role === "administrator" ? 1 : 2);
      assert.equal(await guide.getByText("Complete", {exact:true}).count(),0);
      await button("Start " + title).click();
      await heading(lesson).waitFor();
      if (destination) {
        await button("Open " + destination).click();
        await heading(destination).waitFor();
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    }

    for (const [role, path, title] of [
      ["wing-reader", "/overview", "Wing overview"],
      ["registration", "/", "Create profile"],
      ["preview", "/me/attendance", "My attendance"],
    ]) {
      persona = role;
      await page.goto(origin + path);
      await heading(title).waitFor();
      await openNavigation(page);
      assert.equal(await button("Getting started").count(),0);
      assert.equal(await button("Start guide").count(),0);
    }
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log("Role assignment, early defer, session isolation, resume, replay and live guide navigation passed on desktop and phone.");
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
