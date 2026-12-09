import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createLocalBackend } from "../backend.mjs";
import { HostedBackend } from "../hosted/backend.mjs";
import { AdminService } from "../service.mjs";
import { createPanelServer } from "../server.mjs";

const local = await createLocalBackend(), service = new AdminService(local.backend), server = createPanelServer(service);
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const browser = await chromium.launch(process.env.SHAMROCK_CHROMIUM_PATH ? { executablePath: process.env.SHAMROCK_CHROMIUM_PATH } : {});
try {
  const host = Object.create(HostedBackend.prototype);
  host.identity = () => local.backend.identity(); host.post = (path, body) => local.backend.post(path, body);
  const snapshot = await service.snapshot(), event = snapshot.events.find(value => value.eventId === "veterans");
  const { version, ...fields } = event;
  const flightIds = snapshot.eventFlights.filter(row => row.eventId === event.eventId).map(row => row.flightId);
  const proposal = await service.propose("event.upsert", { ...fields, expectedVersion: version,
    label: "Fictional receipt rehearsal", flightIds });
  service.store.prepare("UPDATE proposals SET state='retryable' WHERE id=?").run(proposal.id);
  const preview = await service.propose("event.upsert", { ...fields, expectedVersion: version,
    label: "Preview for the next training week", flightIds });
  const page = await browser.newPage({viewport:{width:1366,height:900}}), errors = [];
  let receiptCalls = 0, failReceipt = true, release;
  const held = new Promise(resolve => { release = resolve; });
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/api/state*", async route => route.fulfill({ json: {
    manifest: await host.panelManifest(), transport: "paged-v1", reportingTime: Date.now(), receiptsDeferred: true, meta: { hosted: true },
  } }));
  await page.route("**/api/page", async route => route.fulfill({ json: await host.page(route.request().postDataJSON()) }));
  await page.route("**/api/receipts", async route => {
    receiptCalls++;
    if (receiptCalls === 1) await held;
    if (failReceipt) return route.fulfill({ status: 503, json: { error: { message: "Saved changes are temporarily unavailable." } } });
    return route.fulfill({ json: { contractVersion: "admin-receipts-v1", receipts: await service.history() } });
  });
  let checkCalls = 0;
  await page.route("**/api/system/diagnostics", route => {
    checkCalls++;
    if (checkCalls === 1) return route.fulfill({status:503, json:{error:{message:"Check unavailable."}}});
    return route.fulfill({json:{diagnostics:checkCalls === 2 ? [{code:"EVENTS_MISSING_ROSTER", count:2}] : []}});
  });
  await page.route("**/api/organization-catalog", async route => route.fulfill({
    json:await local.backend.post("/v1/admin/catalog", local.backend.identity()),
  }));
  const navigate = title => page.getByRole("navigation").getByRole("link", { name: title, exact: true }).click();
  await page.goto(`http://127.0.0.1:${server.address().port}/events`);
  await page.getByRole("button", { name: "Edit Veterans Day", exact: true }).waitFor();
  assert.equal(receiptCalls, 0, "Events does not fetch saved changes");
  await navigate("System tools");
  await page.getByRole("status", { name:"Loading saved changes", exact:true }).waitFor();
  const emptyHistory = page.getByText("When you prepare a change for review, it will appear here.");
  assert.equal(await emptyHistory.count(), 0, "unloaded receipts are not empty history");
  release();
  await page.getByRole("button", { name: "Retry loading changes", exact: true }).waitFor();
  failReceipt = false;
  await page.getByRole("button", { name: "Retry loading changes", exact: true }).click();
  const history = page.getByRole("region", {name:"Your change history"});
  const record = history.getByRole("listitem").filter({hasText:"Fictional receipt rehearsal"});
  await record.getByText("Needs retry", {exact:true}).waitFor();
  assert.equal(receiptCalls, 2);
  assert.equal(new URL(page.url()).pathname, "/system");
  assert.equal(await page.title(), "System tools | SHAMROCK");
  assert.equal(await page.locator(".system-tools summary").count(), 0);
  assert.equal(await page.getByText("Database usage in this tab").count(), 0);
  assert.equal(checkCalls, 0, "opening System tools does not run a record check");
  const filter = history.getByRole("checkbox", {name:/Needs follow-up only/});
  await history.getByText("Preview only", {exact:true}).waitFor();
  await filter.check();
  assert.equal(await history.getByText("Preview only", {exact:true}).count(), 0);
  assert.equal(await record.count(), 1);
  await filter.uncheck();

  const check = page.getByRole("button", {name:"Check records", exact:true});
  await check.click();
  await page.getByRole("alert").filter({hasText:"The record check could not finish"}).waitFor();
  await check.click();
  const results = page.getByRole("region", {name:"Record check results"});
  await results.getByText("Events missing a roster (2)", {exact:true}).waitFor();
  assert.equal(await results.getByRole("link", {name:"Review event rosters"}).getAttribute("href"), "/events");
  await check.click();
  await results.getByText("Record check complete. No issues found.").waitFor();
  await page.getByRole("button", {name:"Edit organization"}).click();
  const editor = page.getByRole("dialog", {name:"Flights and Squadrons"});
  await editor.getByRole("button", {name:"Add Squadron"}).waitFor();
  await editor.getByRole("button", {name:"Done", exact:true}).click();

  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await record.getByRole("button", {name:"Retry save", exact:true}).click();
  await record.getByText("Saved", {exact:true}).waitFor();
  assert.equal(await record.getByRole("button").count(), 0);
  await filter.check();
  await history.getByText("None of these changes need follow-up.").waitFor();
  await filter.uncheck();
  await page.setViewportSize({width:1366,height:900});
  assert.equal((await service.history()).find(row => row.id === preview.id).state, "proposed");
  assert.equal((await service.history()).find(row => row.id === proposal.id).state, "complete");
  assert.equal((await service.snapshot()).events.find(value => value.eventId === event.eventId).label, "Fictional receipt rehearsal");
  const afterApply = receiptCalls;
  await page.getByRole("link", {name:"Open mail", exact:true}).click();
  await page.getByPlaceholder("Find mail").waitFor();
  await navigate("Events");
  await page.getByRole("button", { name: "Edit Fictional receipt rehearsal", exact: true }).waitFor();
  assert.equal(receiptCalls, afterApply, "leaving receipt screens starts no extra receipt reads");
  const semesterReceipts = page.waitForResponse(response => response.url().endsWith("/api/receipts"));
  await navigate("Semester planning");
  await semesterReceipts;
  await page.waitForFunction(() => !document.body.textContent.includes("Loading saved changes"));
  assert(receiptCalls > afterApply, "Semester loads its saved preparation plans on demand");
  // The later event save makes this older preview stale. Retry must show the new outcome.
  service.store.prepare("UPDATE proposals SET state='retryable' WHERE id=?").run(preview.id);
  await navigate("System tools");
  const stale = history.getByRole("listitem").filter({hasText:"Preview for the next training week"});
  await stale.getByRole("button", {name:"Retry save"}).click();
  await stale.getByText("Needs review", {exact:true}).waitFor();
  assert.equal(await stale.getByRole("button").count(), 0);
  assert.equal((await service.history()).find(row => row.id === preview.id).state, "conflict");
  await page.route("**/api/receipts", route => route.fulfill({json:{contractVersion:"admin-receipts-v1", receipts:[]}}));
  await page.reload();
  await emptyHistory.waitFor();
  assert.equal(await history.getByRole("listitem").count(), 0);
  assert.deepEqual(errors, []);
  console.log("PASS: on-demand record checks, manager tools, personal change history, follow-up filtering, mobile retry, stale-change review, and Semester receipts.");
} finally {
  await browser.close(); await new Promise(resolve => server.close(resolve)); service.close(); await local.dispose();
}
