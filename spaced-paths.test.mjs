// Paths with spaces: parsing (prompt + markdown), not-found warnings, and #@ tab completion.
import { mod, jiti } from "./scripts/load-extension.mjs";
import { execFileSync } from "node:child_process";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "spaced-"));
const mk = (rel, body = rel) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), body);
};
mk("my file.txt", "one\ntwo\nthree\n");
mk("plain.txt");
mk("copy (1)");
mk("it's here.txt");
mk("my dir/in ner.txt");
mk("see #example.com/a b.txt");
mk("docs/sub page.md");
mk("docs/other.md");
mk("docs/index.md", 'A #@"sub page.md" B #@other\\ gone.md C @\'sub page.md\' D `#@"no such.md"`');
mk("docs/bare.md", '@"sub page" and @"not a file"');

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; console.log(`  ✗ ${name}\n      → ${e.message}`); }
}
async function run(prompt, bareAt = false) {
  const notes = [];
  const r = await mod.injectFiles(prompt, [], { cwd: root, hasUI: true, ui: { notify: (m) => notes.push(m) } }, bareAt);
  assert.equal(r.text, prompt);
  return { files: r.details.map((d) => path.relative(root, d.path) + (d.range ?? "")), notes };
}
const expectRun = async (prompt, files, notes = [], bareAt) =>
  assert.deepEqual(await run(prompt, bareAt), { files, notes }, prompt);

await test("quoted and escaped forms resolve", async () => {
  for (const t of ['#@"my file.txt"', "#@'my file.txt'", "#@my\\ file.txt", '(see #@"my file.txt").', "#@my\\ file.txt, ok",
    `#@"${root}/my file.txt"`]) await expectRun(t, ["my file.txt"]);
  await expectRun("#@it\\'s\\ here.txt", ["it's here.txt"]);
  await expectRun('#@"it\'s here.txt"', ["it's here.txt"]);
  await expectRun('#@"plain.txt" and #@my\\ dir/in\\ ner.txt', ["plain.txt", "my dir/in ner.txt"]);
});
await test("trailing punctuation that belongs to the name is kept", async () => {
  for (const t of ['#@"copy (1)"', "#@copy\\ (1)", "#@copy\\ \\(1\\)", "#@copy\\ \\(1\\)."]) await expectRun(t, ["copy (1)"]);
});
await test("line ranges", async () => {
  await expectRun('#@"my file.txt":2-3', ["my file.txt:2-3"]);
  await expectRun("#@'my file.txt':2.", ["my file.txt:2"]);
  await expectRun("#@my\\ file.txt:2", ["my file.txt:2"]);
  await expectRun('#@"my file.txt":3-2', [], ["#@my file.txt:3-2 — not injected (range must be :N or :N-M, M ≥ N ≥ 1)"]);
});
await test("missing: quoted/escaped warn once, plain stays silent", async () => {
  await expectRun('#@"no such.txt" #@"no such.txt"', [], ['#@"no such.txt" — not injected (file not found)']);
  await expectRun("#@no\\ such.txt", [], ["#@no\\ such.txt — not injected (file not found)"]);
  await expectRun('#@nope.txt #@my file.txt #@"unclosed', []);
});
await test("a #url inside a quoted path is never fetched", async () => {
  const real = globalThis.fetch; let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error("no"); };
  try { await expectRun('#@"see #example.com/a b.txt"', ["see #example.com/a b.txt"]); } finally { globalThis.fetch = real; }
  assert.equal(calls, 0);
});
await test("markdown imports", async () => {
  await expectRun("#@docs/index.md", ["docs/index.md", "docs/sub page.md"], ["#@other\\ gone.md — not injected (file not found)"]);
  await expectRun("#@docs/bare.md", ["docs/bare.md", "docs/sub page.md"], [], true); // bare @ never warns
});

// ── tab completion, through pi's real provider ──
const { CombinedAutocompleteProvider } = await jiti.import("@earendil-works/pi-tui");
let fd = null;
for (const c of ["fd", "fdfind"]) { try { execFileSync(c, ["--version"]); fd = c; break; } catch { /* not installed */ } }
let provider;
mod.default({ registerMessageRenderer() {}, on: (ev, cb) => {
  if (ev === "session_start") Promise.resolve(cb({}, { cwd: root, isProjectTrusted: () => false, ui: {
    addAutocompleteProvider: (wrap) => { provider = wrap(new CombinedAutocompleteProvider([], root, fd)); } } })).catch(() => {});
} });
// `|` marks the cursor.
const split = (s) => { const col = s.indexOf("|"); return [s.replace("|", ""), col]; };
const apply = (input, value, prefix) => {
  const [line, col] = split(input);
  const r = provider.applyCompletion([line], 0, col, { value, label: value }, prefix);
  return r.lines[0].slice(0, r.cursorCol) + "|" + r.lines[0].slice(r.cursorCol);
};
await test("applying a completion", () => {
  assert.equal(apply('a #@"my f|" b', '#@"my file.txt"', '#@"my f'), 'a #@"my file.txt"| b');
  assert.equal(apply("a #@'my f|' b", "#@'my file.txt'", "#@'my f"), "a #@'my file.txt'| b");
  assert.equal(apply('#@"my|', '#@"my dir/"', '#@"my'), '#@"my dir/|"');
  assert.equal(apply("#@my|", '#@"my file.txt"', "#@m"), '#@"my file.txt"|'); // menu from before the last keystroke
  assert.equal(apply('#@"my file.txt" x|', '#@"my file.txt"', '#@"my'), '#@"my file.txt" x|'); // already past it
});
const complete = async (input, want) => {
  const [line, col] = split(input);
  const s = await provider.getSuggestions([line], 0, col, { signal: new AbortController().signal, force: true });
  const item = s?.items.find((i) => i.value.includes(want));
  assert.ok(item, `${input}: no ${want} in ${JSON.stringify(s?.items.map((i) => i.value))}`);
  const r = provider.applyCompletion([line], 0, col, item, s.prefix);
  return r.lines[0].slice(0, r.cursorCol) + "|" + r.lines[0].slice(r.cursorCol);
};
if (!fd) console.log("  - completion lookup skipped: fd is not installed");
else await test("completing end to end", async () => {
  assert.equal(await complete("a #@my|", "file"), 'a #@"my file.txt"|');
  assert.equal(await complete('a #@"my f|"', "file"), 'a #@"my file.txt"|');
  assert.equal(await complete("a #@'my f|", "file"), "a #@'my file.txt'|");
  assert.equal(await complete("a #@my\\ f|", "file"), "a #@my\\ file.txt|");
  assert.equal(await complete('a 5" disk #@"my f|', "file"), 'a 5" disk #@"my file.txt"|');
  assert.equal(await complete('#@"my d|', "dir/\""), '#@"my dir/|"');
  assert.equal(await complete('#@"my dir/|"', "ner"), '#@"my dir/in ner.txt"|');
  assert.equal(await complete("#@my\\ dir/|", "ner"), "#@my\\ dir/in\\ ner.txt|");
  assert.equal(await complete("#@copy\\ |", "copy"), "#@copy\\ \\(1\\)|");
});

fs.rmSync(root, { recursive: true, force: true });
console.log(`Result: ${passed} passed, ${failed} failed.`);
process.exit(failed ? 1 : 0);
