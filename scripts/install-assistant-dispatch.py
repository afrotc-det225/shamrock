"""Install the reviewed SHAMROCK timer from a clean, committed macOS checkout."""
import os
import plistlib
import shutil
import subprocess
from pathlib import Path

os.umask(0o077)
source = Path(__file__).resolve().parents[1]
root = Path.home() / "Library/Application Support/SHAMROCK/assistant"
label = "org.afrotc.shamrock-assistant"
domain = "gui/" + str(os.getuid())
plist = Path.home() / "Library/LaunchAgents" / (label + ".plist")
if subprocess.check_output(["git", "status", "--porcelain"], cwd=source):
    raise SystemExit("Install from a clean, reviewed release.")
for name in ["ASSISTANT_WAKE_KEY", "ASSISTANT_GOOGLE_KEY", "google.json"]:
    file = root / name
    if not file.is_file() or file.stat().st_mode & 0o077:
        raise SystemExit("Configure private dispatcher files before installation.")
if root.stat().st_mode & 0o077:
    raise SystemExit("Restrict access to the dispatcher directory.")
if subprocess.run(["launchctl", "print", domain + "/" + label], capture_output=True).returncode == 0:
    raise SystemExit("Stop the existing timer between jobs before updating.")
for name in ["scripts/assistant-dispatch.mjs", "scripts/assistant-google.mjs",
             "scripts/assistant-website-build.mjs", "apps/admin/hosted/maintenance.mjs",
             "package.json", "package-lock.json"]:
    target = root / name
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source / name, target)
subprocess.run(["npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund"], cwd=root, check=True)
subprocess.run(["/opt/homebrew/bin/node", "--input-type=module", "-e", """
import {verifyBaseline} from "./scripts/assistant-google.mjs";
try{await verifyBaseline(process.cwd(),process.argv[1]);}
catch{console.error("Unable to match the dedicated production adapter.");process.exitCode=1;}
""", str(source)], cwd=root, check=True)
plist.parent.mkdir(exist_ok=True)
plist.write_bytes(plistlib.dumps(dict(
    Label=label, RunAtLoad=True, StartInterval=30, WorkingDirectory=str(root),
    EnvironmentVariables={"PATH": "/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"},
    ProgramArguments=["/opt/homebrew/bin/node", str(root / "scripts/assistant-dispatch.mjs")],
    StandardOutPath=str(root / "activity.log"), StandardErrorPath=str(root / "errors.log"),
)))
subprocess.run(["launchctl", "bootstrap", domain, str(plist)], check=True)
