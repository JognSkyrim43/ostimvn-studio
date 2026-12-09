#!/usr/bin/env node
// Offline test of tools/portraits/portraits.js: no API calls. A drawn figure on magenta goes through init, prompt,
// base --dry-run and pack; the cut-out, pack.json and the framing check are verified. Both providers (OpenRouter,
// OpenAI) run against a mocked fetch: URL, headers, JSON / multipart body, the saved file, the cost log, no key leak.
// An image that is already transparent skips the magenta cut-out. The PNG encoder (adaptive filters, RGB, palette) and
// the resize round-trip through readPng.  node tools/portraits/test.js
"use strict";
const fs = require("fs");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");

const root = path.resolve(__dirname, "../..");
const work = path.join(root, "out", "test-portraits");
fs.rmSync(work, { recursive: true, force: true });
const conf = path.join(work, "config"); // stands in for ~/.config/ostimvn: the real key files and cost log stay untouched
fs.mkdirSync(conf, { recursive: true });
const cleanEnv = { ...process.env, OPENROUTER_API_KEY: "", OPENAI_API_KEY: "", OSV_IMAGE_PROVIDER: "", OSV_IMAGE_MODEL: "", OSV_CONFIG_DIR: conf };
for (const k of ["OSV_IMAGE_PROVIDER", "OSV_IMAGE_MODEL"]) delete process.env[k];
process.env.OSV_CONFIG_DIR = conf;
const P = require("./portraits.js");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL " + m); } };
const run = (...a) => execFileSync(process.execPath, [path.join(__dirname, "portraits.js"), ...a], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: cleanEnv });
const runErr = (env, ...a) => { const r = spawnSync(process.execPath, [path.join(__dirname, "portraits.js"), ...a], { cwd: root, encoding: "utf8", env: { ...cleanEnv, ...env } }); return { code: r.status, out: r.stdout + r.stderr }; };

// a figure: a head and a body that runs off the bottom edge, soft (blended) edges, on #FF00FF
function figure(w, h, skin) {
  const d = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const head = 1 - Math.hypot((x - w / 2) / (w * 0.12), (y - h * 0.22) / (h * 0.14));
    const body = 1 - Math.max(Math.abs(x - w / 2) / (w * 0.3), (h * 0.4 - y) / 6);
    const a = Math.max(0, Math.min(1, Math.max(head * 8, body * 40)));
    const o = (y * w + x) * 4;
    d[o] = Math.round(skin[0] * a + 255 * (1 - a)); d[o + 1] = Math.round(skin[1] * a); d[o + 2] = Math.round(skin[2] * a + 255 * (1 - a)); d[o + 3] = 255;
  }
  return { w, h, data: d };
}

const dir = path.join(work, "lydia");
run("init", "--char", dir, "--id", "Skyrim.esm|0A2C8E", "--name", "Lydia", "--race", "nord");
const cj = path.join(dir, "character.json");
const c = JSON.parse(fs.readFileSync(cj, "utf8"));
ok(c.folder === "lydia" && c.race === "nord", "init writes character.json");
let threw = false;
try { run("prompt", "--char", dir); } catch { threw = true; }
ok(threw, "prompt refuses TODO fields");
Object.assign(c, { look: "Late twenties, steady grey eyes, dark brown hair in a low braid.", outfit: "Steel plate armour over a brown tunic.", keep: "same face, same braid, same steel armour" });
fs.writeFileSync(cj, JSON.stringify(c, null, 2));
const bp = run("prompt", "--char", dir);
ok(/#FF00FF/.test(bp) && /viewer's left/.test(bp) && /tall strong build/.test(bp), "base prompt has backdrop, facing, race");
ok(/An adult Nord woman/.test(bp) && /Clothing: Steel plate armour/.test(bp) && !/modest/i.test(bp), "base prompt: adult, the outfit as written, no added clothing limits");
ok(/Edit the attached image/.test(run("prompt", "--char", dir, "--emotion", "shy")), "edit prompt");
const dry = run("base", "--char", dir, "--dry-run");
ok(/base-1\.png/.test(dry), "base --dry-run prints and spends nothing");

P.writePng(path.join(dir, "base-1.png"), figure(256, 256, [200, 160, 140]));
P.writePng(path.join(dir, "emo", "happy.png"), figure(256, 256, [180, 150, 120]));
const out = run("pack", "--char", dir, "--base", "base-1.png", "--pack", path.join(work, "pack", "test-pack"), "--pack-name", "Test");
const img = P.readPng(path.join(work, "pack", "test-pack", "lydia", "default.png"));
const A = (x, y) => img.data[(y * img.w + x) * 4 + 3];
ok(A(0, 0) === 0 && A(255, 0) === 0 && A(5, 250) === 0, "backdrop is transparent");
ok(A(128, 56) === 255 && A(128, 200) === 255, "figure is opaque");
const px = (x, y) => [...img.data.subarray((y * img.w + x) * 4, (y * img.w + x) * 4 + 3)];
let spill = 0;
for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) { const [r, g, b] = px(x, y); if (A(x, y) > 0 && Math.min(r, b) - g > 30) spill++; }
ok(spill === 0, `no magenta fringe (${spill} px)`);
const pj = JSON.parse(fs.readFileSync(path.join(work, "pack", "test-pack", "pack.json"), "utf8"));
ok(pj.name === "Test" && pj.characters["Skyrim.esm|0A2C8E"].folder === "lydia", "pack.json");
ok(fs.existsSync(path.join(work, "pack", "test-pack", "lydia", "happy.png")) && fs.existsSync(path.join(dir, "sheet.png")), "emotion and sheet written");
ok(!/does not reach the bottom/.test(out), "framing check passes a figure cut at the bottom");
// facing: the overlay turns every portrait toward the middle (docs/packs.md); "facing" says which way the art looks
{
  const packDir = path.join(work, "pack", "test-pack"), pjFile = path.join(packDir, "pack.json");
  const sheetPng = path.join(work, "facing-check.png");
  const listed = run("facing", packDir, "--out", sheetPng);
  ok(/^lydia\s+left \(pack's\)/m.test(listed) && fs.existsSync(sheetPng), "facing lists each character with the pack's facing and writes the sheet");
  const set = run("facing", packDir, "--set", "lydia=right", "--out", sheetPng);
  ok(/^lydia\s+right$/m.test(set) && JSON.parse(fs.readFileSync(pjFile, "utf8")).characters["Skyrim.esm|0A2C8E"].facing === "right", "facing --set writes the character's own facing");
  run("facing", packDir, "--set", "Skyrim.esm|0A2C8E=left", "--out", sheetPng);
  ok(!("facing" in JSON.parse(fs.readFileSync(pjFile, "utf8")).characters["Skyrim.esm|0A2C8E"]), "facing --set to the pack's own facing removes the entry (by id too)");
  ok(/no such character/.test(runErr({}, "facing", packDir, "--set", "nobody=right").out) && /left or right/.test(runErr({}, "facing", packDir, "--set", "lydia=up").out), "facing --set rejects an unknown character and a bad side");
  const asym = { w: 4, h: 1, data: Buffer.from([1, 1, 1, 255, 2, 2, 2, 255, 3, 3, 3, 255, 4, 4, 4, 255]) };
  ok([...P.flip(asym).data].filter((_, i) => i % 4 === 0).join() === "4,3,2,1", "flip mirrors left to right");
  ok(P.facingOf({ facing: "right" }, {}) === "right" && P.facingOf({ facing: "right" }, { facing: "left" }) === "left" && P.facingOf({}, {}) === "left", "facingOf: the character's, else the pack's, else left");
}
// ---------------------------------------------------------------- PNG encoder, resize, palette
{
  // noise + gradients + flat areas, so every filter type gets picked somewhere
  const W = 97, H = 61, d = Buffer.alloc(W * H * 4);
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) & 255;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 4, band = (x / 25) | 0;
    if (band === 0) { d[o] = d[o + 1] = d[o + 2] = rnd(); d[o + 3] = rnd(); }
    else if (band === 1) { d[o] = x * 2; d[o + 1] = y * 3; d[o + 2] = x + y; d[o + 3] = 255; }
    else if (band === 2) { d[o] = 40; d[o + 1] = 80; d[o + 2] = 120; d[o + 3] = y < 30 ? 255 : 0; }
    else { d[o] = (x * y) & 255; d[o + 1] = rnd(); d[o + 2] = y * 4; d[o + 3] = (x * 9) & 255; }
  }
  const img = { w: W, h: H, data: d };
  const f = path.join(work, "enc.png");
  P.writePng(f, img);
  const back = P.readPng(f), raw = fs.readFileSync(f);
  const norm = Buffer.from(d); for (let i = 0; i < norm.length; i += 4) if (!norm[i + 3]) norm[i] = norm[i + 1] = norm[i + 2] = 0;
  ok(back.w === W && back.h === H && back.data.equals(norm), "writePng round-trips exactly (RGB of fully transparent pixels written as 0)");
  // the filter bytes used: read them back from the inflated IDAT
  const idat = raw.subarray(raw.indexOf("IDAT") + 4, raw.length - 12 - 4);
  const rows = require("zlib").inflateSync(idat), types = new Set();
  for (let y = 0; y < H; y++) types.add(rows[y * (W * 4 + 1)]);
  ok(types.size >= 2 && [...types].every((t) => t >= 0 && t <= 4), `adaptive filters per row (used ${[...types].sort().join(",")})`);
  // an opaque image is written as RGB (colour type 2) and reads back the same
  const op = Buffer.from(d); for (let i = 3; i < op.length; i += 4) op[i] = 255;
  P.writePng(f, { w: W, h: H, data: op });
  ok(fs.readFileSync(f)[25] === 2 && P.readPng(f).data.equals(op), "opaque image: RGB, exact round-trip");

  // resize: a 2:1 box average, alpha-aware (a transparent red pixel next to an opaque blue one gives blue, half alpha)
  const s = { w: 4, h: 2, data: Buffer.from([255, 0, 0, 0, 0, 0, 255, 255, 10, 20, 30, 255, 10, 20, 30, 255, 255, 0, 0, 0, 0, 0, 255, 255, 30, 40, 50, 255, 30, 40, 50, 255]) };
  const r = P.shrink(s, 2);
  ok(r.w === 2 && r.h === 1 && [...r.data].join() === "0,0,255,128,20,30,40,255", `shrink: premultiplied area average (${[...r.data].join()})`);
  ok(P.shrink(s, 4) === s && P.shrink(s, 1024) === s, "shrink: no change when already small enough");
  const big = P.shrink(figure(300, 200, [200, 160, 140]), 128);
  ok(big.w === 128 && big.h === 85, `shrink: larger side to the size, aspect kept (${big.w}x${big.h})`);
  const odd = P.shrink({ w: 10, h: 10, data: Buffer.alloc(400, 200) }, 3); // 3.33 px per output pixel: weights still sum to 1
  ok(odd.w === 3 && odd.data.every((v) => v === 200), "shrink: fractional area weights keep a flat colour flat");

  // palette: indexed colour with tRNS, transparent stays transparent, opaque stays opaque, colours close
  const fig = P.cutout(figure(160, 160, [200, 160, 140]));
  P.writePng(f, fig, { palette: true });
  const pb = fs.readFileSync(f), pq = P.readPng(f);
  let maxd = 0, alphaOk = true;
  for (let i = 0; i < fig.data.length; i += 4) {
    if ((fig.data[i + 3] === 0) !== (pq.data[i + 3] === 0) || (fig.data[i + 3] === 255) !== (pq.data[i + 3] === 255)) alphaOk = false;
    if (fig.data[i + 3] === 255) for (let c = 0; c < 3; c++) maxd = Math.max(maxd, Math.abs(fig.data[i + c] - pq.data[i + c]));
  }
  ok(pb[25] === 3 && pb.includes("PLTE") && pb.includes("tRNS"), "palette: colour type 3 with PLTE and tRNS");
  ok(alphaOk && maxd <= 24, `palette: transparent / opaque kept, opaque colours within 24 (max ${maxd})`);

  // the commands: shrink, cutout --size, pack --size --palette
  const bigFile = path.join(work, "big.png");
  P.writePng(bigFile, P.cutout(figure(400, 400, [200, 160, 140])));
  ok(/400x400 -> 200x200/.test(run("shrink", bigFile, path.join(work, "small.png"), "--size", "200")) && P.readPng(path.join(work, "small.png")).w === 200, "shrink command");
  ok(/400x400 -> 400x400/.test(run("shrink", bigFile, path.join(work, "same.png"))) && P.readPng(path.join(work, "same.png")).data.equals(P.readPng(bigFile).data), "shrink command: default 1024 keeps a 400 px image lossless");
  run("cutout", path.join(dir, "base-1.png"), path.join(work, "cut128.png"), "--size", "128", "--palette");
  const c128 = fs.readFileSync(path.join(work, "cut128.png"));
  ok(c128.readUInt32BE(16) === 128 && c128[25] === 3, "cutout --size --palette");
  run("pack", "--char", dir, "--base", "base-1.png", "--pack", path.join(work, "pack", "small-pack"), "--size", "100");
  ok(P.readPng(path.join(work, "pack", "small-pack", "lydia", "happy.png")).w === 100, "pack --size");
  ok(runErr({}, "shrink", bigFile, path.join(work, "x.png"), "--size", "big").code === 1, "shrink refuses a bad --size");
}
const placeholder = fs.readdirSync(path.join(root, "vendor", "ostimvn-core", "packs"), { recursive: true }).find((f) => /\.png$/.test(f));
if (placeholder) { const p = P.readPng(path.join(root, "vendor", "ostimvn-core", "packs", placeholder)); ok(p.w > 0 && p.data.length === p.w * p.h * 4, "reads a real PNG"); }

// ---------------------------------------------------------------- providers, models, backdrops

const cfgOA = P.config({ provider: "openai" });
ok(cfgOA.model === "gpt-image-2.6-sunburst" && cfgOA.backdrop === "transparent" && cfgOA.quality === "high" && cfgOA.gpt, "openai defaults: gpt-image-2.6-sunburst, transparent, high");
const cfgNB = P.config({});
ok(cfgNB.provider === "openrouter" && cfgNB.model === "google/gemini-nano-banana-2.1" && cfgNB.backdrop === "magenta" && !cfgNB.quality, "default: OpenRouter Nano Banana 2 on magenta");
ok(P.config({ model: "openai/gpt-image-2.5-flare" }).backdrop === "transparent", "GPT Image 2.5 through OpenRouter: transparent");
ok(P.config({ provider: "openai", model: "gpt-image-2" }).backdrop === "magenta", "gpt-image-2 stays on magenta");
ok(P.config({ provider: "openai", backdrop: "magenta" }).backdrop === "magenta", "--backdrop magenta overrides");
ok(P.config({ provider: "openai" }, { provider: "openrouter", model: "google/gemini-nano-banana-2.1" }).model === "gpt-image-2.6-sunburst", "--provider openai ignores another provider's model in character.json");
let r = runErr({}, "prompt", "--char", dir, "--backdrop", "transparent");
ok(r.code === 1 && /can't make a transparent background/.test(r.out), "transparent refused for Nano Banana");
r = runErr({}, "prompt", "--char", dir, "--provider", "openai", "--model", "google/gemini-nano-banana-2.1");
ok(r.code === 1 && /takes a GPT Image model/.test(r.out), "openai refuses a non-GPT model");

const tp = run("prompt", "--char", dir, "--provider", "openai");
ok(/fully transparent background/.test(tp) && !/magenta|#FF00FF|1024x1024/i.test(tp) && /An adult Nord woman/.test(tp), "transparent base prompt: no magenta, no size");
const te = run("prompt", "--char", dir, "--provider", "openai", "--emotion", "happy");
ok(/same fully transparent background/.test(te) && !/magenta/i.test(te) && /Do not redesign/.test(te), "transparent edit prompt");

const dOA = run("base", "--char", dir, "--provider", "openai", "--dry-run");
ok(/POST https:\/\/api\.openai\.com\/v1\/images\/generations json/.test(dOA) && /size=1024x1536/.test(dOA) && /background=transparent/.test(dOA) && /quality=high/.test(dOA), "openai base --dry-run shows the request");
const dOE = run("emotions", "--char", dir, "--base", "base-1.png", "--only", "happy", "--provider", "openai", "--dry-run");
ok(/POST https:\/\/api\.openai\.com\/v1\/images\/edits multipart/.test(dOE) && /background=transparent/.test(dOE), "openai emotions --dry-run uses the edits endpoint");

r = runErr({ OPENAI_API_KEY: "sk-test-budget" }, "base", "--char", dir, "--provider", "openai", "--budget", "0.1");   // a fake key; gitleaks:allow
ok(r.code === 1 && /budget guard/.test(r.out) && !/sk-test-budget/.test(r.out), "budget guard stops before a GPT call");
r = runErr({}, "base", "--char", dir, "--provider", "openai", "--budget", "1");
ok(r.code === 1 && /no openai API key: set OPENAI_API_KEY/.test(r.out) && /openai\.key/.test(r.out), "missing OpenAI key: clear error");

// ---------------------------------------------------------------- mocked fetch

// a figure on real transparency, like GPT Image with background "transparent"
function figureT(w, h, skin) {
  const f = figure(w, h, skin), d = f.data;
  for (let i = 0; i < w * h; i++) {
    const o = i * 4, a = Math.max(0, Math.min(255, 255 - (Math.min(d[o], d[o + 2]) - d[o + 1]) * 255 / 255));
    d[o] = skin[0]; d[o + 1] = skin[1]; d[o + 2] = skin[2]; d[o + 3] = Math.round(a);
  }
  return f;
}
const pngBytes = (img) => { const f = path.join(work, "tmp.png"); P.writePng(f, img); return fs.readFileSync(f); };
const transparentPng = pngBytes(figureT(128, 192, [200, 160, 140]));
const opaquePng = pngBytes(figure(128, 192, [200, 160, 140]));

async function mocked(env, reply, fn) {
  const calls = [], logs = [], realFetch = globalThis.fetch, realLog = console.log, saved = {};
  for (const k of Object.keys(env)) { saved[k] = process.env[k]; process.env[k] = env[k]; }
  globalThis.fetch = async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200, text: async () => JSON.stringify(reply) }; };
  console.log = (...a) => logs.push(a.join(" "));
  try { await fn(); } finally {
    globalThis.fetch = realFetch; console.log = realLog;
    for (const k of Object.keys(env)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  }
  return { calls, logs: logs.join("\n") };
}
const costLog = () => fs.existsSync(path.join(conf, "image-costs.jsonl")) ? fs.readFileSync(path.join(conf, "image-costs.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
const KEY = "sk-test-SECRET-123"; // a fake key for the tests; gitleaks:allow
const mdir = path.join(work, "mock");
const budget = () => new P.Budget(5, 0.25);

(async () => {
  // OpenAI, generation: JSON to /v1/images/generations, cost from the token usage
  const usage = { input_tokens: 300, input_tokens_details: { text_tokens: 300, image_tokens: 0 }, output_tokens: 6000, total_tokens: 6300 };
  let m = await mocked({ OPENAI_API_KEY: KEY }, { created: 1, data: [{ b64_json: transparentPng.toString("base64") }], usage }, () =>
    P.generate({ prompt: "base prompt", refs: [], out: path.join(mdir, "base-1.png"), promptId: "t-base", budget: budget(), cfg: P.config({ provider: "openai" }) }));
  let call = m.calls[0], body = call && JSON.parse(call.init.body);
  ok(call && call.url === "https://api.openai.com/v1/images/generations" && call.init.method === "POST", "openai generation URL");
  ok(call && call.init.headers.Authorization === `Bearer ${KEY}` && call.init.headers["Content-Type"] === "application/json", "openai generation headers");
  ok(body && body.model === "gpt-image-2.6-sunburst" && body.prompt === "base prompt" && body.size === "1024x1536" && body.background === "transparent" && body.quality === "high" && body.output_format === "png" && body.n === 1 && !("input_fidelity" in body), "openai generation JSON body");
  ok(fs.existsSync(path.join(mdir, "base-1.png")) && fs.readFileSync(path.join(mdir, "base-1.png")).equals(transparentPng), "openai generation saves the image");
  const expect = (300 * 5 + 6000 * 30) / 1e6;
  let last = costLog().pop();
  ok(last && Math.abs(last.cost - expect) < 1e-9 && last.cost_source === "usage-tokens" && last.provider === "openai" && last.model === "gpt-image-2.6-sunburst", `openai cost from tokens ($${last && last.cost})`);
  ok(!m.logs.includes(KEY) && !fs.readFileSync(path.join(conf, "image-costs.jsonl"), "utf8").includes(KEY), "the key is not printed or logged");
  ok(!/warn: transparency/.test(m.logs), "a transparent reply passes the alpha check");

  // OpenAI, edit: multipart to /v1/images/edits with the base as image[]
  m = await mocked({ OPENAI_API_KEY: KEY }, { data: [{ b64_json: transparentPng.toString("base64") }], usage }, () =>
    P.generate({ prompt: "edit prompt", refs: [path.join(mdir, "base-1.png")], out: path.join(mdir, "emo", "happy.png"), promptId: "t-happy", budget: budget(), cfg: P.config({ provider: "openai", "input-fidelity": "high" }) }));
  call = m.calls[0];
  const form = call && call.init.body;
  ok(call && call.url === "https://api.openai.com/v1/images/edits", "openai edit URL");
  ok(call && call.init.headers.Authorization === `Bearer ${KEY}` && !("Content-Type" in call.init.headers), "openai edit headers: fetch sets the multipart boundary");
  ok(form instanceof FormData && form.get("model") === "gpt-image-2.6-sunburst" && form.get("prompt") === "edit prompt" && form.get("size") === "1024x1536" && form.get("background") === "transparent" && form.get("input_fidelity") === "high", "openai edit multipart fields");
  const img = form && form.getAll("image[]");
  ok(img && img.length === 1 && img[0].type === "image/png" && img[0].name === "base-1.png" && Buffer.from(await img[0].arrayBuffer()).equals(transparentPng), "openai edit sends the base as image[]");
  ok(fs.existsSync(path.join(mdir, "emo", "happy.png")), "openai edit saves the image");

  // OpenAI with a model without known token prices: the estimate is logged and says so
  m = await mocked({ OPENAI_API_KEY: KEY }, { data: [{ b64_json: opaquePng.toString("base64") }], usage }, () =>
    P.generate({ prompt: "p", refs: [], out: path.join(mdir, "est.png"), promptId: "t-est", budget: budget(), cfg: P.config({ provider: "openai", model: "gpt-image-1.5", backdrop: "magenta" }) }));
  last = costLog().pop();
  ok(last.cost_source === "estimate" && last.cost === 0.25 && /no token prices known/.test(m.logs), "unknown token prices: the estimate is logged as such");

  // OpenAI asked for transparency, got an opaque image: a warning
  m = await mocked({ OPENAI_API_KEY: KEY }, { data: [{ b64_json: opaquePng.toString("base64") }], usage }, () =>
    P.generate({ prompt: "p", refs: [], out: path.join(mdir, "opaque.png"), promptId: "t-op", budget: budget(), cfg: P.config({ provider: "openai" }) }));
  ok(/warn: transparency was asked for but the image has none/.test(m.logs), "opaque reply to a transparent request: warning");

  // OpenRouter, Nano Banana 2: JSON with input_references, no GPT fields, cost from usage.cost
  m = await mocked({ OPENROUTER_API_KEY: KEY }, { data: [{ b64_json: opaquePng.toString("base64") }], usage: { cost: 0.05 } }, () =>
    P.generate({ prompt: "edit", refs: [path.join(mdir, "base-1.png")], out: path.join(mdir, "nb.png"), promptId: "t-nb", budget: budget(), cfg: P.config({}) }));
  call = m.calls[0]; body = JSON.parse(call.init.body);
  ok(call.url === "https://openrouter.ai/api/v1/images" && call.init.headers.Authorization === `Bearer ${KEY}`, "openrouter URL and key header");
  ok(body.model === "google/gemini-nano-banana-2.1" && body.input_references.length === 1 && body.input_references[0].type === "image_url" &&
    body.input_references[0].image_url.url === "data:image/png;base64," + transparentPng.toString("base64") && !("background" in body) && !("aspect_ratio" in body) && !("quality" in body), "openrouter Nano Banana body");
  last = costLog().pop();
  ok(last.cost === 0.05 && last.cost_source === "usage.cost" && last.provider === "openrouter", "openrouter cost from usage.cost");
  ok(!m.logs.includes(KEY), "openrouter: the key is not printed");

  // OpenRouter, GPT Image: aspect_ratio 2:3, background transparent, png
  m = await mocked({ OPENROUTER_API_KEY: KEY }, { data: [{ b64_json: transparentPng.toString("base64") }], usage: { cost: 0.12 } }, () =>
    P.generate({ prompt: "p", refs: [], out: path.join(mdir, "orgpt.png"), promptId: "t-orgpt", budget: budget(), cfg: P.config({ model: "openai/gpt-image-2.6-sunburst" }) }));
  body = JSON.parse(m.calls[0].init.body);
  ok(m.calls[0].url === "https://openrouter.ai/api/v1/images" && body.model === "openai/gpt-image-2.6-sunburst" && body.aspect_ratio === "2:3" && body.background === "transparent" && body.output_format === "png" && body.quality === "high" && !body.input_references, "openrouter GPT Image body");

  // a refusal: no image in the reply
  r = spawnSync(process.execPath, ["-e", `
    process.env.OSV_CONFIG_DIR=${JSON.stringify(conf)}; process.env.OPENAI_API_KEY=${JSON.stringify(KEY)};
    const P=require(${JSON.stringify(path.join(__dirname, "portraits.js"))});
    globalThis.fetch=async()=>({ok:true,status:200,text:async()=>JSON.stringify({data:[]})});
    P.generate({prompt:"p",refs:[],out:${JSON.stringify(path.join(mdir, "x.png"))},promptId:"x",budget:new P.Budget(5,0.25),cfg:P.config({provider:"openai"})});`], { encoding: "utf8" });
  ok(r.status === 1 && /no image in the reply/.test(r.stderr) && !(r.stdout + r.stderr).includes(KEY), "refusal: clear error, no key");

  // ---------------------------------------------------------------- alpha skip in pack
  const tdir = path.join(work, "gpt");
  run("init", "--char", tdir, "--id", "Skyrim.esm|0A2C8E", "--name", "Lydia", "--provider", "openai");
  const tc = JSON.parse(fs.readFileSync(path.join(tdir, "character.json"), "utf8"));
  ok(tc.provider === "openai" && tc.model === "gpt-image-2.6-sunburst", "init --provider openai records the provider and model");
  Object.assign(tc, { look: c.look, outfit: c.outfit, keep: c.keep });
  fs.writeFileSync(path.join(tdir, "character.json"), JSON.stringify(tc, null, 2));
  ok(/fully transparent background/.test(run("prompt", "--char", tdir)), "character.json provider picks the transparent prompt");
  const tImg = figureT(128, 192, [200, 160, 140]);
  P.writePng(path.join(tdir, "base-1.png"), tImg);
  P.writePng(path.join(tdir, "emo", "happy.png"), figure(128, 192, [180, 150, 120])); // an opaque magenta one in the same pack
  const pout = run("pack", "--char", tdir, "--base", "base-1.png", "--pack", path.join(work, "pack", "gpt-pack"), "--mirror", "happy");
  const kept = P.readPng(path.join(work, "pack", "gpt-pack", "lydia", "default.png"));
  const tNorm = Buffer.from(tImg.data); for (let i = 0; i < tNorm.length; i += 4) if (!tNorm[i + 3]) tNorm[i] = tNorm[i + 1] = tNorm[i + 2] = 0;
  ok(kept.data.equals(tNorm), "a transparent image is kept as it is (no cut-out; only the RGB under alpha 0 is zeroed)");
  ok(/default\.png: already transparent, no magenta cut-out/.test(pout) && !/happy\.png: already transparent/.test(pout), "pack says which images skipped the cut-out");
  const hap = P.readPng(path.join(work, "pack", "gpt-pack", "lydia", "happy.png"));
  ok(hap.data[3] === 0 && hap.data[((100 * hap.w) + 64) * 4 + 3] === 255, "the opaque magenta image is still cut out");
  ok(P.hasAlpha(tImg) && !P.hasAlpha(figure(16, 16, [1, 2, 3])), "hasAlpha");
  const log = console.log; console.log = () => {};
  const mir = P.keyOut(tImg, { mirror: true }, "x");
  console.log = log;
  ok(mir.data[(5 * tImg.w + 0) * 4 + 3] === tImg.data[(5 * tImg.w + tImg.w - 1) * 4 + 3] && mir.data.length === tImg.data.length, "a transparent image can still be mirrored");

  // ---------------------------------------------------------------- init fields, base numbering, approve, models
  const adir = path.join(work, "jenassa");
  const iout = run("init", "--char", adir, "--id", "Skyrim.esm|0B9982", "--name", "Jenassa", "--race", "dunmer",
    "--look", "Ash grey skin, red eyes, black hair.", "--outfit", "Dark leather armour.", "--keep", "same face, same leather", "--palette", "black and red");
  const ac = JSON.parse(fs.readFileSync(path.join(adir, "character.json"), "utf8"));
  ok(ac.look === "Ash grey skin, red eyes, black hair." && ac.outfit === "Dark leather armour." && ac.keep === "same face, same leather" && ac.palette === "black and red", "init --look --outfit --keep --palette");
  ok(/ready for prompt/.test(iout) && /Dark leather armour/.test(run("prompt", "--char", adir)), "init with every field: prompt works at once");
  P.writePng(path.join(adir, "base-1.png"), figure(128, 192, [120, 120, 130]));
  fs.writeFileSync(path.join(adir, "base-3.jpg"), Buffer.from([0xff, 0xd8, 0xff]));
  ok(P.nextBase(adir) === 4, "nextBase: after base-1.png and base-3.jpg comes 4");
  const bdry = run("base", "--char", adir, "--n", "2", "--dry-run");
  ok(/base-4\.png/.test(bdry) && /base-5\.png/.test(bdry) && !/base-1\.png/.test(bdry), "base never overwrites: the next free numbers");
  ok(runErr({}, "emotions", "--char", adir, "--dry-run").code === 1, "emotions without --base and nothing approved: an error");
  ok(runErr({}, "approve", "--char", adir, "--base", "base-3.jpg").code === 1, "approve refuses a file that is not PNG");
  const apr = run("approve", "--char", adir, "--base", "base-1.png");
  const ac2 = JSON.parse(fs.readFileSync(path.join(adir, "character.json"), "utf8"));
  ok(/approved base-1\.png/.test(apr) && ac2.approved === "base-1.png" && ac2.look === ac.look, "approve records it in character.json and keeps the rest");
  ok(fs.readFileSync(path.join(adir, "approved.png")).equals(fs.readFileSync(path.join(adir, "base-1.png"))), "approve copies it to approved.png");
  ok(/refs: approved\.png/.test(run("emotions", "--char", adir, "--only", "happy", "--dry-run")), "emotions defaults to approved.png");
  run("pack", "--char", adir, "--pack", path.join(work, "pack", "apr-pack"));
  ok(fs.existsSync(path.join(work, "pack", "apr-pack", "jenassa", "default.png")), "pack defaults to approved.png");
  const rows = P.modelRows([
    { id: "a/transparent", supported_parameters: { background: { type: "enum", values: ["auto", "transparent", "opaque"] }, output_format: { type: "enum", values: ["png", "jpeg"] }, input_references: { type: "range", min: 0, max: 16 }, aspect_ratio: { type: "enum", values: ["1:1", "2:3"] } } },
    { id: "b/plain", supported_parameters: { aspect_ratio: { type: "enum", values: ["1:1"] } } },
  ]);
  ok(JSON.stringify(rows) === JSON.stringify([{ id: "a/transparent", transparent: true, formats: ["png", "jpeg"], refs: 16, portrait: true }, { id: "b/plain", transparent: false, formats: [], refs: 0, portrait: false }]), "modelRows: transparent, formats, refs, 2:3");

  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("FAIL " + (e.stack || e)); process.exit(1); });
