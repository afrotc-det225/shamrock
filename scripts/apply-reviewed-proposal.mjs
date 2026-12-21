import {execFileSync} from "node:child_process";
import {lstatSync,readFileSync,realpathSync,writeFileSync} from "node:fs";
import {dirname,resolve} from "node:path";
import {applyEdits,areaFor,reviewedPath} from "../apps/admin/hosted/maintenance.mjs";

const job=JSON.parse(readFileSync(0,"utf8"));
const edits=job.edits ?? [job];
if(!Array.isArray(edits) || edits.length>24)throw Error("Invalid patch");
const files={};
for(const {path} of edits){
  if(!reviewedPath(path) || realpathSync(dirname(path))!==resolve(dirname(path)))throw Error("Invalid source selection");
  const stat=lstatSync(path,{throwIfNoEntry:false});
  if(stat && !stat.isFile())throw Error("Expected regular source file");
  if(stat)files[areaFor(path)]=readFileSync(path,"utf8");
}
const outputs=applyEdits(edits,files);
for(const [path,content] of outputs){
  const create=!Object.hasOwn(files,areaFor(path));
  writeFileSync(path,content,{flag:create?"wx":"w"});
  // The separate runner commits tracked updates only. Include new files in
  // its disposable checkout, never in an operator's checkout by default.
  if(create && process.env.GITHUB_ACTIONS==="true")execFileSync("git",["add","--",path]);
}
