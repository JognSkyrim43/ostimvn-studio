#!/usr/bin/env node
// The licence texts of every crate the Studio app's Windows exe is built from (Tauri, axum, tokio, ...), for the
// release archive: the permissive licences ask for their notices to travel with the binary.
//   node tools/studio-app-licenses.js <out.txt>
// Reads `cargo metadata` for app/src-tauri (the Windows target) and each crate's own LICENSE / COPYING /
// NOTICE files from the cargo registry. Crates that ship none get their SPDX expression only.
"use strict";
const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");

const out = process.argv[2];
if (!out) { console.error("usage: node tools/studio-app-licenses.js <out.txt>"); process.exit(2); }
const app = path.join(__dirname, "..", "app", "src-tauri");
const meta = JSON.parse(execFileSync("cargo", ["metadata", "--format-version", "1", "--locked", "--filter-platform", "x86_64-pc-windows-msvc"],
  { cwd: app, maxBuffer: 1 << 28 }).toString("utf8"));
const used = new Set(meta.resolve.nodes.map((n) => n.id));
const crates = meta.packages.filter((p) => used.has(p.id) && p.source).sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
const parts = [
  "OStim VN Studio (OStimVNStudio.exe) is GPL-3.0-or-later; its source is the OStim VN repository (studio-app/,",
  "tools/osv-anim/). It is built from the third-party Rust crates below, each under its own licence.",
  "",
];
const seen = new Map();
for (const p of crates) {
  const dir = path.dirname(p.manifest_path);
  const files = fs.readdirSync(dir).filter((f) => /^(licen[cs]e|copying|notice)/i.test(f) && fs.statSync(path.join(dir, f)).isFile()).sort();
  parts.push("=".repeat(100), `${p.name} ${p.version}: ${p.license || p.license_file || "see the crate"}${p.repository ? "  " + p.repository : ""}`);
  for (const f of files) {
    const text = fs.readFileSync(path.join(dir, f), "utf8").replace(/\r\n/g, "\n").trim();
    // the same licence text (Apache-2.0 is long and in most crates) is printed once and referred to after
    const key = text.replace(/\s+/g, " ");
    if (seen.has(key)) { parts.push(`--- ${f}: the same text as ${seen.get(key)}`); continue; }
    seen.set(key, `${p.name} ${p.version} ${f}`);
    parts.push(`--- ${f}`, text);
  }
  parts.push("");
}
fs.writeFileSync(out, parts.join("\r\n").replace(/\n/g, "\r\n").replace(/\r\r\n/g, "\r\n"));
console.log(`${crates.length} crates -> ${out}`);
