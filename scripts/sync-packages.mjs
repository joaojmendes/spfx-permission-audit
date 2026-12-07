// Rebuilds the shared packages and refreshes the copies installed in each app.
// Apps install the packages as copies (install-links=true) so React and Fluent
// resolve from the app; plain `npm install` doesn't refresh copies, so the
// installed folders are removed and reinstalled.
import { execSync } from "node:child_process";
import { rmSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const packages = ["audit-core", "audit-services", "audit-ui"];
const requestedApps = process.argv.slice(2);
const apps = requestedApps.length
  ? requestedApps
  : ["spfx-webpart", "spfx-copilot"];

const run = (command, cwd) => execSync(command, { cwd, stdio: "inherit" });

for (const name of packages) run("npm run build", resolve(root, "packages", name));

for (const app of apps) {
  const cwd = resolve(root, "apps", app);
  rmSync(resolve(cwd, "node_modules/@spfx-permission-audit"), {
    recursive: true,
    force: true,
  });
  run("npm install --no-audit --no-fund", cwd);
}
