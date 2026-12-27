// Standalone tests and diagnostics use Pi's own jiti and the same peers as the TUI.
import { fileURLToPath, pathToFileURL } from "node:url";
import { PIPKG } from "./pi-package.mjs";

const { createJiti } = await import(pathToFileURL(`${PIPKG}/node_modules/jiti/lib/jiti.mjs`));
export const jiti = createJiti(import.meta.url, {
  alias: {
    "@earendil-works/pi-coding-agent": `${PIPKG}/dist/index.js`,
    "@earendil-works/pi-ai": `${PIPKG}/node_modules/@earendil-works/pi-ai/dist/compat.js`,
    "@earendil-works/pi-tui": `${PIPKG}/node_modules/@earendil-works/pi-tui/dist/index.js`,
  },
});

export const mod = await jiti.import(fileURLToPath(new URL("../file-injector.ts", import.meta.url)));
