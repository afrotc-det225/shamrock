// This program runs from a fixed installation. It bundles reviewed TypeScript
// as data. It never evaluates the branch or invokes its build scripts locally.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {readFileSync,writeFileSync,realpathSync,mkdtempSync,rmSync,renameSync,mkdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createRequire} from "node:module";
import {isDeepStrictEqual} from "node:util";
import {hash,verifyTree} from "./assistant-website-build.mjs";
import {control} from "./assistant-dispatch.mjs";

const signature=files=>files.map(({name,type,source})=>[name,type,hash(name==="appsscript"?
  JSON.stringify(JSON.parse(source)):source)]).sort();
const same=(a,b)=>isDeepStrictEqual(signature(a),signature(b));
export async function replaceAdapter({get,put,preflight},before,after){
  const fixed=files=>files.filter(f=>f.name!=="ProductionForms");
  assert.ok(same(fixed(before),fixed(after)) && !same(before,after));
  assert.ok(await preflight());
  const current=await get();
  if(same(current,after))return;
  assert.ok(same(current,before),"The deployed Google project has changed");
  const update=current.map(({name,type,source})=>({name,type,
    source:name==="ProductionForms"?after.find(f=>f.name===name).source:source}));
  assert.ok(same(update,after));
  await put(update);
  assert.ok(same(await get(),after),"Google did not confirm the adapter");
}
export async function adapterFiles(root){
  root=realpathSync(root);
  const {build}=await import("esbuild");
  const result=await build({
    absWorkingDir:root,entryPoints:["apps/google-adapter/production/forms-entry.ts"],
    define:{__DASHBOARD_MARK_PNG__:JSON.stringify(readFileSync(join(root,"assets/brand/shamrock.png")).toString("base64"))},
    bundle:true,write:false,format:"iife",globalName:"SHAMROCKProduction",platform:"browser",target:"es2019",
    sourcemap:false,legalComments:"none",logLevel:"silent",
    plugins:[{name:"project-files",setup(builder){
      builder.onLoad({filter:/.*/},({path})=>{
        if(!path.startsWith(root+"/apps/google-adapter/") && !path.startsWith(root+"/packages/domain/"))
          throw Error("Source outside the Google build");
        return {contents:readFileSync(path),loader:"ts"};
      });
    }}],
  });
  return [
    {name:"appsscript",type:"JSON",source:readFileSync(join(root,"apps/google-adapter/appsscript.staging.json"),"utf8")},
    {name:"Cutover",type:"SERVER_JS",source:readFileSync(join(root,"apps/google-adapter/production/Cutover.gs"),"utf8")},
    {name:"ProductionForms",type:"SERVER_JS",source:result.outputFiles[0].text},
  ];
}

async function client(root){
  const {scriptId,email,project}=JSON.parse(readFileSync(join(root,"google.json")));
  const {google}=createRequire("/opt/homebrew/lib/node_modules/@google/clasp/package.json")("googleapis");
  const {initAuth}=await import("/opt/homebrew/lib/node_modules/@google/clasp/build/src/auth/auth.js");
  const {credentials:auth}=await initAuth({userKey:"shamrock"});
  const check=new google.auth.OAuth2();
  check.setCredentials({access_token:execFileSync("/opt/homebrew/bin/gcloud",["auth","print-access-token","--account="+email],
    {stdio:["ignore","pipe","pipe"],timeout:40000,encoding:"utf8"}).trim()});
  const drive=google.drive({version:"v3",auth:check,headers:{"X-Goog-User-Project":project}});
  const file=(await drive.files.get({fileId:scriptId,fields:"id,trashed,owners(emailAddress),permissions(type,role,emailAddress)"})).data;
  assert.ok(file.id===scriptId && !file.trashed && file.owners.length===1 && file.owners[0].emailAddress===email &&
    file.permissions.length===1 && file.permissions[0].emailAddress===email && file.permissions[0].role==="owner");
  const {projects}=google.script({version:"v1",auth});
  return {get:async()=>(await projects.getContent({scriptId})).data.files,
    put:files=>projects.updateContent({scriptId,requestBody:{files}})};
}

export const adapterPaths=["tsconfig.json","tsconfig.v3.json","apps/google-adapter","packages/domain","assets/brand/shamrock.png"];

export async function verifyBaseline(root,source){
  const {get}=await client(root);
  assert.ok(same(await get(),await adapterFiles(source)),"Baseline differs from the deployed Google project");
}
export async function publishGoogle(root){
  const send=control(root,"ASSISTANT_GOOGLE_KEY");
  const job=await send("googleClaim");
  if(!job)return;
  const {id,run,revision,patch}=job,lease={id,run};
  const cwd=mkdtempSync(join(tmpdir(),"shamrock-adapter-"));
  let passed=false;
  try{
    assert.ok(job.primary && job.target==="google" && /^[a-f0-9-]{36}$/.test(id));
    const exec=(cmd,args,input)=>execFileSync(cmd,args,{cwd,input,timeout:120000,stdio:["pipe","pipe","pipe"],
      env:{PATH:process.env.PATH,GIT_TERMINAL_PROMPT:"0",GIT_CONFIG_NOSYSTEM:"1",GIT_CONFIG_GLOBAL:"/dev/null"},
      maxBuffer:64*1024*1024});
    const git=(...args)=>exec("git",args);
    git("init","--bare","-q");
    git("fetch","--no-tags","https://github.com/afrotc-det225/shamrock.git","refs/heads/proposals/"+id);
    assert.equal(git("rev-parse","FETCH_HEAD").toString().trim(),revision);
    verifyTree(cwd,revision,patch,"google");
    const bundle=async ref=>{
      const dir=join(cwd,ref);
      mkdirSync(dir);
      const paths=adapterPaths;
      const tree=git("ls-tree","-r",ref,"--",...paths).toString().trim().split("\n");
      assert.ok(tree.every(line=>/^100(?:644|755) blob /.test(line)));
      exec("tar",["-xf","-","-C",dir],git("archive","--format=tar",ref,...paths));
      return adapterFiles(dir);
    };
    const before=await bundle(patch.commit),after=await bundle(revision);
    const api=await client(root);
    await replaceAdapter({...api,preflight:()=>send("googlePreflight",lease)},before,after);
    const receipt=join(root,"adapter-release.json");
    writeFileSync(receipt+".new",JSON.stringify({commit:revision,files:signature(after),time:new Date().toISOString()}),{mode:0o600});
    renameSync(receipt+".new",receipt);
    passed=true;
  }finally{
    rmSync(cwd,{recursive:true,force:true});
    const result=await send("googleFinish",{...lease,passed,revision});
    assert.ok(passed && result?.state==="deploy_requested");
  }
}
