import assert from "node:assert/strict";
import {chromium,webkit} from "playwright";
import {createPanelServer} from "../server.mjs";
import {manageResources,resourceStore} from "../hosted/resources.mjs";
import {openNavigation} from "./navigation.mjs";

const server=createPanelServer();
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const origin="http://127.0.0.1:"+server.address().port;
const browser=process.env.SHAMROCK_WEBKIT ? await webkit.launch() : await chromium.launch(
  process.env.SHAMROCK_CHROMIUM_PATH ? {executablePath:process.env.SHAMROCK_CHROMIUM_PATH} : {});
const errors=[];
const access={capabilities:{fullSnapshot:true,canViewAs:true}};
const backend={panelAuthority:async()=>({access}),identity:()=>({principalId:"fictional-admin"})};
try {
  for (const width of [1440,390,320]) {
    const storage=new Map();
    const initial={revision:crypto.randomUUID(),items:[
      {id:crypto.randomUUID(),title:"Cadet Drive",url:"https://drive.google.com/drive/folders/fictional-folder",note:"Shared files"},
      {id:crypto.randomUUID(),title:"SP2027 OPLAN",url:"https://docs.google.com/document/d/fictional-plan/edit",note:"Draft"},
    ]};
    const store=command=>resourceStore({get:key=>storage.get(key),put:(key,value)=>storage.set(key,value)},command,initial);
    const page=await browser.newPage({viewport:{width,height:width===1440 ? 940 : 844},hasTouch:width<640});
    page.setDefaultTimeout(6000);
    page.on("pageerror",e=>errors.push(e.message));
    page.on("console",event=>{if (["warning","error"].includes(event.type()) && !/Failed to load resource/.test(event.text())) errors.push(event.text());});
    let administrator=true;
    await page.route("**/api/**",async route=>{
      const request=route.request();
      const {pathname,searchParams}=new URL(request.url());
      const json=value=>route.fulfill({json:value});
      if (pathname==="/api/session") return json({csrf:"fixture",hosted:true,schoolLogin:!administrator,guideProgress:{offered:true}});
      if (pathname==="/api/semester/current") return json({allowed:false});
      if (pathname==="/api/state" && administrator) return json({manifest:{access},transport:"paged-v1",meta:{hosted:true}});
      if (pathname==="/api/account") return json({email:"fixture@example.invalid",emails:[]});
      if (pathname==="/api/resources" && administrator) {
        try {
          return await json(await manageResources(backend,store,request.method(),request.postDataJSON()));
        } catch (error) {
          return route.fulfill({status:error.status,json:{error:{message:error.message}}});
        }
      }
      if (pathname==="/api/cadet" && !administrator) {
        const section=searchParams.get("section");
        return json({section,linked:true,profile:{firstName:"Sample",lastName:"Cadet",personId:"fictional"},
          awaitingFlight:true,flights:[],events:[],actions:[],requests:[],queue:[],resources:store().items});
      }
      throw Error("Unexpected request "+pathname);
    });
    const button=name=>page.getByRole("button",{name,exact:true});
    const ready=async()=>{
      await page.getByRole("button",{name:/Set up a CAC reader/}).waitFor();
      await page.getByRole("link",{name:/Cadet Drive/}).waitFor();
      assert.equal(await page.getByRole("heading",{name:"Useful links"}).count(),0);
      for (const title of ["SP2027 OPLAN","WINGS","Air Force e-Publishing","DAFI 36-2903","DAFPAM 34-1203","Fitness scoring charts"])
        assert.equal(await page.getByRole("link",{name:new RegExp(title)}).count(),1);
      assert.equal(await page.title(),"Resources | SHAMROCK");
      assert.equal(await page.locator("vite-error-overlay").count(),0);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    };
    await page.goto(origin+"/resources");
    await ready();
    assert.equal(await page.getByRole("link",{name:"Signature Block"}).count(),0);
    await button("Edit Cadet Drive").waitFor();
    await button("Add resource").click();
    await page.getByLabel("Title",{exact:true}).fill("Wing handbook");
    await page.getByLabel("Link",{exact:true}).fill("http://example.invalid/guide");
    await button("Publish").click();
    await page.getByRole("alert").filter({hasText:"https://"}).waitFor();
    await page.getByLabel("Link",{exact:true}).fill("https://example.invalid/guide");
    await page.getByRole("textbox",{name:"Note",exact:true}).fill("Start with chapter one.");
    await button("Publish").click();
    await button("Edit Wing handbook").click();
    await page.getByRole("textbox",{name:"Note",exact:true}).fill("Read <chapter two> first.");
    await button("Publish").click();
    await page.getByText("Read <chapter two> first.").waitFor();

    administrator=false;
    await page.goto(origin+"/me/attendance");
    await openNavigation(page);
    await page.getByRole("link",{name:"Resources",exact:true}).click();
    await ready();
    assert.equal(page.url(),origin+"/me/resources");
    assert.equal(await button("Edit Wing handbook").count(),0);
    assert.equal(await button("Add resource").count(),0);
    await page.getByText("Read <chapter two> first.").waitFor();
    assert.equal(await page.getByRole("link",{name:/Wing handbook/}).getAttribute("href"),"https://example.invalid/guide");
    await page.getByRole("link",{name:"Signature Block",exact:true}).click();
    await page.getByRole("heading",{name:"Signature details"}).waitFor();
    assert.equal(page.url(),origin+"/me/signature-block");
    await page.getByRole("link",{name:"Back to Resources"}).click();
    await ready();
    const guide=page.getByRole("button",{name:/Set up a CAC reader/});
    assert.equal(await guide.getAttribute("aria-expanded"),"false");
    await guide.click();
    for (const [device,content] of [["Windows","InstallRoot"],["Mac","Keychain Access"],["iPhone or iPad","iPadOS"]]) {
      await button(device).press("Enter");
      assert.equal(await button(device).getAttribute("aria-pressed"),"true");
      await page.getByRole("list",{name:device+" setup"}).getByText(content,{exact:false}).first().waitFor();
      assert.equal(await page.locator("main a:not(.workspace-page-link)").evaluateAll(links=>links.every(link=>
        link.protocol==="https:" && link.target==="_blank" && link.relList.contains("noreferrer") && link.relList.contains("noopener"))),true);
      await ready();
    }
    assert.equal(await page.getByRole("link",{name:/Twocanoes/}).getAttribute("href"),"https://twocanoes.com/dod-profile");
    assert.match(await page.getByRole("link",{name:"Smart Card Utility"}).getAttribute("href"),/^https:\/\/apps\.apple\.com\//);
    await page.getByText(/Certificate Trust Settings/).first().waitFor();
    await page.locator("summary").last().press("Space");
    await page.getByText(/in-person PIN reset/).waitFor();
    assert.equal(await page.locator("main input").count(),0);
    administrator=true;
    await page.goto(origin+"/resources");
    await button("Edit Wing handbook").click();
    await button("Remove resource").click();
    await button("Back").click();
    assert.equal(await page.getByLabel("Title",{exact:true}).inputValue(),"Wing handbook");
    await button("Remove resource").click();
    await button("Confirm removal").click();
    await page.getByText("Resource removed.").waitFor();
    assert.deepEqual(store().items,initial.items);
    await page.close();
  }
  assert.deepEqual(errors,[]);
  console.log("Resources passed at 1440, 390 and 320px.");
} finally {
  await browser.close();
  server.close();
}
