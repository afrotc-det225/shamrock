// A local timer only receives booleans. It never accepts command arguments,
// a ref, workflow inputs or a repository from the network.
import {execFileSync} from "node:child_process";
import {existsSync,readFileSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";

const targets={
  repository:["workflow","run","assistant.yml","--ref","main","--repo","afrotc-det225/shamrock"],
  website:["workflow","run","publish.yml","--ref","main","--repo","afrotc-det225/shamrock-staging-runner","-f","verify_only=false"],
};
export async function dispatch(pending,last,now,wake,google){
  const changes={};
  for(const [key,args] of Object.entries(targets)){
    if(pending?.[key]!==true || (last[key] && now-last[key]<90000))continue;
    await wake(args);
    changes[key]=now;
  }
  if(pending?.google===true)await google();
  return changes;
}
export function control(root,name){
  const key=readFileSync(join(root,name),"utf8").trim();
  if(!/^[a-f0-9]{64}$/.test(key))throw Error("Missing publisher key");
  return async(action,body={})=>{
    const response=await fetch("https://shamrock.det225.workers.dev/api/website-publisher/"+action,{
      redirect:"error",signal:AbortSignal.timeout(20000),method:"POST",body:JSON.stringify(body),
      headers:{authorization:"Bearer "+key,"content-type":"application/json"}});
    if(!response.ok)throw Error("Unable to verify pending work");
    return response.json();
  };
}

async function run(){
  const root=resolve(import.meta.dirname,".."),file=join(root,"last.json");
  const last=existsSync(file)?JSON.parse(readFileSync(file)): {};
  const pending=await control(root,"ASSISTANT_WAKE_KEY")("pending");
  const changes=await dispatch(pending,last,Date.now(),
    args=>execFileSync("/opt/homebrew/bin/gh",args,{cwd:root,stdio:"ignore",timeout:30000,env:{
      PATH:process.env.PATH,HOME:process.env.HOME,GH_PROMPT_DISABLED:"1",GH_NO_UPDATE_NOTIFIER:"1"}}),
    async()=>{const {publishGoogle}=await import("./assistant-google.mjs");await publishGoogle(root);});
  if(Object.keys(changes).length)writeFileSync(file,JSON.stringify({...last,...changes}),{mode:0o600});
  if(Object.keys(changes).length || pending.google===true)
    console.log(new Date().toISOString(),"Processed",...Object.keys(changes),pending.google?"Google":"");
}
if(import.meta.main){
  process.umask(0o077);
  run().catch(()=>{console.error(new Date().toISOString(),"Assistant queue check or dispatch failed.");process.exitCode=1;});
}
