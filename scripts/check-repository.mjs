// Run on the Git index so ignored files added with git add -f also fail CI.
import {execFileSync} from "node:child_process";
import {existsSync, readFileSync} from "node:fs";
import {resolve, dirname} from "node:path";

const tracked = execFileSync("git", ["ls-files", "-z"], {encoding:"utf8"}).split("\0").filter(Boolean);
const local = /(?:^|\/)(?:\.build|\.wrangler|\.mf|\.claude|\.vscode|node_modules|dist|data|playwright-report|test-results)(?:\/|$)|(?:^|\/)(?:\.env(?:\..*)?|\.clasp.*|\.dev\.vars.*|\.DS_Store)$|\.private\.|\.(?:pem|key|p12|log|sqlite|db|code-workspace)$/i;
const credential = /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\b(?:github_pat_|gh[pousr]_|cfat_|sk-proj-|AIza|GOCSPX-|ya29\.)[A-Za-z0-9_.-]{22,}|(?:drive|docs)\.google\.com\/[^\s"'<>]*?[\/=][\w-]{24,}/;
const fail = (path, problem) => {
  console.error(path + " " + problem);
  process.exitCode = 1;
};

for (const path of tracked) {
  if (local.test(path)) fail(path, "contains local state or generated output");
  const bytes = readFileSync(path);
  if (bytes.includes(0)) continue;
  const source = bytes.toString();
  if (credential.test(source)) fail(path, "may contain a credential or Google resource ID");
  if (!path.endsWith(".md")) continue;
  for (const [, target] of source.matchAll(/\]\(([^)\s]+)\)/g)) {
    const relative = target.split("#")[0];
    if (!relative || relative.includes(":") || relative.startsWith("/")) continue;
    if (!existsSync(resolve(dirname(path), decodeURIComponent(relative)))) fail(path, "has a broken relative link");
  }
}
