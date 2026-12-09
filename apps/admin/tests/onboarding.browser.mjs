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
        meta:{hosted:true,viewAsEnabled:administrator}, manifest:{access:{capabilities:{fullSnapshot:true,canViewAs:administrator}}},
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
        flights:[], events:[], queue:[], actions:[], requests:[], reportEvents:[],
        attendance:[{eventId:"llab",label:"Fixture LLAB",eventType:"llab",code:"P"}],
        flightCommander:persona === "flight", squadron:persona === "squadron" ? "Blue" : null,
      }});
      unexpected.push(route.request().method() + " " + pathname);
      return route.abort();
    });
    const heading = name => page.getByRole("heading", {name, exact:true});
    const guide = page.locator(".guide-panel");
    const button = name => page.getByRole("button", {name,exact:true});
    const spotlight = page.locator(".coach-spotlight:visible");
    const target = key => page.locator(`[data-guide-target="${key}"]`).first();
    const marked = async locator => {
      await spotlight.waitFor();
      assert.deepEqual(await spotlight.boundingBox(), await locator.boundingBox());
      const [note, anchor] = await Promise.all([guide.boundingBox(), locator.boundingBox()]);
      assert(note.x >= 0 && note.y >= 0 && note.x + note.width <= width && note.y + note.height <= 850);
      assert(note.x >= anchor.x + anchor.width || anchor.x >= note.x + note.width ||
        note.y >= anchor.y + anchor.height || anchor.y >= note.y + note.height, "coach mark clears the highlighted control");
    };
    const checkHeader = async (title, progress) => {
      const header = guide.locator(".guide-header");
      const [titleBox, progressBox, closeBox] = await Promise.all([
        header.getByRole("heading", {name:title, exact:true}).boundingBox(),
        header.getByText(progress, {exact:true}).boundingBox(),
        header.getByRole("button", {name:"Close guide"}).boundingBox(),
      ]);
      assert(titleBox.x + titleBox.width <= progressBox.x && progressBox.x + progressBox.width <= closeBox.x,
        "title, progress, and close share one row without overlap");
      assert(Math.abs(titleBox.y + titleBox.height / 2 - (closeBox.y + closeBox.height / 2)) < 1);
      if (width === 390) assert(closeBox.width >= 44 && closeBox.height >= 44, "phone close button has a 44px touch target");
    };
    const followNavigation = async name => {
      if (width === 390) {
        await heading("Open Menu").waitFor();
        await marked(button("Open navigation"));
        await button("Open navigation").click();
      }
      await heading("Select " + name).waitFor();
      const link = page.getByRole("navigation").getByRole("link", {name, exact:true});
      await marked(link);
      assert.equal(await button("Close guide").evaluate(el => getComputedStyle(el).color),
        "rgb(12, 35, 64)", "the callout keeps its own button colors inside the phone menu");
      if (name === "My excusals") {
        await checkHeader("Select My excusals", "3 of 5");
        if (width === 390 && process.env.SHAMROCK_SCREENSHOT_DIR)
          await page.screenshot({path:`${process.env.SHAMROCK_SCREENSHOT_DIR}/shamrock-grouped-guide-menu.png`,animations:"disabled"});
      }
      await link.click();
      await heading(name).first().waitFor();
    };
    const showGuides = async () => {
      await openNavigation(page);
      const footer = page.locator(".sidebar-bottom");
      const gettingStarted = footer.getByRole("button", {name:"Getting started", exact:true});
      const controls = persona === "administrator" ? ["Getting started", "View as", "Sign out"] : ["Getting started", "Sign out"];
      assert.deepEqual(await footer.getByRole("button").allTextContents().then(labels => labels.map(label => label.trim())), controls);
      const appearance = control => control.evaluate(node => {
        const {padding, gap, fontSize, border, minHeight} = getComputedStyle(node);
        return {padding, gap, fontSize, border, minHeight, icons:node.querySelectorAll("svg").length};
      });
      assert.deepEqual(await appearance(gettingStarted), await appearance(footer.getByRole("button", {name:"Sign out"})));
      if (persona === "administrator") {
        assert.deepEqual(await appearance(gettingStarted), await appearance(footer.getByRole("button", {name:"View as", exact:true})));
        if (process.env.SHAMROCK_SCREENSHOT_DIR) {
          await gettingStarted.scrollIntoViewIfNeeded();
          await footer.screenshot({path:`${process.env.SHAMROCK_SCREENSHOT_DIR}/shamrock-sidebar-actions-${width}.png`});
        }
      }
      await gettingStarted.click();
      await heading("Getting started").waitFor();
    };

    await page.goto(origin);
    await heading("My attendance").waitFor();
    await page.getByRole("button", {name:/Fixture LLAB.*request correction/}).waitFor();
    assert.equal(await page.title(), "My attendance | SHAMROCK");
    assert.equal(new URL(page.url()).pathname, "/me/attendance");
    const attendanceMark = page.getByRole("button", {name:/Fixture LLAB.*request correction/});
    const attendanceTable = page.getByRole("table", {name:"Attendance"});
    const normalTable = await attendanceTable.boundingBox();
    const normalMark = await attendanceMark.boundingBox();
    await button("Start guide").click();
    await heading("Check your attendance").waitFor();
    await marked(target("attendance-credit"));
    assert.deepEqual(await attendanceTable.boundingBox(), normalTable, "starting a guide keeps the attendance table in place");
    assert.equal(await page.locator("vite-error-overlay").count(), 0);
    if (width === 390) {
      const firstNext = await button("Next").boundingBox();
      await page.touchscreen.tap(firstNext.x + firstNext.width / 2, firstNext.y + 2);
    } else {
      await button("Next").click();
    }
    await heading("Request a correction").waitFor();
    await marked(attendanceMark);
    await checkHeader("Request a correction", "2 of 5");
    assert.equal(await guide.getByRole("button").count(), 3);
    const [back, next, paint] = await Promise.all([
      button("Back").boundingBox(),
      button("Next").boundingBox(),
      button("Next").locator("span").boundingBox(),
    ]);
    const actionGap = next.x - (back.x + back.width);
    assert(actionGap >= 0 && actionGap <= 8, "Back and Next form one compact group");
    assert(paint.width < 65 && paint.height <= 32, "the primary button face fits its label");
    if (width === 390)
      assert(next.height >= 44 && back.height >= 44 && next.width >= 44 && back.width >= 44, "phone action targets are at least 44px");
    if (process.env.SHAMROCK_SCREENSHOT_DIR)
      await page.screenshot({path:`${process.env.SHAMROCK_SCREENSHOT_DIR}/shamrock-grouped-guide-${width}.png`,animations:"disabled"});
    assert.deepEqual(await attendanceMark.boundingBox(), normalMark, "advancing a guide keeps the actual control in place");

    await attendanceMark.click();
    await page.getByRole("dialog", {name:"Request correction"}).waitFor();
    await guide.waitFor({state:"hidden"});
    await page.keyboard.press("Escape");
    await guide.waitFor();
    await page.keyboard.press("Escape");
    await guide.waitFor({state:"hidden"});
    assert.deepEqual(await attendanceMark.boundingBox(), normalMark, "closing the guide keeps the actual control in place");
    const trigger = width === 390 ? "Open navigation" : "Getting started";
    assert.equal(await button(trigger).evaluate(el => document.activeElement === el), true);
    await showGuides();
    await button("Resume Cadet essentials").click();
    await button("Next").click();
    await followNavigation("My excusals");
    await heading("Request an excusal").first().waitFor();
    await button("Close guide").click();
    await page.reload();
    await heading("My excusals").first().waitFor();
    assert.equal(await button("Start guide").count(),0);
    await showGuides();
    await button("Resume Cadet essentials").click();
    await heading("Request an excusal").first().waitFor();
    await button("Next").click();
    await followNavigation("My profile");
    await heading("Update your profile").waitFor();
    await button("Next").click();
    await followNavigation("Submit attendance");
    await button("Finish guide").click();
    await guide.waitFor({state:"hidden"});
    await showGuides();
    await guide.getByText("You’ve completed all guides for this workspace.").waitFor();
    await button("Replay Cadet essentials").click();
    await followNavigation("My attendance");
    await heading("Check your attendance").waitFor();
    await button("Close guide").click();

    for (const [role, title, lesson, destination] of [
      ["crosstown", "Crosstown attendance", "Check your school", "My profile"],
      ["flight", "Flight Commander and Deputy Flight Commander", "Check Flight attendance", "My Flight"],
      ["squadron", "Squadron Commander", "Review corrections", "Attendance corrections"],
      ["administrator", "SHAMROCK administration", "Check Wing activity", null],
    ]) {
      persona = role;
      await page.goto(origin);
      await heading(role === "administrator" ? "Wing overview" : "My attendance").waitFor();
      if (role === "administrator")
        assert.equal(new URL(page.url()).pathname, "/overview");
      await button("Do this later").click();
      if (role === "administrator") {
        await openNavigation(page);
        await page.getByRole("navigation").getByRole("link", {name:"Mail", exact:true}).waitFor();
      }
      await showGuides();
      await button("Start " + title).waitFor();
      assert.equal(await guide.getByText("Required", {exact:true}).count(), role === "administrator" ? 1 : 2);
      assert.equal(await guide.getByText("Complete", {exact:true}).count(),0);
      await button("Start " + title).click();
      if (destination) await followNavigation(destination);
      await heading(lesson).waitFor();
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
