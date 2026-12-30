// Called from a pinned publisher checkout. Candidate code runs on a different
// runner without credentials. The publisher reads only the verified artifacts.
import assert from "node:assert/strict";
import {appendFileSync} from "node:fs";
import {readBuild} from "./assistant-website-build.mjs";
import {publicChallenges, publishWebsite, verifyWebsite} from "./publish-assistant-website.mjs";

const repo = "afrotc-det225/shamrock";
const sha = /^[a-f0-9]{40}$/;
const request = {redirect:"error", cache:"no-store"};

async function github(path){
  const response = await fetch("https://api.github.com/repos/"+repo+path, {
    ...request, signal:AbortSignal.timeout(15000),
    headers:{authorization:"Bearer "+process.env.GH_TOKEN}
  });
  if (!response.ok) throw Error("GitHub read failed ("+response.status+")");
  return response.json();
}

export async function checkedMain(read = github){
  const branch = await read("/branches/main");
  const head = branch.commit.sha;
  assert.ok(branch.protected && sha.test(head), "Expected protected main");
  const {workflow_runs:runs} = await read("/actions/workflows/checks.yml/runs?event=push&branch=main&head_sha="+head);
  const run = runs.find(item => item.head_sha === head && item.head_branch === "main" &&
    item.event === "push" && item.head_repository?.full_name === repo && item.path === ".github/workflows/checks.yml");
  if (!run || run.conclusion !== "success") return null;
  const {jobs} = await read("/actions/runs/"+run.id+"/jobs");
  if (!jobs.some(job => job.name === "Build and test" && job.conclusion === "success" && job.head_sha === head)) return null;
  const pulls = await read("/commits/"+head+"/pulls");
  assert.ok(pulls.some(pr => pr.merged_at && pr.base.repo.full_name === repo &&
    pr.base.ref === "main" && pr.merge_commit_sha === head), "Expected a merged main pull request");
  return head;
}

function cloudflare(){
  const {WEBSITE_ACCOUNT:account, WEBSITE_TOKEN:token} = process.env;
  assert.ok(token && /^[a-f0-9]{32}$/.test(account));
  return async (path, body, auth = token) => {
    const headers = {authorization:"Bearer "+auth};
    if (body && !(body instanceof FormData)){
      body = JSON.stringify(body);
      headers["content-type"] = "application/json";
    }
    const response = await fetch("https://api.cloudflare.com/client/v4/accounts/"+account+"/workers"+path, {
      ...request, signal:AbortSignal.timeout(60000), headers, method:body ? "POST" : "GET", body
    });
    const result = await response.json();
    if (!response.ok || !result.success) throw Object.assign(Error("Cloudflare request failed"), {status:response.status});
    return result.result;
  };
}

export async function eligible(api, head, read = github){
  assert.match(head, sha);
  const [{versions}] = (await api("/scripts/shamrock/deployments")).deployments;
  assert.ok(versions.length === 1 && versions[0].percentage === 100, "Another rollout is active");
  const current = await api("/scripts/shamrock/versions/"+versions[0].version_id);
  const base = current.annotations["workers/commit_sha"];
  assert.match(base, sha);
  if (base === head) return false;
  const recent = (await api("/scripts/shamrock/versions")).items;
  // Do not undo a rollback or promote a previous failed upload on a timer.
  assert.equal(recent[0].id, current.id, "Review the last upload or rollback before releasing");
  const comparison = await read("/compare/"+base+"..."+head);
  assert.equal(comparison.status, "ahead", "Live source must be an ancestor of main");
  return true;
}

async function run(){
  const {GITHUB_REPOSITORY, GITHUB_REF, GITHUB_OUTPUT, SHAMROCK_PRODUCTION_DATABASE_ID:database} = process.env;
  assert.equal(GITHUB_REPOSITORY, repo+"-staging-runner");
  assert.equal(GITHUB_REF, "refs/heads/main");
  const api = cloudflare();
  const head = await checkedMain();
  if (process.argv[2] === "plan"){
    if (head && await eligible(api,head)) appendFileSync(GITHUB_OUTPUT, "revision="+head+"\n");
    else console.log("No new checked main revision.");
    return;
  }
  assert.equal(process.argv[2], "release");
  assert.ok(head && head === process.env.REVISION && await eligible(api,head));
  const candidate = readBuild("candidate",head);
  const challenges = await publicChallenges();
  const verify = (assets,send,version) => verifyWebsite(assets,send,version,{challenges, report:console.log});
  let release;
  await publishWebsite({
    api, database, verify, report:console.log, label:"SHAMROCK main",
    preflight:async () => (await checkedMain()) === head,
    build:() => candidate, receipt:value => {release=value;}
  });
  // Record release metadata only after both addresses and 100% traffic pass.
  assert.match(release.version,/^[a-f0-9-]{36}$/);
  appendFileSync(GITHUB_OUTPUT,"receipt="+head+" "+release.tag+" "+release.version+"\n");
  console.log("Confirmed",head,release.tag,release.version);
}

if (import.meta.main) run().catch(error => {
  console.error("Release stopped.", error.status ?? error.code ?? "Check the current deployment and release gates.");
  process.exitCode = 1;
});
