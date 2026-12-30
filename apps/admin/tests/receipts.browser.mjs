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
  const now=Date.now();
  const dates=Array.from({length:7},(_,i)=>new Date(now-(6-i)*86400000).toISOString().slice(0,10));
  const queue={waiting:0,working:0,expired:0,oldestWaiting:null,confirmedAt:new Date(now-3600000).toISOString()};
  const failure={at:now-3*60000,state:"failed",reason:"readback"};
  const monitor={checkedAt:now,accepting:true,sheets:{...queue,waiting:2,oldestWaiting:new Date(now-9*60000).toISOString()},forms:queue,
    mailAttention:1,publisher:{latest:failure,lastFailure:failure,publishedAt:now-3600000},
    activity:dates.map((date,i)=>({date,requests:[4,9,6,15,8,11,2][i],notices:[7,2,12,4,21,9,1][i]}))};
  let statusReads=0, statusError=false, usageConnected=true;
  await page.route("**/api/system/status",route=>{
    statusReads++;
    return statusError ? route.fulfill({status:503,json:{error:{message:"Unavailable"}}}) : route.fulfill({json:monitor});
  });
  const budget={days:32,limit:20_000_000_000,spent:3_417_920_000,held:150_000_000,remaining:16_432_080_000,
    daily:8,dailyLimit:96,features:[
      {feature:"Assistant chat",calls:34,spent:1_100_000_000,held:0},
      {feature:"Feedback scans",calls:22,spent:810_000_000,held:150_000_000},
      {feature:"Demo scans",calls:2,spent:7_900_000,held:0},
      {feature:"Assistant routing",calls:1,spent:20_000,held:0},
      {feature:"Opening balance",calls:null,spent:1_500_000_000,held:0},
    ]};
  let aiBudget=budget;
  const week={active:68,views:1452,requests:4260,p50:52,p95:220,ttfb:161,paint:1183,switchMs:59,errors:3,clientErrors:12,
    features:[["cadet/My attendance",532],["cadet/My feedback",341],["cadet/My excusals",194],["leadership/Attendance",84]]};
  const analytics={state:"ready",start:dates[0],history:dates.map((date,i)=>({...week,date,active:[15,34,28,6,22,51,7][i]})),
    periods:{1:{...week,active:7},7:week,30:week}};
  const cloudflare={workers:{today:3842,month:89142},read:{today:1603200,month:35143001},
    written:{today:0,month:108342},objects:{today:2280,month:45204},kvRead:{today:87,month:5432},
    kvWrite:{today:7,month:120},kvList:{today:2,month:17},kvDelete:null,cpu:12.701,
    database:89999999,d1Bytes:123000000,kvBytes:1700000};
  await page.route("**/api/system/usage",route=>route.fulfill({json:!usageConnected ? {state:"unconfigured",aiBudget} : {state:"ready",aiBudget,analytics,cloudflare,days:dates.map((date,i)=>
    ({date,rowsRead:[null,32021,28009,55024,33092,22019,15042][i],rowsWritten:[null,41,36,53,42,32,19][i]}))}}));
  const navigate = title => page.getByRole("navigation").getByRole("link", { name: title, exact: true }).click();
  await page.goto(`http://127.0.0.1:${server.address().port}/events`);
  await page.getByRole("button", { name: "Edit Veterans Day", exact: true }).waitFor();
  assert.equal(receiptCalls, 0, "Events does not fetch saved changes");
  assert.equal(statusReads,0,"monitor reads are scoped to System tools");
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
  await page.getByText("Spreadsheet sync failed",{exact:true}).waitFor();
  await page.getByText("Database rows read",{exact:true}).waitFor();
  assert.equal(statusReads,1,"status loads automatically");
  const limits=page.getByRole("region",{name:"Cloudflare limits"});
  const usageTable=limits.getByRole("table",{name:"Account usage"});
  const resources=limits.getByRole("table",{name:"Storage and CPU"});
  const values=(table,label)=>table.getByRole("row").filter({hasText:label}).getByRole("cell").allTextContents();
  await usageTable.getByText("Free daily limit").waitFor();
  await usageTable.getByText("Paid allowance").waitFor();
  assert.deepEqual(await values(usageTable,"Worker requests"),["3,842100,000","89,14210 million"]);
  assert.deepEqual(await values(usageTable,"D1 rows read"),["1,603,2005 million","35,143,00125 billion"]);
  assert.deepEqual(await values(usageTable,"D1 rows written"),["0100,000","108,34250 million"]);
  assert.deepEqual(await values(usageTable,"KV deletes"),["Unavailable1,000","Unavailable1 million"]);
  assert.deepEqual(await values(resources,"D1 maximum per database"),["90 MB500 MB","90 MB10 GB"]);
  assert.equal(await usageTable.getByRole("progressbar",{name:"Worker requests free"}).getAttribute("aria-valuetext"),"3.84%");
  const stats=page.getByRole("region",{name:"Analytics",exact:true});
  await stats.getByText("68",{exact:true}).waitFor();
  await stats.getByRole("button",{name:"Today"}).click();
  await stats.getByText("7",{exact:true}).waitFor();
  await stats.getByRole("button",{name:"30 days"}).click();
  await stats.getByText(/Collecting since/).waitFor();
  await stats.getByRole("button",{name:"7 days"}).click();
  await stats.getByRole("combobox").selectOption("p95");
  await stats.getByRole("group",{name:"API p95 by day"}).waitFor();
  await stats.getByRole("combobox").selectOption("active");
  const ai=page.getByRole("region",{name:"AI spending"});
  const spendTable=ai.getByRole("table",{name:"AI spending by feature"});
  await ai.getByText("$16.43",{exact:true}).waitFor();
  await ai.getByText("$3.42",{exact:true}).waitFor();
  await spendTable.getByText("$0.15 held",{exact:true}).waitFor();
  await spendTable.getByText("$0.0079",{exact:true}).waitFor();
  await spendTable.getByText("<$0.0001",{exact:true}).waitFor();
  assert.equal(await spendTable.getByRole("row").count(),6);
  assert.equal(await page.locator("vite-error-overlay").count(),0);
  for(const width of [1366,390,320]){
    await page.setViewportSize({width,height:844});
    assert(await stats.evaluate(el=>el.scrollWidth<=el.clientWidth+1),"Analytics fits at "+width);
    await stats.evaluate(el=>el.scrollIntoView({block:"start"}));
    if(process.env.SHAMROCK_QA_DIR)await stats.screenshot({path:process.env.SHAMROCK_QA_DIR+"/analytics-"+width+".png"});
    assert(await limits.evaluate(el=>el.scrollWidth<=el.clientWidth+1),"Cloudflare limits fit at "+width);
    await limits.evaluate(el=>el.scrollIntoView({block:"start"}));
    if(process.env.SHAMROCK_QA_DIR)await limits.screenshot({path:process.env.SHAMROCK_QA_DIR+"/cf-limits-"+width+".png"});
    assert(await ai.evaluate(el=>el.scrollWidth<=el.clientWidth+1),"budget fits at "+width);
    if(process.env.SHAMROCK_QA_DIR)await ai.screenshot({path:process.env.SHAMROCK_QA_DIR+"/ai-budget-"+width+".png"});
  }
  await page.setViewportSize({width:1366,height:900});
  const filter = history.getByRole("checkbox", {name:/Needs follow-up only/});
  await history.getByText("Preview only", {exact:true}).waitFor();
  await filter.check();
  assert.equal(await history.getByText("Preview only", {exact:true}).count(), 0);
  assert.equal(await record.count(), 1);
  await filter.uncheck();

  for (const [width, charts, historyColumns] of [[768,1,1],[1024,1,3],[1366,2,3]]) {
    await page.setViewportSize({width,height:900});
    const columns = locator => locator.evaluate(el => getComputedStyle(el).gridTemplateColumns.split(" ").length);
    assert.equal(await columns(page.locator(".system-plots")), charts, "System charts at "+width+"px");
    assert.equal(await columns(record), historyColumns, "Change history at "+width+"px");
  }

  const overall=page.getByRole("region",{name:"Current system status"});
  assert.equal(await overall.getByRole("link",{name:"Review outgoing mail"}).getAttribute("href"),"/mail");
  assert.equal(await page.getByRole("list",{name:"Database rows read by day"}).getByRole("listitem").count(),7);
  const refresh=page.getByRole("button", {name:"Refresh status"});
  monitor.publisher.latest={state:"idle",at:now-20*60000,reason:null};
  await refresh.click();
  await overall.getByText("Workbook publisher overdue",{exact:true}).waitFor();
  aiBudget=null;
  statusError=true;
  await refresh.click();
  await page.getByRole("alert").filter({hasText:"System status is unavailable"}).waitFor();
  assert.equal(await overall.count(),0);
  await ai.getByText("AI spending is unavailable.").waitFor();
  assert.equal(await spendTable.count(),0);
  aiBudget={...budget,features:[],spent:0,held:0,daily:0,remaining:budget.limit};
  statusError=false;
  const publisher=monitor.publisher;
  monitor.publisher=null;
  monitor.mailAttention=0;
  usageConnected=false;
  await refresh.click();
  await overall.getByText("Publisher status unconfirmed",{exact:true}).waitFor();
  await page.getByText("Database usage monitoring is not connected.").waitFor();
  assert(await limits.isVisible(),"limits remain available without analytics");
  await ai.getByText("No AI usage in this period.").waitFor();
  await ai.getByText("$20.00",{exact:true}).first().waitFor();
  aiBudget=budget;
  monitor.publisher={...publisher,latest:{state:"published",at:now,reason:null}};
  monitor.sheets=queue;
  monitor.handoff={operation:"transition.accept",state:"failed",updated:now};
  await refresh.click();
  await overall.getByText("Semester activation stopped",{exact:true}).waitFor();
  assert.equal(await overall.getByRole("link",{name:"Open Semester planning"}).getAttribute("href"),"/semester");
  await spendTable.getByText("Feedback scans").waitFor();
  monitor.handoff={operation:"flights.publish",state:"publishing",updated:now-16*60000};
  await refresh.click();
  await overall.getByText("Semester update delayed",{exact:true}).waitFor();
  monitor.handoff={operation:"transition.accept",state:"done",updated:now};
  await refresh.click();
  await overall.getByText("No current alerts",{exact:true}).waitFor();
  await page.getByText("Semester activated and published",{exact:false}).first().waitFor();
  const publication=page.locator(".system-facts > div").filter({hasText:"Workbook publisher"}).locator("dd");
  await publication.locator("small").waitFor();
  assert.match(await publication.innerText(),/^Published\s+\S/);
  assert.equal(await overall.getByText("Spreadsheet sync failed",{exact:true}).count(),0);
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
  monitor.mailAttention=1;
  await refresh.click();
  await page.getByRole("link", {name:"Review outgoing mail", exact:true}).click();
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
  console.log("PASS: automatic failure monitoring, usage graphs, status recovery, personal change history, follow-up filtering, mobile retry, stale-change review, and Semester receipts.");
} finally {
  await browser.close(); await new Promise(resolve => server.close(resolve)); service.close(); await local.dispose();
}
