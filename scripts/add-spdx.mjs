// Adds the SPDX license header to every Rust/TypeScript source file we
// wrote (src-tauri/src/**/*.rs, src/**/*.ts(x)). Idempotent: re-running
// never duplicates the header. Usage: node scripts/add-spdx.mjs
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HEADER = "// SPDX-License-Identifier: AGPL-3.0-only";
const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(full)));
    else if (entry.isFile()) files.push(full);
  }
  return files;
}

const targets = [
  ...(await walk(join(repoRoot, "src-tauri", "src"))).filter((f) => extname(f) === ".rs"),
  ...(await walk(join(repoRoot, "src"))).filter((f) => [".ts", ".tsx"].includes(extname(f))),
];

let changed = 0;
for (const file of targets) {
  const content = await readFile(file, "utf8");
  const firstLine = content.split(/\r?\n/, 1)[0].trim();
  if (firstLine === HEADER) continue;
  await writeFile(file, `${HEADER}\n${content}`, "utf8");
  changed += 1;
}

console.log(`SPDX headers: ${changed} file(s) updated, ${targets.length} scanned.`);
