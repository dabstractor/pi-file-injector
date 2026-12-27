import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// nvm's active npm prefix may differ from the one used to install Pi.
const roots = new Set();
try {
  roots.add(execSync("npm root -g", { encoding: "utf8" }).trim());
} catch {
  // Direct `node` invocations can still use a user-local install without npm.
}
roots.add(join(homedir(), ".local", "lib", "node_modules"));

const candidates = [...roots].map(root => join(root, "@earendil-works/pi-coding-agent"));
export const PIPKG = candidates.find(dir => existsSync(join(dir, "dist/index.js")));
if (!PIPKG) {
  throw new Error(`Pi not found. Install @earendil-works/pi-coding-agent globally. Checked: ${candidates.join(", ")}`);
}
