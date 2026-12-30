import {Miniflare,Log,LogLevel} from "miniflare";
import {createHash} from "node:crypto";
import {readMigrationSources,splitMigrationSql} from "../../../scripts/lib/v3-migrations.mjs";
import {feedback} from "../hosted/feedback.mjs";

export const assignment={eventId:"llab",version:1,eventVersion:1};
export const opportunity={"3.5":{BC:"planned",BCL:"yes",ICL:"no"},"3.1":{BCL:"planned"}};
export const row={personId:"cadet",objectives:["3.5"],comment:"Your briefing gave the team a clear goal."};

export async function fixture(environment="local") {
  const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("fixture")}}',
    d1Databases:{DB:"feedback-test"},compatibilityDate:"2026-07-01",log:new Log(LogLevel.NONE)});
  const db=await mf.getD1Database("DB");
  const {users,execute}=await seedFeedback(db,environment);
  return service(mf,db,users,execute,environment);
}
export async function seedFeedback(db,environment="local") {
  const sources=await readMigrationSources(new URL("../../../database/migrations/",import.meta.url));
  await db.batch(sources.flatMap(source=>splitMigrationSql(source.sql)).map(sql=>db.prepare(
    environment==="production" ? sql.replace(/'local',\s*'staging'/,"'local', 'staging', 'production'")
      .replace("'form', 'sheet', 'test'", "'form', 'sheet', 'test', 'web'") : sql)));
  const execute=sql=>db.prepare(sql).run();
  await db.batch([

    "INSERT INTO organizational_units VALUES('alpha','Alpha',1),('bravo','Bravo',1)",
    "INSERT INTO terms VALUES('spring','Spring 2027',1,1),('fall','Fall 2027',2,0)",
    "INSERT INTO adapter_sources VALUES('test','admin-staging-web',1)",
    "INSERT INTO command_registry VALUES('binding','admin')",
    "INSERT INTO events VALUES('llab','Air Operations Center',1)",
  ].map(sql=>db.prepare(sql)));
  await db.prepare("INSERT INTO system_control VALUES(1,?,1,1)").bind(environment).run();
  const users={};
  for (const [id,flight,first,last,year,role="Cadet"] of [
    ["planner","bravo","Dana","Planner","AS400"],["ogv","bravo","Alex","Example","AS400"],["eval","bravo","Sam","Sample","AS300"],
    ["cadet","alpha","Jamie","Reed","AS200"],["other","bravo","Riley","Lake","AS100"],
    ["deputy","alpha","Jordan","Lake","AS300","Deputy Flight Commander"],
    ["commander","alpha","Taylor","Morgan","AS400","Flight Commander"],
  ]) {
    const email=id+"@example.invalid";
    await db.batch([
      db.prepare("INSERT INTO people VALUES(?,?)").bind(id,first),
      db.prepare("INSERT INTO principals VALUES(?,?,1)").bind(id,id),
      db.prepare("INSERT INTO memberships VALUES(?,?,1)").bind(id,flight),
      db.prepare("INSERT INTO principal_accounts VALUES(?,?,'authenticated-confirmation','binding')").bind(id,email),
      db.prepare(`INSERT INTO directory_profiles VALUES(?,1,?,?,?,?,'',?,'',?,'','','','','','','','','','Active 3/4','','2026-12-01')`)
        .bind(id,flight,last,first,year,role,email),
    ]);
    users[id]={profile:{version:1,personId:id,flightId:flight,firstName:first,lastName:last,role,email},flightCommander:role.includes("Commander"),
      linked:true,writable:true,registration:false,feedback:true,flights:[{flightId:"alpha",label:"Alpha"},{flightId:"bravo",label:"Bravo"}]};
  }
  await execute("INSERT INTO event_details VALUES('llab',1,'spring','llab',22,1,'LLAB','ALL','active','2027-02-16T13:00:00Z',NULL,'','','2026-12-01','ogv','2026-12-01')");
  return {users,execute};
}
export async function seedOgvSwitch(db,execute) {
  const command={operation:"transition.accept",commandId:"binding"};
  await db.prepare("INSERT INTO admin_commands VALUES('binding',?,'other','transition.accept','switch','test','[]','web','shamrock-web','binding',1,'now','{}')")
    .bind(createHash("sha256").update(JSON.stringify(command)).digest("hex")).run();
  await execute("INSERT INTO term_transitions VALUES('switch','fall','spring','semester',2,'publishing','{}','plan','{}','snapshot',1,1,'binding','binding','now','now')");
  await execute("UPDATE directory_profiles SET role='Chief of Operations Group Evaluations' WHERE person_id='ogv'");
  await execute("UPDATE directory_profiles SET role='Deputy of Operations Group Evaluations' WHERE person_id='deputy'");
  await execute("INSERT INTO transition_people_history SELECT 'switch',person_id,0,1,'{}',json_object('role',role) FROM directory_profiles");
  return command;
}

async function service(mf,db,users,execute,environment) {
  const env={DB:db,ENVIRONMENT:environment,GENERATION:"1",OGV_PERSON_IDS:"ogv",LLAB_PLANNER_PERSON_IDS:"planner",OGV_TERM_ID:"spring",
    OGV_DRIVE_ACCOUNT:"archive@example.invalid",OGV_DRIVE_CLIENT_ID:"fixture",OGV_DRIVE_CLIENT_SECRET:"fixture",
    OGV_DRIVE_REFRESH_TOKEN:"fixture",ASSISTANT_KEY:"fixture",PANEL_DB:{reserveAssistant:async()=>({at:1,prior:0}),
      feedbackDraftKeys:async scopes=>scopes.map(scope=>createHash("sha256").update("fictional-"+scope).digest("base64"))}};
  await execute("INSERT INTO feedback_archive_settings VALUES('spring',1,'ogv','2027-01-01','fictional-folder',1)");
  const provider={restricted:true,scans:0,uploads:0};
  const send=async(url,options)=>{
    if (url.endsWith("/responses")) {
      provider.scans++;
      const input=JSON.parse(options.body);
      if (input.model!=="gpt-5.4-2026-03-05" || input.store!==false || /Reed|Jamie|Alpha|Bravo/.test(input.instructions) ||
          input.input.length!==1 || input.input[0].content.length!==1 ||
          !input.input[0].content[0].image_url.startsWith("data:image/jpeg;base64,") ||
          !input.text.format.schema.properties.rows.items.required.includes("flight")) throw Error();
      return Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",
        text:JSON.stringify({rows:[{name:"J. Reed",flight:"Alpha",comment:"Clear brief",objectives:["3.5","8.2"],uncertain:false},
          {name:"Lake",flight:"",comment:"Ask for input",objectives:["3.1"],uncertain:true}]})}]}]});
    }
    if (url.endsWith("/token")) return Response.json({access_token:"fixture"});
    if (url.includes("/about?")) return Response.json({user:{emailAddress:provider.account || env.OGV_DRIVE_ACCOUNT}});
    if (url.includes("/permissions?")) return Response.json({permissions:[{type:"user",role:"owner",emailAddress:env.OGV_DRIVE_ACCOUNT},
      {type:provider.public ? "anyone" : "user",role:provider.role || "reader",
       permissionDetails:[{inherited:!!provider.inherited}],emailAddress:provider.reader || "ogv@example.invalid"}]});
    if (url.includes("generateIds")) return Response.json({ids:[crypto.randomUUID()]});
    if (url.includes("inheritedPermissionsDisabled")) return Response.json({mimeType:"application/vnd.google-apps.folder",
      driveId:provider.drive,ownedByMe:!provider.foreign,inheritedPermissionsDisabled:provider.restricted,capabilities:{canAddChildren:true}});
    if (options.method==="POST") return new Response(null,{headers:{location:"https://www.googleapis.com/upload/drive/fixture"}});
    if (options.method==="PUT") {
      provider.uploads++;
      provider.digest=createHash("sha256").update(options.body).digest("hex");
      return new Response(null);
    }
    return Response.json({parents:["fictional-folder"],sha256Checksum:provider.digest});
  };
  const call=(id,body,bytes)=>feedback(env,id,users[id],body && {termId:"spring",personIdForSession:id,...body},bytes,send);
  const assign=(evaluators=["eval"],version=0)=>call("ogv",{kind:"staffing",...assignment,version,evaluators});
  return {call,assign,env,users,execute,provider,send,dispose:()=>mf.dispose()};
}

// Exercise a semester wide enough to scroll on both desktop and phone.
export async function addSemester(f) {
  const db=f.env.DB;
  const weeks=[17,18,19,20,21,23,24,26,28,30,31,32];
  await db.batch([
    db.prepare("UPDATE event_details SET display_order=22 WHERE event_id='llab'"),
    ...weeks.flatMap(w=>{
      const id="lab-"+w;
      const date=new Date(Date.UTC(2027,1,16+7*(w-22),13)).toISOString();
      return [
        db.prepare("INSERT INTO events VALUES(?,?,1)").bind(id,"Leadership Laboratory "+w),
        db.prepare("INSERT INTO event_details SELECT ?,1,term_id,event_type,?,?,column_label,expected_group,status,?,end_at,location,notes,created_at,created_by,updated_at FROM event_details WHERE event_id='llab'")
          .bind(id,w,w,date),
      ];
    }),
  ]);
}
