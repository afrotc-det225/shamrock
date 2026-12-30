import assert from "node:assert/strict";
import {chromium} from "@playwright/test";
import {createPanelServer} from "../server.mjs";
import {answer} from "../hosted/openai-assistant.mjs";
import {toolStore,toolSession,requestTool,decideTool} from "../hosted/assistant-tools.mjs";

const server=createPanelServer();
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const origin="http://127.0.0.1:"+server.address().port;
const browser=await chromium.launch({executablePath:process.env.SHAMROCK_CHROMIUM_PATH});
try{
  for(const width of [1440,390]){
    const page=await browser.newPage({viewport:{width,height:850},isMobile:width===390,hasTouch:width===390});
    const errors=[],kv=new Map(),threads=new Map();
    page.setDefaultTimeout(12000);
    page.on("pageerror",error=>errors.push(error.message));
    page.on("console",msg=>{if(["error","warning"].includes(msg.type()))errors.push(msg.text());});
    const user={principal_id:"test",google_sub:"test",token_hash:"fictional"};
    const db={assistantTool:input=>toolStore({get:key=>kv.get(key),put:(key,value)=>kv.set(key,value)},input),reserveAssistant:async()=>({at:1,prior:0})};
    let reads=0,modelCalls=0,prepared=0,saves=0;
    const context={env:{PANEL_DB:db},checkAccess:async()=>{},
      readAccessDirectory:async()=>{
        reads++;
        return {administrators:[{name:"Example Administrator",managesAccess:1},{name:"Sample Officer"},{name:null,principalId:"hidden"}],
          workbook:{checkedAt:"2026-12-01",admins:[{label:"Example Editor",role:"Editor"}]}};
      },
      load:async profile=>{
        reads++;assert.equal(profile,"cadet-details");
        return {list:{people:[{firstName:"Cadet",lastName:"Example",asYear:"AS200",rank:"Sample Rank",flightId:"f",
          university:"Example University",classYear:"2028",homeTown:"Sample Town",flightPathStatus:"Active"}],
          flights:[{flightId:"f",label:"Alpha",squadronId:"s"}],squadrons:[{squadronId:"s",label:"Blue"}]}};
      },
      propose:async(operation,payload)=>{
        prepared++;assert.equal(operation,"directory.upsert");assert.equal(payload.profile.homeTown,"New Town");
        return {id:"fixture-proposal"};
      },
      send:async(_,opts)=>{
        modelCalls++;
        const input=JSON.parse(JSON.parse(opts.body).input);
        assert.equal(input.question,"Who manages permissions?");
        assert.equal(input.tables[0].rows[0][0],"Example Administrator");
        return Response.json({output:[{type:"message",content:[{type:"output_text",text:"Example Administrator manages permissions."}]}]});
      }};
    await page.route("**/api/**",async route=>{
      const req=route.request(),url=new URL(req.url()),path=url.pathname;
      const respond=json=>route.fulfill({json});
      if(path==="/api/session")return respond({csrf:"fixture",hosted:true,schoolLogin:false,cadetWorkspace:true,schoolWingAccess:true});
      if(path==="/api/semester/current")return respond({allowed:false});
      if(path==="/api/navigation")return respond({personal:{registration:false}});
      if(path==="/api/state")return respond({meta:{hosted:true,assistantAvailable:true},transport:"paged-v1",manifest:{access:{capabilities:{fullSnapshot:true}}},history:[]});
      if(path==="/api/chat/history"){
        const id=url.searchParams.get("id");
        return respond(id?{messages:threads.get(id).messages}:{chats:[...threads.values()].map(({messages,...row})=>row)});
      }
      const body=req.postDataJSON(),session=toolSession(db,user,body.chatId);
      if(path==="/api/chat"){
        assert.doesNotMatch(req.postData(),/Example Administrator|Sample Officer|Sample Rank|hidden/);
        const plan=await answer(context.env,body,"guide",async(_,opts)=>{
          assert.equal(body.messages.at(-1).content,"Change the home town for Cadet Example to New Town.");
          const q=JSON.parse(opts.body);
          if(q.questions)return Response.json({answers:[{type:"choice",name:"route",choice:"operation"},
            {type:"choice",name:"dataset",choice:"records"}]});
          assert.equal(q.text.format.name,"record_tool");
          const edit={source:"cadets",fields:["name","homeTown"],filters:[{field:"name",match:"equals",value:"Cadet Example"}],
            editField:"homeTown",value:"New Town",reason:"",clarification:""};
          return Response.json({output:[{type:"message",content:[{type:"output_text",text:JSON.stringify(edit)}]}]});
        });
        const reply=plan.toolPlan?await requestTool(session,plan.toolPlan):plan;
        const entry=threads.get(body.chatId)??{id:body.chatId,title:body.chatTitle,at:Date.now(),messages:[]};
        entry.messages.push(body.messages.at(-1),{role:"assistant",content:reply.content,toolRequested:!!reply.tool});
        threads.set(entry.id,entry);
        return respond({...reply,saved:true,chatId:body.chatId});
      }
      if(path==="/api/chat/tool")return respond(await decideTool(session,body,context));
      if(path==="/api/proposals/fixture-proposal/apply"){
        saves++;assert.deepEqual(body,{approved:true});return respond({state:"complete"});
      }
      return route.abort();
    });
    await page.goto(origin+"/assistant");
    const input=page.getByLabel("Ask SHAMROCK");
    const ask=async text=>{await input.fill(text);await input.press("Enter");};
    const button=name=>page.getByRole("button",{name,exact:true});
    const proof=async name=>{
      assert.equal(page.url(),origin+"/assistant");assert.equal(await page.title(),"Assistant | SHAMROCK");
      assert.equal(await page.locator("vite-error-overlay").count(),0);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth &&
        document.querySelector(".conversation").scrollWidth<=document.querySelector(".conversation").clientWidth));
      if(process.env.SHAMROCK_QA_DIR)await page.screenshot({path:process.env.SHAMROCK_QA_DIR+"/"+name+"-"+width+".png"});
    };
    await ask("What can you do?");
    await page.getByText(/I can look up administrators/).waitFor();
    await ask("who has admin access right now?");
    await button("Allow once").waitFor();
    assert.equal(reads,0);
    await proof("request");
    await button("Allow once").click();
    await page.getByText("Example Administrator",{exact:true}).waitFor();
    await page.getByText("Name unavailable").waitFor();
    await page.getByText("Example Editor").waitFor();
    assert.equal(reads,1);assert.equal(modelCalls,0);
    await proof("names");
    await button("Ask about these results").click();
    await page.getByLabel("Question for OpenAI").fill("Who manages permissions?");
    assert.equal(modelCalls,0);
    await button("Send to OpenAI once").click();
    await page.getByText("Example Administrator manages permissions.").waitFor();
    assert.equal(modelCalls,1);
    await ask("Please display their actual names");
    await button("Deny").click();
    await page.getByText(/Denied. No records/).waitFor();
    assert.equal(reads,1);
    await ask("Retrieve the cadet record for Cadet Example");
    await button("Allow once").click();
    await page.getByText("Sample Rank").waitFor();
    assert.equal(reads,2);
    await proof("cadet");
    await ask("Change the home town for Cadet Example to New Town.");
    await button("Allow once").waitFor();
    assert.equal(prepared,0);
    await button("Allow once").click();
    await button("Apply change").waitFor();
    assert.equal(prepared,1);assert.equal(saves,0);
    await proof("edit");
    await button("Apply change").click();
    await page.getByText("Change saved.").waitFor();
    assert.equal(saves,1);
    await page.reload();
    await button("Recent chats").click();
    await button("What can you do?").click();
    await button("Ask again").first().waitFor();
    assert.equal(await page.getByText("Sample Rank").count(),0);
    assert.equal(await page.getByText("Example Administrator").count(),0);
    assert.equal(reads,3);assert.equal(modelCalls,1);
    assert.deepEqual(errors,[]);
    await page.close();
  }
  console.log("Assistant tools passed on desktop and phone at "+origin+"/assistant");
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
