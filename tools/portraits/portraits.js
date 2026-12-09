#!/usr/bin/env node
// Portrait packs with Nano Banana 2 (OpenRouter) or GPT Image (OpenAI, or OpenRouter). No dependencies: Node 22+
// (fetch, FormData, Blob, zlib.crc32). The guide is docs/portraits.md. Commands:
//
//   node tools/portraits/portraits.js init     --char <dir> [--id "Skyrim.esm|0A2C8E"] [--name Lydia] [--race nord] [--sex female]
//                                              [--look "..."] [--outfit "..."] [--keep "..."] [--palette "..."]
//                                              [--provider openrouter|openai] [--model <id>]
//   node tools/portraits/portraits.js prompt   --char <dir> [--emotion happy]       print a prompt, spend nothing
//   node tools/portraits/portraits.js base     --char <dir> [--n 2] [--budget 0.5]   -> the next free base-<n>.png (never
//                                                                                       overwrites: base-1, then base-2 ...)
//   node tools/portraits/portraits.js approve  --char <dir> --base base-2.png        -> <dir>/approved.png, and "approved"
//                                                                                       in character.json
//   node tools/portraits/portraits.js emotions --char <dir> [--base approved.png] [--only happy,shy] [--budget 0.5]
//                                                                                    -> <dir>/emo/<emotion>.png
//   node tools/portraits/portraits.js pack     --char <dir> [--base approved.png] --pack <pack dir> [--pack-name "..."]
//                                              [--author "..."] [--mirror shy,happy] [--size 1024] [--palette]
//                                                                                    -> cut-outs, pack.json, sheet.png
//   node tools/portraits/portraits.js models   [--transparent] [--json]              OpenRouter's image models (no key)
//   node tools/portraits/portraits.js cutout   <in.png> <out.png> [--mirror] [--size N] [--palette]   one file
//   node tools/portraits/portraits.js shrink   <in.png> <out.png> [--size 1024] [--palette]  re-encode a finished
//                                                                                    image (no cut-out); out may be in
//   node tools/portraits/portraits.js sheet    <out.png> <file or dir> ...            contact sheet on a checkerboard
//   node tools/portraits/portraits.js facing   <pack dir> [--set colette=right,faralda=left] [--out check.png]
//                                              which way each character's art looks (pack.json "facing"); --set changes it;
//                                              the sheet shows every character as the overlay shows them on the right of the
//                                              screen: they must ALL look left (toward the middle), else set that one
//
// --dry-run on base / emotions prints what would be sent and spends nothing.
// base / emotions / prompt also take: --provider openrouter|openai, --model <id>, --backdrop magenta|transparent,
// --quality low|medium|high (GPT Image), --input-fidelity high|low (OpenAI edits, only models that take it).
// An image that already has transparency skips the magenta cut-out in "pack" and "cutout".
// --size N (pack, cutout, shrink; default 1024): scale down so the larger side is at most N px (area average on
// premultiplied alpha; smaller images are kept). --palette: lossy, up to 256 colours, dithered (about 1/3 the size).
// PNGs are written with per-row adaptive filters and the RGB of fully transparent pixels set to 0 (lossless).
// emotions / pack take the approved base (approved.png, made by "approve") when --base is left out.
// Nano Banana on OpenRouter takes no output_format (its /api/v1/images/models entry lists none), so a JPEG or WebP reply
// is converted to PNG here; GPT Image is asked for PNG.
// Provider, model and backdrop: --provider / --model / --backdrop / --quality, else the same keys in character.json,
// else the defaults below (OSV_IMAGE_PROVIDER / OSV_IMAGE_MODEL also work).
//   openrouter: key from OPENROUTER_API_KEY or ~/.config/ostimvn/openrouter.key, model google/gemini-nano-banana-2.1
//   openai:     key from OPENAI_API_KEY or ~/.config/ostimvn/openai.key, model gpt-image-2.6-sunburst
// A key is never printed or written anywhere else. Each paid call is appended to ~/.config/ostimvn/image-costs.jsonl
// (time, provider, model, prompt id, cost, where the cost came from, file). OSV_CONFIG_DIR moves ~/.config/ostimvn.
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const zlib = require("zlib");

const CONF = process.env.OSV_CONFIG_DIR || path.join(os.homedir(), ".config", "ostimvn");
const COSTS = path.join(CONF, "image-costs.jsonl");

const PROVIDERS = {
  openrouter: { model: "google/gemini-nano-banana-2.1", env: "OPENROUTER_API_KEY", keyFile: "openrouter.key", url: "https://openrouter.ai/api/v1/images" },
  openai: { model: "gpt-image-2.6-sunburst", env: "OPENAI_API_KEY", keyFile: "openai.key", url: "https://api.openai.com/v1/images/generations", editUrl: "https://api.openai.com/v1/images/edits" },
};
// GPT Image: a model id with "gpt-image" in it (gpt-image-2.6-sunburst, openai/gpt-image-2.5-flare, ...).
const isGpt = (model) => /gpt-image/.test(model);
// GPT Image models that take background "transparent" (OpenAI API reference: 2.5; OpenAI 2.6 prompting guide and
// OpenRouter's /api/v1/images/models: 2.5 and 2.6). gpt-image-2 has it only in preview (OpenAI) or not at all
// (OpenRouter), so it stays on magenta.
const canTransparent = (model) => /gpt-image-2\.[5-9]/.test(model);
// OpenAI per-token prices, US$ per 1M tokens, gpt-image-2 / 2.5 / 2.6 (developers.openai.com/api/docs/pricing).
const OPENAI_RATES = { textIn: 5, imageIn: 8, imageOut: 30 };
const hasRates = (model) => /^gpt-image-2(\.[56])?(-|$)/.test(model);

function config(o, c = {}) {
  const provider = o.provider || c.provider || process.env.OSV_IMAGE_PROVIDER || "openrouter";
  if (!PROVIDERS[provider]) die(`unknown --provider '${provider}': openrouter or openai`);
  const sameProvider = !o.provider || !c.provider || o.provider === c.provider;
  const model = o.model || (sameProvider && c.model) || process.env.OSV_IMAGE_MODEL || PROVIDERS[provider].model;
  if (provider === "openai" && !isGpt(model)) die(`--provider openai takes a GPT Image model (gpt-image-...), not '${model}'`);
  const gpt = isGpt(model);
  const backdrop = o.backdrop || c.backdrop || (canTransparent(model) ? "transparent" : "magenta");
  if (!["magenta", "transparent"].includes(backdrop)) die(`--backdrop is magenta or transparent, not '${backdrop}'`);
  if (backdrop === "transparent" && !canTransparent(model)) die(`${model} can't make a transparent background: use --backdrop magenta, or a gpt-image-2.5 / 2.6 model`);
  const quality = o.quality || c.quality || (gpt ? "high" : null);
  const fidelity = o["input-fidelity"] || c.input_fidelity || null;
  const est = Number(o["est-cost"] || (gpt ? (quality === "low" ? 0.03 : quality === "medium" ? 0.08 : 0.25) : 0.06));
  return { provider, model, gpt, backdrop, quality, fidelity, est };
}

// ---------------------------------------------------------------- prompts

const STYLE =
  "Highly detailed photoreal 3D character render in the style of a modern Skyrim character portrait: realistic skin " +
  "texture, realistic hair strands, realistic cloth, leather and metal, cinematic lighting (not an illustration, not a " +
  "painting, not cartoon, not anime). Soft overcast daylight with a subtle warm rim light from camera-right.";
const FRAMING =
  "Head-to-hips bust: the body is turned three-quarters toward the viewer's left, the head turned slightly toward the " +
  "same side, the eyes looking just past the camera. Centred. The top of the head about 8% below the top edge, the eyes " +
  "about a quarter of the way down. Crop at the hips: the body continues past the bottom edge of the image.";
const BACKDROP =
  "Isolated on a perfectly flat solid magenta #FF00FF background: no gradient, no floor, no shadow, no magenta spill " +
  "or reflection on the subject. Nothing magenta, pink or purple on the subject. 1024x1024.";
// GPT Image with background "transparent": the size is a request field, so the prompt names no size.
const BACKDROP_T =
  "Isolated subject on a fully transparent background (real alpha, not a drawn checkerboard): no backdrop, no floor, " +
  "no shadow, clean edges on the hair.";
const REFS =
  "The attached images are STYLE references only: match their rendering, lighting and material detail, but draw a " +
  "completely different person: their own face, hair, outfit and colours.";

// Skyrim races: what an edit changes. Adult characters only.
const RACES = {
  nord: "fair skin, light blond or light brown hair, a tall strong build, cold pale blue or grey eyes",
  imperial: "olive skin, dark brown hair, an average build, brown eyes",
  breton: "fair skin with light freckles, chestnut hair, slightly softer features, green or hazel eyes",
  redguard: "dark brown skin, black hair worn short or tied back, brown eyes, an athletic build",
  altmer: "golden skin, a very tall slender build, long golden or pale hair, long pointed ears, amber eyes",
  dunmer: "ash grey-blue skin, glowing red eyes, dark hair, pointed ears, sharp cheekbones",
  bosmer: "tan skin, a shorter lithe build, reddish-brown hair, short pointed ears, amber eyes",
  orc: "grey-green skin, small lower tusks, dark hair, broad shoulders, a strong jaw",
  argonian: "a reptilian head with a short snout, fine scales instead of skin, a crest of horns or frills instead of hair, reptile eyes",
  khajiit: "a feline head and face with short fur, cat ears, cat eyes and whiskers, fur on the hands and arms",
};

// One line per emotion: expression, head, hands. Every emotion is an edit of the approved base.
const EMOTIONS = {
  happy: "Expression: a warm, genuine smile that reaches the eyes, cheeks slightly lifted. Head tilted a little toward the viewer. One hand resting lightly on the belt.",
  sad: "Expression: quiet sadness, the inner ends of the brows raised, eyes lowered and a little glossy, mouth corners turned slightly down. Head bowed a little, shoulders dropped. Hands loosely clasped in front of the waist.",
  angry: "Expression: fierce, determined anger, brows drawn down and together, eyes narrowed, jaw set, lips pressed into a firm line. Chin lowered slightly. One hand clenched into a fist at the side.",
  shy: "Expression: shy and a little flustered, a small embarrassed smile, gaze glancing down and to the side away from the viewer, a faint natural flush on the cheeks. Head tilted down. One hand tucking a loose strand of hair behind the ear.",
  surprised: "Expression: sudden surprise, eyebrows raised high, eyes wide open, lips parted in a small \"oh\". Head pulled back slightly. One hand raised halfway toward the chest, fingers open.",
  thinking: "Expression: thoughtful and focused, one brow slightly raised, eyes looking up and to the side, lips pursed a little. Head tilted. One hand raised with the index finger and thumb resting at the chin.",
  laugh: "Expression: an open, joyful laugh, mouth open showing the upper teeth, eyes crinkled with laughter, cheeks lifted. Head tipped back slightly. One hand raised loosely near the mouth.",
  smug: "Expression: a smug, knowing smirk at one corner of the mouth, one brow raised, eyes half-lidded and looking straight at the viewer. Head tilted. One hand on the hip.",
  flustered: "Expression: flustered and embarrassed, a bright blush, wide eyes darting away, mouth in a wobbly open line mid-word. Head pulled back. Both hands raised in front of the chest, palms out.",
  pout: "Expression: a sulky pout, lower lip pushed out, cheeks slightly puffed, eyes looking off to the side. Head turned a little away. One fist on the hip.",
  tired: "Expression: tired and sleepy, heavy drooping eyelids, a small yawn behind the hand, shoulders slack. Head tilted to one side. One hand covering the mouth.",
};
// the standard set (vendor/ostimvn-core/overlay/data/portraits.js lists the same for the Characters page); the others are made with --only.
// Lines for emotions that have none built in (aroused, pleasure ...) come from this PC: the git-ignored
// web/data/local/portrait-prompts.json { "emotions": { name: line } }, or "emotions" in character.json
const DEFAULT_EMOTIONS = ["happy", "sad", "angry", "shy", "surprised", "aroused", "pleasure"];
const LOCAL_PROMPTS = path.join(__dirname, "..", "..", "web", "data", "local", "portrait-prompts.json");
function localEmotions() {
  try { return JSON.parse(fs.readFileSync(LOCAL_PROMPTS, "utf8")).emotions || {}; } catch (e) { return {}; }
}
const emotionLine = (c, emotion) => (c.emotions && c.emotions[emotion]) || EMOTIONS[emotion] || localEmotions()[emotion] || "";

function loadChar(dir) {
  const f = path.join(dir, "character.json");
  if (!fs.existsSync(f)) die(`no ${f}: run "init --char ${dir}" first`);
  const c = JSON.parse(fs.readFileSync(f, "utf8"));
  for (const k of ["look", "outfit", "keep"])
    if (!c.prompt && (!c[k] || /^TODO/.test(c[k]))) die(`${f}: fill in "${k}" (see docs/portraits.md)`);
  return c;
}

function basePrompt(c, dir, cfg = { backdrop: "magenta" }) {
  if (c.prompt) return c.prompt;
  const sex = c.sex === "male" ? "man" : "woman";
  const race = c.race ? `${c.race[0].toUpperCase()}${c.race.slice(1)}` : "";
  const raceLine = c.race && RACES[c.race] ? ` Race features: ${RACES[c.race]}.` : "";
  const refs = (c.refs || []).length ? "\n" + REFS : "";
  return [
    STYLE,
    `${FRAMING}`,
    `An adult ${race} ${sex} from Skyrim, clearly in their twenties or older. ${c.look}${raceLine} Expression: ${c.expression || "calm and attentive, a faint friendly half-smile, mouth closed"}.`,
    `Clothing: ${c.outfit}`,
    c.palette ? `Colour palette: ${c.palette}.` : "",
    (cfg.backdrop === "transparent" ? BACKDROP_T : BACKDROP) + refs,
  ].filter(Boolean).join("\n");
}

function editPrompt(c, emotion, cfg = { backdrop: "magenta" }) {
  const line = emotionLine(c, emotion);
  if (!line) die(`no line for emotion '${emotion}': built in are ${Object.keys(EMOTIONS).join(", ")}; add your own under "emotions" in character.json or in ${path.relative(process.cwd(), LOCAL_PROMPTS)}`);
  const t = cfg.backdrop === "transparent";
  return (
    `Edit the attached image. Keep the exact same person: ${c.keep}, the same clothing exactly as it is, the same ` +
    "realistic 3D render style, the same lighting, the same head-to-hips crop and framing, the same three-quarter turn " +
    "toward the viewer's left, " +
    (t ? "the same fully transparent background (real alpha) with no shadow. " : "the same flat solid magenta #FF00FF background with no shadow. ") +
    "Change only the facial expression, the head angle and the arm and hand pose as described. The arm and hand pose " +
    "must be the new one described below: do not keep the original image's arm pose (for example folded arms)." +
    (t ? " Do not redesign the character.\n" : " 1024x1024.\n") + line
  );
}

// A JPEG or WebP reply to PNG with what the system has (Windows: System.Drawing through PowerShell; elsewhere ImageMagick
// if installed). Returns true when the PNG was written; the original reply file stays next to it.
function toPng(src, dst) {
  const { spawnSync } = require("child_process");
  const ps = `Add-Type -AssemblyName System.Drawing; $i = [System.Drawing.Image]::FromFile($env:OSV_SRC); $i.Save($env:OSV_DST, [System.Drawing.Imaging.ImageFormat]::Png); $i.Dispose()`;
  const env = { ...process.env, OSV_SRC: src, OSV_DST: dst };
  const r = process.platform === "win32"
    ? spawnSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", ps], { env, stdio: "ignore" })
    : spawnSync("magick", [src, dst], { stdio: "ignore" });
  return r.status === 0 && fs.existsSync(dst) && sniff(fs.readFileSync(dst)) === "png";
}

// The next free base number in a character folder: base-1, base-2 ... in any format are never overwritten.
function nextBase(dir) {
  let n = 0;
  try { for (const f of fs.readdirSync(dir)) { const m = /^base-(\d+)\.(png|jpe?g|webp|bin)$/i.exec(f); if (m) n = Math.max(n, Number(m[1])); } } catch { /* no folder yet */ }
  return n + 1;
}

// The base image for emotions / pack: --base, else the approved one (approved.png, from "approve").
function baseFile(dir, o) {
  if (o.base) return path.resolve(dir, o.base);
  const a = path.join(dir, "approved.png");
  if (fs.existsSync(a)) return a;
  die(`no approved base: run "approve --char ${dir} --base base-<n>.png" first, or pass --base`);
}

// OpenRouter's image models (GET /api/v1/images/models, no key) as rows: id, transparent background, output formats,
// how many reference images, and whether it takes the 2:3 aspect ratio.
function modelRows(list) {
  const vals = (p) => (p && Array.isArray(p.values) ? p.values : []);
  return (list || []).map((m) => {
    const sp = m.supported_parameters || {};
    const refs = sp.input_references || {};
    return {
      id: m.id,
      transparent: vals(sp.background).includes("transparent"),
      formats: vals(sp.output_format),
      refs: refs.max != null ? refs.max : 0,
      portrait: vals(sp.aspect_ratio).includes("2:3"),
    };
  });
}

// ---------------------------------------------------------------- API

function key(provider = "openrouter") {
  const p = PROVIDERS[provider];
  if (process.env[p.env] && process.env[p.env].trim()) return process.env[p.env].trim();
  const f = path.join(CONF, p.keyFile);
  if (fs.existsSync(f)) return fs.readFileSync(f, "utf8").trim();
  die(`no ${provider} API key: set ${p.env}, or put the key in ${f} (never in the repo)`);
}

// Does the image have transparency (any alpha below 255)? Then it is already a cut-out.
function hasAlpha({ data }) {
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true;
  return false;
}

// US$ from an OpenAI Images API usage block, at the documented per-token prices. null when the model has no known rates.
function openaiCost(model, u) {
  if (!u || !hasRates(model)) return null;
  const inD = u.input_tokens_details || {};
  const imgIn = inD.image_tokens || 0, txtIn = inD.text_tokens != null ? inD.text_tokens : Math.max(0, (u.input_tokens || 0) - imgIn);
  return (txtIn * OPENAI_RATES.textIn + imgIn * OPENAI_RATES.imageIn + (u.output_tokens || 0) * OPENAI_RATES.imageOut) / 1e6;
}

// The request for one image, without the key: { url, json } or { url, form } (multipart, OpenAI edits).
function buildRequest(cfg, prompt, refs) {
  const t = cfg.backdrop === "transparent";
  if (cfg.provider === "openai") {
    const fields = { model: cfg.model, prompt, n: "1", size: "1024x1536", output_format: "png" };
    if (cfg.quality) fields.quality = cfg.quality;
    if (t) fields.background = "transparent";
    if (!refs.length) return { url: PROVIDERS.openai.url, json: { ...fields, n: 1 } };
    if (cfg.fidelity) fields.input_fidelity = cfg.fidelity;
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    for (const r of refs) {
      const b = fs.readFileSync(r), ext = sniff(b);
      form.append("image[]", new Blob([b], { type: ext === "jpg" ? "image/jpeg" : ext === "webp" ? "image/webp" : "image/png" }), path.basename(r));
    }
    return { url: PROVIDERS.openai.editUrl, form };
  }
  const json = { model: cfg.model, prompt };
  if (cfg.gpt) {
    json.aspect_ratio = "2:3";
    json.output_format = "png";
    if (cfg.quality) json.quality = cfg.quality;
    if (t) json.background = "transparent";
  }
  if (refs.length) json.input_references = refs.map((r) => ({ type: "image_url", image_url: { url: dataUrl(r) } }));
  return { url: PROVIDERS.openrouter.url, json };
}

function dataUrl(file) {
  const b = fs.readFileSync(file);
  const mime = sniff(b) === "jpg" ? "image/jpeg" : sniff(b) === "webp" ? "image/webp" : "image/png";
  return `data:${mime};base64,${b.toString("base64")}`;
}

function sniff(b) {
  if (b[0] === 0x89 && b[1] === 0x50) return "png";
  if (b[0] === 0xff && b[1] === 0xd8) return "jpg";
  if (b.slice(0, 4).toString() === "RIFF" && b.slice(8, 12).toString() === "WEBP") return "webp";
  return "bin";
}

class Budget {
  constructor(max, est) { this.max = max; this.per = est; this.spent = 0; }
  check() { if (this.spent + this.per > this.max) die(`budget guard: $${this.spent.toFixed(4)} spent, the next call (~$${this.per.toFixed(4)}) would pass --budget $${this.max.toFixed(2)}`); }
  add(cost) { this.spent += cost; if (cost > 0) this.per = Math.max(this.per, cost); }
}

async function generate({ prompt, refs, out, promptId, budget, dry, cfg }) {
  cfg = cfg || config({});
  const req = buildRequest(cfg, prompt, refs);
  if (dry) {
    const shown = req.json ? Object.keys(req.json).filter((k) => k !== "prompt" && k !== "input_references").map((k) => `${k}=${req.json[k]}`)
      : [...req.form.keys()].filter((k) => k !== "prompt" && k !== "image[]").map((k) => `${k}=${req.form.get(k)}`);
    console.log(`--- ${out}  (refs: ${refs.map((r) => path.basename(r)).join(", ") || "none"})\n` +
      `POST ${req.url} ${req.form ? "multipart" : "json"}: ${shown.join(" ")}  (est. $${cfg.est.toFixed(2)})\n${prompt}\n`);
    return;
  }
  budget.check();
  const headers = { Authorization: `Bearer ${key(cfg.provider)}` };
  if (req.json) headers["Content-Type"] = "application/json"; // multipart: fetch sets the boundary itself
  // OpenRouter's in-flight budget (402 in_flight_budget_exhausted) clears by itself: wait Retry-After and try again,
  // at most 3 times. Any other 402 (no credit) is final.
  let r, text;
  for (let attempt = 0; ; attempt++) {
    r = await fetch(req.url, { method: "POST", headers, body: req.json ? JSON.stringify(req.json) : req.form });
    text = await r.text();
    if (!(r.status === 402 && /in_flight_budget/.test(text)) || attempt >= 3) break;
    const m = /"Retry-After":"?(\d+)/.exec(text);
    const wait = Math.min(300, Number(r.headers.get("retry-after") || (m && m[1]) || 120));
    console.log(`  OpenRouter's in-flight limit: waiting ${wait} s, then trying again`);
    await new Promise((res) => setTimeout(res, wait * 1000));
  }
  if (!r.ok) {
    const blocked = /IMAGE_SAFETY|content moderation|safety/i.test(text);
    throw new ApiError(`HTTP ${r.status}: ${text.slice(0, 500)}` + (blocked ? "\n  the model's safety filter refused this prompt: change the wording, or try another model (--provider / --model)" : ""), r.status);
  }
  const resp = JSON.parse(text);
  // OpenRouter replies with usage.cost (US$). OpenAI replies with token counts: priced at the documented rates.
  let cost, source;
  if (cfg.provider === "openrouter") { cost = Number((resp.usage || {}).cost || 0); source = "usage.cost"; }
  else {
    cost = openaiCost(cfg.model, resp.usage);
    source = "usage-tokens";
    if (cost == null) { cost = cfg.est; source = "estimate"; console.log(`  note: no token prices known for ${cfg.model}: logged the estimate $${cost.toFixed(2)}`); }
  }
  budget.add(cost);
  const items = resp.data || [];
  if (!items.length || !items[0].b64_json) die("no image in the reply (a refusal or a filter?): " + text.slice(0, 400));
  const buf = Buffer.from(items[0].b64_json, "base64");
  const ext = sniff(buf);
  const file = ext === "png" ? out : out.replace(/\.png$/i, "." + ext);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buf);
  fs.mkdirSync(CONF, { recursive: true });
  fs.appendFileSync(COSTS, JSON.stringify({ ts: Math.floor(Date.now() / 1000), provider: cfg.provider, model: cfg.model, prompt_id: promptId, cost, cost_source: source, file: path.basename(file) }) + "\n");
  console.log(`${file}  cost=$${cost.toFixed(4)} (${source})  run total=$${budget.spent.toFixed(4)}`);
  if (ext !== "png" && toPng(file, out)) console.log(`  converted the ${ext} reply to ${out}`);
  else if (ext !== "png") console.log(`  note: the reply is ${ext}, not PNG: convert it to PNG before "pack" (any image editor)`);
  else if (cfg.backdrop === "transparent" && buf[24] === 8 && buf[28] === 0 && !hasAlpha(readPng(file)))
    console.log(`  warn: transparency was asked for but the image has none: generate it again, or use --backdrop magenta`);
}

// ---------------------------------------------------------------- PNG (8-bit, non-interlaced) read and write

function readPng(file) {
  const b = fs.readFileSync(file);
  if (sniff(b) !== "png") die(`${file}: not a PNG (${sniff(b)}); convert it to PNG first`);
  let p = 8, w, h, depth, ct, il, idat = [], pal = null, trns = null;
  while (p < b.length) {
    const len = b.readUInt32BE(p), type = b.toString("latin1", p + 4, p + 8), d = b.subarray(p + 8, p + 8 + len);
    if (type === "IHDR") { w = d.readUInt32BE(0); h = d.readUInt32BE(4); depth = d[8]; ct = d[9]; il = d[12]; }
    else if (type === "PLTE") pal = d;
    else if (type === "tRNS") trns = d;
    else if (type === "IDAT") idat.push(d);
    else if (type === "IEND") break;
    p += 12 + len;
  }
  if (depth !== 8 || il) die(`${file}: only 8-bit, non-interlaced PNGs are read (depth ${depth}, interlace ${il})`);
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ct];
  if (!ch) die(`${file}: colour type ${ct} not supported`);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * ch, px = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const row = px.subarray(y * stride, (y + 1) * stride), up = y ? px.subarray((y - 1) * stride, y * stride) : null;
    for (let i = 0; i < stride; i++) {
      const a = i >= ch ? row[i - ch] : 0, u = up ? up[i] : 0, c = up && i >= ch ? up[i - ch] : 0;
      let v = src[i];
      if (f === 1) v += a;
      else if (f === 2) v += u;
      else if (f === 3) v += (a + u) >> 1;
      else if (f === 4) { const pp = a + u - c, pa = Math.abs(pp - a), pb = Math.abs(pp - u), pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? u : c; }
      row[i] = v & 255;
    }
  }
  const rgba = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const s = i * ch, o = i * 4;
    if (ct === 6) px.copy(rgba, o, s, s + 4);
    else if (ct === 2) { rgba[o] = px[s]; rgba[o + 1] = px[s + 1]; rgba[o + 2] = px[s + 2]; rgba[o + 3] = 255; }
    else if (ct === 0) { rgba[o] = rgba[o + 1] = rgba[o + 2] = px[s]; rgba[o + 3] = 255; }
    else if (ct === 4) { rgba[o] = rgba[o + 1] = rgba[o + 2] = px[s]; rgba[o + 3] = px[s + 1]; }
    else { const k = px[s]; rgba[o] = pal[k * 3]; rgba[o + 1] = pal[k * 3 + 1]; rgba[o + 2] = pal[k * 3 + 2]; rgba[o + 3] = trns && k < trns.length ? trns[k] : 255; }
  }
  return { w, h, data: rgba };
}

// The encoder: RGBA (colour type 6), or RGB (2) when every pixel is opaque, or up to 256 colours (3, with tRNS) with
// --palette. The RGB of fully transparent pixels is written as 0 (invisible, and it packs better). Each row gets the
// PNG filter (0-4) with the smallest sum of absolute signed bytes (the usual heuristic, as libpng); deflate level 9,
// and the smaller of zlib's default and "filtered" strategies is kept.
function encodePng({ w, h, data }, { palette = false } = {}) {
  let ct, ch, px, plte = null, trns = null;
  if (palette) {
    const q = quantize({ w, h, data });
    ct = 3; ch = 1; px = q.index;
    plte = Buffer.alloc(q.colors.length * 3);
    q.colors.forEach((c, k) => { plte[k * 3] = c[0]; plte[k * 3 + 1] = c[1]; plte[k * 3 + 2] = c[2]; });
    let last = -1;
    q.colors.forEach((c, k) => { if (c[3] < 255) last = k; });
    if (last >= 0) trns = Buffer.from(q.colors.slice(0, last + 1).map((c) => c[3]));
  } else {
    let opaque = true;
    for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) { opaque = false; break; }
    ct = opaque ? 2 : 6; ch = opaque ? 3 : 4;
    px = Buffer.alloc(w * h * ch);
    for (let i = 0, o = 0; i < w * h; i++, o += ch) {
      const s = i * 4;
      if (!opaque && data[s + 3] === 0) continue; // stays 0, 0, 0, 0
      px[o] = data[s]; px[o + 1] = data[s + 1]; px[o + 2] = data[s + 2];
      if (!opaque) px[o + 3] = data[s + 3];
    }
  }
  const raw = filterRows(px, w, h, ch, ct !== 3);
  const idat = [zlib.constants.Z_DEFAULT_STRATEGY, zlib.constants.Z_FILTERED]
    .map((strategy) => zlib.deflateSync(raw, { level: 9, memLevel: 9, strategy }))
    .reduce((a, b) => (b.length < a.length ? b : a));
  const chunk = (type, d) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(d.length);
    const td = Buffer.concat([Buffer.from(type, "latin1"), d]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = ct;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr),
    ...(plte ? [chunk("PLTE", plte)] : []), ...(trns ? [chunk("tRNS", trns)] : []), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]);
}
function writePng(file, img, o = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, encodePng(img, o));
}

// Filters every row with the filter type that gives the smallest sum of |signed byte|. Palette images (adaptive =
// false) use filter 0 on every row, as the PNG spec recommends for indexed colour.
function filterRows(px, w, h, ch, adaptive = true) {
  const stride = w * ch, raw = Buffer.alloc((stride + 1) * h), zero = Buffer.alloc(stride);
  const cand = [0, 1, 2, 3, 4].map(() => Buffer.alloc(stride));
  for (let y = 0; y < h; y++) {
    const row = px.subarray(y * stride, (y + 1) * stride), up = y ? px.subarray((y - 1) * stride, y * stride) : zero;
    const dst = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    if (!adaptive) { row.copy(dst); continue; }
    let best = 0, bestSum = Infinity;
    for (let f = 0; f < 5; f++) {
      const c = cand[f];
      let sum = 0, i = 0;
      for (; i < stride; i++) {
        const a = i >= ch ? row[i - ch] : 0, u = up[i], ul = i >= ch ? up[i - ch] : 0;
        let p;
        if (f === 0) p = 0;
        else if (f === 1) p = a;
        else if (f === 2) p = u;
        else if (f === 3) p = (a + u) >> 1;
        else { const pp = a + u - ul, pa = Math.abs(pp - a), pb = Math.abs(pp - u), pc = Math.abs(pp - ul); p = pa <= pb && pa <= pc ? a : pb <= pc ? u : ul; }
        const v = (row[i] - p) & 255;
        c[i] = v;
        sum += v < 128 ? v : 256 - v;
        if (sum >= bestSum) break; // can't win any more
      }
      if (i === stride && sum < bestSum) { bestSum = sum; best = f; }
    }
    raw[y * (stride + 1)] = best;
    cand[best].copy(dst);
  }
  return raw;
}

// ---------------------------------------------------------------- resize

// Scales an image down so its larger side is at most `size` px (an image already that small is returned as it is).
// Area average (each output pixel is the exact, fractionally weighted mean of the source pixels it covers), on
// premultiplied alpha so transparent pixels don't bleed their colour into the edges; then unpremultiplied.
function shrink(img, size) {
  const { w, h, data } = img;
  const s = Math.max(w, h) / size;
  if (!(s > 1)) return img;
  const W = Math.max(1, Math.round(w / s)), H = Math.max(1, Math.round(h / s));
  const pre = new Float64Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const a = data[i * 4 + 3];
    pre[i * 4] = data[i * 4] * a; pre[i * 4 + 1] = data[i * 4 + 1] * a; pre[i * 4 + 2] = data[i * 4 + 2] * a; pre[i * 4 + 3] = a;
  }
  // per output pixel along one axis: the first source pixel and the weights of the ones it covers (they sum to 1)
  const taps = (n, N) => {
    const k = n / N, out = [];
    for (let X = 0; X < N; X++) {
      const x0 = X * k, x1 = (X + 1) * k, first = Math.floor(x0), ws = [];
      for (let x = first; x < Math.min(n, Math.ceil(x1)); x++) ws.push((Math.min(x + 1, x1) - Math.max(x, x0)) / k);
      out.push([first, ws]);
    }
    return out;
  };
  const tx = taps(w, W), ty = taps(h, H);
  const mid = new Float64Array(W * h * 4);
  for (let y = 0; y < h; y++) for (let X = 0; X < W; X++) {
    const [x0, ws] = tx[X], o = (y * W + X) * 4;
    for (let j = 0; j < ws.length; j++) { const s4 = (y * w + x0 + j) * 4, wt = ws[j]; for (let c = 0; c < 4; c++) mid[o + c] += pre[s4 + c] * wt; }
  }
  const acc = new Float64Array(W * H * 4);
  for (let Y = 0; Y < H; Y++) {
    const [y0, ws] = ty[Y], drow = Y * W * 4;
    for (let j = 0; j < ws.length; j++) {
      const wt = ws[j], srow = (y0 + j) * W * 4;
      for (let i = 0; i < W * 4; i++) acc[drow + i] += mid[srow + i] * wt;
    }
  }
  const out = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const a = acc[i * 4 + 3], A = clamp(a);
    if (!A) continue;
    out[i * 4] = clamp(acc[i * 4] / a); out[i * 4 + 1] = clamp(acc[i * 4 + 1] / a); out[i * 4 + 2] = clamp(acc[i * 4 + 2] / a); out[i * 4 + 3] = A;
  }
  return { w: W, h: H, data: out };
}

// ---------------------------------------------------------------- palette (lossy, --palette)

// Up to 256 colours with alpha. Index 0 is fully transparent; then up to 32 translucent colours for the soft edge;
// the rest are opaque (alpha exactly 255, so the figure never turns see-through). Each group gets its own median cut
// (premultiplied colour, so faint edge pixels don't take slots for colours nobody sees), refined by a few k-means
// passes, and is mapped with Floyd-Steinberg dithering (serpentine) that spreads the error only within the group.
function quantize({ w, h, data }, n = 256) {
  const N = w * h;
  // histogram on 5 bits per colour channel; alpha: 16 levels for the translucent pixels, one for the opaque ones
  const hist = new Map();
  for (let i = 0; i < N; i++) {
    const a = data[i * 4 + 3];
    if (!a) continue;
    const k = ((data[i * 4] >> 3) << 15) | ((data[i * 4 + 1] >> 3) << 10) | ((data[i * 4 + 2] >> 3) << 5) | (a === 255 ? 16 : a >> 4);
    let e = hist.get(k);
    if (!e) hist.set(k, (e = [0, 0, 0, 0, 0]));
    const f = a / 255;
    e[0] += data[i * 4] * f; e[1] += data[i * 4 + 1] * f; e[2] += data[i * 4 + 2] * f; e[3] += a; e[4]++;
  }
  const pts = [...hist.values()].map((e) => ({ c: [e[0] / e[4], e[1] / e[4], e[2] / e[4], e[3] / e[4]], n: e[4] }));
  const opq = pts.filter((p) => p.c[3] === 255), tsl = pts.filter((p) => p.c[3] < 255);
  const WT = [0.9, 1.2, 0.6, 1.5]; // channel weights: green matters most to the eye, alpha (the edge) more still
  const dist = (a, b) => { const d0 = a[0] - b[0], d1 = a[1] - b[1], d2 = a[2] - b[2], d3 = a[3] - b[3]; return d0 * d0 * WT[0] + d1 * d1 * WT[1] + d2 * d2 * WT[2] + d3 * d3 * WT[3]; };
  const near = (c, list, lo, hi) => { let bi = lo, bd = Infinity; for (let k = lo; k < hi; k++) { const d = dist(c, list[k]); if (d < bd) { bd = d; bi = k; } } return bi; };
  // median cut of one group into k colours, then k-means on its histogram
  const palette = (group, k) => {
    if (!group.length || k < 1) return [];
    const info = (b) => {
      let best = -1, ch = 0, cnt = 0;
      for (const p of b) cnt += p.n;
      let sse = 0;
      for (let c = 0; c < 4; c++) {
        let s1 = 0, s2 = 0;
        for (const p of b) { s1 += p.c[c] * p.n; s2 += p.c[c] * p.c[c] * p.n; }
        const v = (s2 - s1 * s1 / cnt) * WT[c];
        sse += v;
        if (v > best) { best = v; ch = c; }
      }
      return { b, ch, cnt, score: b.length < 2 ? 0 : sse };
    };
    const boxes = [info(group)];
    while (boxes.length < k) {
      let bi = 0;
      for (let i = 1; i < boxes.length; i++) if (boxes[i].score > boxes[bi].score) bi = i;
      const { b, ch, cnt, score } = boxes[bi];
      if (!score) break;
      b.sort((p, q) => p.c[ch] - q.c[ch]);
      let acc = 0, cut = 1;
      for (let i = 0; i < b.length - 1; i++) { acc += b[i].n; if (acc >= cnt / 2) { cut = i + 1; break; } }
      boxes.splice(bi, 1, info(b.slice(0, cut)), info(b.slice(cut)));
    }
    let pal = boxes.map(({ b, cnt }) => { const m = [0, 0, 0, 0]; for (const p of b) for (let c = 0; c < 4; c++) m[c] += p.c[c] * p.n; return m.map((v) => v / cnt); });
    for (let it = 0; it < 6; it++) {
      const sum = pal.map(() => [0, 0, 0, 0, 0]);
      for (const p of group) { const s = sum[near(p.c, pal, 0, pal.length)]; for (let c = 0; c < 4; c++) s[c] += p.c[c] * p.n; s[4] += p.n; }
      pal = pal.map((m, j) => (sum[j][4] ? sum[j].slice(0, 4).map((v) => v / sum[j][4]) : m));
    }
    return pal;
  };
  const T = opq.length ? Math.min(32, tsl.length) : n - 1;
  const straight = (m, opaque) => { const a = opaque ? 255 : Math.max(1, Math.min(254, Math.round(m[3]))); return [clamp(m[0] * 255 / a), clamp(m[1] * 255 / a), clamp(m[2] * 255 / a), a]; };
  const tc = palette(tsl, T).map((m) => straight(m, false)), oc = palette(opq, n - 1 - tc.length).map((m) => straight(m, true));
  const cols = [[0, 0, 0, 0], ...tc, ...oc], t1 = 1 + tc.length; // translucent: 1 .. t1-1, opaque: t1 .. end
  const pm = cols.map((c) => [c[0] * c[3] / 255, c[1] * c[3] / 255, c[2] * c[3] / 255, c[3]]);
  // dithered mapping in premultiplied space; the error stays within the pixel's group (opaque or translucent)
  const DITHER = 0.75, DMAX = 24; // damped and capped error: smooth gradients without lone off-colour speckles
  const index = Buffer.alloc(N), rowLen = (w + 2) * 4, err = new Float32Array(rowLen * 2), cache = new Map();
  const grp = (i) => (data[i * 4 + 3] === 255 ? 2 : data[i * 4 + 3] ? 1 : 0);
  for (let y = 0; y < h; y++) {
    const cur = (y & 1) * rowLen, nxt = ((y + 1) & 1) * rowLen, rev = y & 1, dx = rev ? -1 : 1;
    err.fill(0, nxt, nxt + rowLen);
    for (let xi = 0; xi < w; xi++) {
      const x = rev ? w - 1 - xi : xi, i = y * w + x, a0 = data[i * 4 + 3];
      if (!a0) continue; // index 0
      const g = grp(i), f = a0 / 255, e = cur + (x + 1) * 4;
      const c = [data[i * 4] * f + err[e], data[i * 4 + 1] * f + err[e + 1], data[i * 4 + 2] * f + err[e + 2], g === 2 ? 255 : a0 + err[e + 3]];
      for (let k = 0; k < 4; k++) c[k] = Math.max(0, Math.min(255, c[k]));
      if (g === 1) c[3] = Math.max(1, Math.min(254, c[3])); // keeps the cache keys of the two groups apart
      const key = ((Math.round(c[0]) << 24) | (Math.round(c[1]) << 16) | (Math.round(c[2]) << 8) | Math.round(c[3])) >>> 0;
      let k = cache.get(key);
      if (k === undefined) {
        k = g === 2 || t1 === 1 ? near(c, pm, t1 < cols.length ? t1 : 1, cols.length) : near(c, pm, 1, t1);
        if (cache.size < 4e6) cache.set(key, k);
      }
      index[i] = k;
      const d = [0, 1, 2, 3].map((q) => Math.max(-DMAX, Math.min(DMAX, (c[q] - pm[k][q]) * DITHER)));
      const spread = (row, yy, xx, wt) => { if (xx < 0 || xx >= w || grp(yy * w + xx) !== g) return; const o = row + (xx + 1) * 4; for (let q = 0; q < 4; q++) err[o + q] += d[q] * wt; };
      spread(cur, y, x + dx, 7 / 16);
      if (y + 1 < h) { spread(nxt, y + 1, x - dx, 3 / 16); spread(nxt, y + 1, x, 5 / 16); spread(nxt, y + 1, x + dx, 1 / 16); }
    }
  }
  return { colors: cols, index };
}

// ---------------------------------------------------------------- cut-out

// Removes a flat magenta backdrop (or any flat border colour close to it). The backdrop is the median border colour.
// "Keyness" = how magenta a pixel is (min(R,B) - G). Strongly keyed pixels connected to the border, and big enclosed
// pockets (the gap between an arm and the body), become transparent. In a 3 px band around them (and for clearly magenta
// pixels up to 24 px in, such as gaps between hair strands) the alpha follows
// the keyness, the backdrop colour is unmixed and the magenta spill is removed. Inside the figure nothing changes.
function cutout(img, { mirror = false } = {}) {
  const { w, h, data } = img;
  const border = [];
  for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) border.push(y * w, y * w + w - 1);
  const med = (c) => { const v = border.map((i) => data[i * 4 + c]).sort((a, b) => a - b); return v[v.length >> 1]; };
  const bg = [med(0), med(1), med(2)];
  const kbg = Math.min(bg[0], bg[2]) - bg[1];
  if (kbg < 120) console.log(`  warn: the border colour rgb(${bg}) is not magenta: the cut-out may be poor; regenerate on #FF00FF`);
  const N = w * h, key = new Int16Array(N);
  for (let i = 0; i < N; i++) key[i] = Math.min(data[i * 4], data[i * 4 + 2]) - data[i * 4 + 1];
  const hi = kbg * 0.7;
  // components of strongly keyed pixels
  const lab = new Int32Array(N).fill(-1), clear = new Uint8Array(N), stack = [];
  for (let s = 0; s < N; s++) {
    if (lab[s] !== -1 || key[s] < hi) continue;
    const comp = []; let touches = false; lab[s] = s; stack.push(s);
    while (stack.length) {
      const i = stack.pop(); comp.push(i);
      const x = i % w, y = (i / w) | 0;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) touches = true;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1])
        if (j >= 0 && lab[j] === -1 && key[j] >= hi) { lab[j] = s; stack.push(j); }
    }
    // any strongly magenta patch is backdrop: the subject has no magenta (the prompts say so); 20 px keeps single specks
    if (touches || comp.length > 20) for (const i of comp) clear[i] = 1;
  }
  // distance (4-neighbour steps) from the cleared area, up to SPILL px: a breadth-first pass from every cleared pixel
  const SPILL = 24, dist = new Uint8Array(N).fill(255), q = new Int32Array(N);
  let qh = 0, qt = 0;
  for (let i = 0; i < N; i++) if (clear[i]) { dist[i] = 0; q[qt++] = i; }
  while (qh < qt) {
    const i = q[qh++], dn = dist[i] + 1;
    if (dn > SPILL) continue;
    const x = i % w, y = (i / w) | 0;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1])
      if (j >= 0 && dist[j] === 255) { dist[j] = dn; q[qt++] = j; }
  }
  const out = Buffer.alloc(N * 4);
  for (let i = 0; i < N; i++) {
    const o = i * 4;
    let r = data[o], g = data[o + 1], b = data[o + 2], a = 255;
    if (clear[i]) { a = 0; r = g = b = 0; }
    else if (dist[i] <= SPILL || (key[i] > 40 && Math.abs(r - b) < 60)) {
      // within 3 px of the backdrop, or a clearly magenta pixel (a gap between hair strands near the edge, or a shadowed
      // gap in a fringe anywhere: the subject has no magenta): the alpha follows the keyness, mixing linearly:
      // key = t * kFigure + (1 - t) * kbg, with kFigure about -20 for most colours
      if (dist[i] <= 3 || key[i] > 40) {
        const t = Math.max(0, Math.min(1, (kbg - key[i]) / (kbg + 20)));
        a = Math.round(t * 255);
        if (t >= 0.15 && t < 1) { r = (r - (1 - t) * bg[0]) / t; g = (g - (1 - t) * bg[1]) / t; b = (b - (1 - t) * bg[2]) / t; }
      }
      // magenta spill (red and blue both above green) is taken out of every pixel near the backdrop
      const spill = Math.min(r, b) - g;
      if (spill > 0) { r -= spill; b -= spill; }
    }
    out[o] = clamp(r); out[o + 1] = clamp(g); out[o + 2] = clamp(b); out[o + 3] = a;
  }
  let res = { w, h, data: out };
  if (mirror) res = flip(res);
  return res;
}
const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));

// The cut-out step for one image: an image that already has transparency (GPT Image with background "transparent")
// is kept as it is (only mirrored); an opaque one gets the magenta cut-out.
function keyOut(img, { mirror = false } = {}, name = "") {
  if (hasAlpha(img)) {
    console.log(`  ${name}: already transparent, no magenta cut-out`);
    return mirror ? flip(img) : img;
  }
  return cutout(img, { mirror });
}

function flip({ w, h, data }) {
  const o = Buffer.alloc(data.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.copy(o, (y * w + (w - 1 - x)) * 4, (y * w + x) * 4, (y * w + x) * 4 + 4);
  return { w, h, data: o };
}

// Framing check against docs/packs.md: the figure reaches the bottom edge, the head is near the top, it is centred.
function frameCheck(name, { w, h, data }) {
  let top = h, left = w, right = -1, bottomRow = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > 128) {
    if (y < top) top = y;
    if (x < left) left = x;
    if (x > right) right = x;
    if (y === h - 1) bottomRow++;
  }
  const warn = [];
  if (right < 0) return [`${name}: empty after the cut-out (the subject was keyed out: magenta or purple on the subject?)`];
  if (bottomRow < w * 0.15) warn.push("the figure does not reach the bottom edge (it should be cut off at the hips)");
  if (top / h > 0.2) warn.push(`the head starts ${Math.round((top / h) * 100)}% down (aim for about 8%)`);
  const centre = (left + right) / 2 / w;
  if (Math.abs(centre - 0.5) > 0.12) warn.push(`the figure is off centre (${Math.round(centre * 100)}% across)`);
  return warn.map((m) => `${name}: ${m}`);
}

// ---------------------------------------------------------------- contact sheet

function sheet(out, files, cell = 256) {
  const cols = Math.min(4, files.length), rows = Math.ceil(files.length / cols);
  const W = cols * cell, H = rows * cell, d = Buffer.alloc(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = ((x >> 4) + (y >> 4)) & 1 ? 205 : 245, o = (y * W + x) * 4;
    d[o] = d[o + 1] = d[o + 2] = v; d[o + 3] = 255;
  }
  files.forEach((f, n) => {
    const img = typeof f === "string" ? readPng(f) : f.img, s = Math.max(img.w, img.h) / cell;
    const cw = Math.floor(img.w / s), chh = Math.floor(img.h / s), ox = (n % cols) * cell + ((cell - cw) >> 1), oy = Math.floor(n / cols) * cell + ((cell - chh) >> 1);
    for (let y = 0; y < chh; y++) for (let x = 0; x < cw; x++) {
      let r = 0, g = 0, b = 0, a = 0, c = 0;
      for (let sy = Math.floor(y * s); sy < Math.floor((y + 1) * s); sy++) for (let sx = Math.floor(x * s); sx < Math.floor((x + 1) * s); sx++) {
        const i = (sy * img.w + sx) * 4, al = img.data[i + 3] / 255;
        r += img.data[i] * al; g += img.data[i + 1] * al; b += img.data[i + 2] * al; a += al; c++;
      }
      if (!c || !a) continue;
      const al = a / c, o = ((oy + y) * W + ox + x) * 4;
      d[o] = clamp(r / a * al + d[o] * (1 - al)); d[o + 1] = clamp(g / a * al + d[o + 1] * (1 - al)); d[o + 2] = clamp(b / a * al + d[o + 2] * (1 - al));
    }
  });
  writePng(out, { w: W, h: H, data: d });
  console.log(`sheet ${out}: ${files.map((f) => typeof f === "string" ? path.basename(path.dirname(f)) + "/" + path.basename(f) : f.name).join(", ")} (left to right, top to bottom)`);
}

// ---------------------------------------------------------------- facing

// A pack's characters with the way their art looks: the character's own "facing", else the pack's, else "left" (docs/packs.md).
function facingOf(pack, c) { return (c && c.facing) || (pack && pack.facing) || "left"; }

// The overlay stands the player on the left and everyone else on the right, each turned toward the middle: art that looks
// left is mirrored on the left side only, art that looks right on the right side only. So the picture of a character on
// the RIGHT is the art as it is when facing is "left" and mirrored when it is "right"; all of them must then look left.
// "--set a=right,b=left" (folder name or character id) writes the facing into pack.json (nothing is written when it is
// the pack's own); the result lists every character and writes the check sheet.
function facingCheck(packDir, set = {}, outPng = "") {
  const pj = path.join(packDir, "pack.json");
  if (!fs.existsSync(pj)) throw new Error(`${pj} not found`);
  const pack = JSON.parse(fs.readFileSync(pj, "utf8"));
  const chars = pack.characters || {};
  const find = (key) => Object.keys(chars).find((id) => id === key || String(chars[id].folder || "").toLowerCase() === key.toLowerCase());
  for (const [key, side] of Object.entries(set)) {
    if (side !== "left" && side !== "right") throw new Error(`--set ${key}=${side}: facing is left or right`);
    const id = find(key);
    if (!id) throw new Error(`--set ${key}: no such character in ${pj} (folders: ${Object.values(chars).map((c) => c.folder).join(", ")})`);
    if (side === (pack.facing || "left")) delete chars[id].facing; else chars[id].facing = side;
  }
  if (Object.keys(set).length) fs.writeFileSync(pj, JSON.stringify(pack, null, 2) + "\n");
  const rows = [], shown = [];
  for (const [id, c] of Object.entries(chars)) {
    const dir = path.join(packDir, c.folder || "");
    const file = ["default.png", ...(fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.png$/i.test(f)).sort() : [])].map((f) => path.join(dir, f)).find((f) => fs.existsSync(f));
    const facing = facingOf(pack, c);
    rows.push({ id, folder: c.folder, facing, own: !!c.facing, image: file || "" });
    if (file) { const img = readPng(file); shown.push({ img: facing === "right" ? flip(img) : img, name: `${c.folder} (${facing})` }); }
  }
  if (outPng && shown.length) { fs.mkdirSync(path.dirname(path.resolve(outPng)), { recursive: true }); sheet(outPng, shown); }
  return rows;
}

// ---------------------------------------------------------------- commands

function opts(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) {
      const k = argv[i].slice(2);
      if (i + 1 < argv.length && !argv[i + 1].startsWith("--")) o[k] = argv[++i];
      else o[k] = true;
    } else o._.push(argv[i]);
  }
  return o;
}
class ApiError extends Error { constructor(m, status) { super(m); this.status = status; } }
function die(m) { console.error("ERROR " + m); process.exit(1); }
const refsOf = (c, dir) => (c.refs || []).map((r) => path.resolve(dir, r));

// --size N (default 1024) and --palette for pack / cutout / shrink
function outOpts(o) {
  const size = o.size === undefined ? 1024 : Number(o.size);
  if (!Number.isInteger(size) || size < 16) die(`--size wants a whole number of pixels (16 or more), not '${o.size}'`);
  return { size, palette: !!o.palette };
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const o = opts(rest);
  const dir = o.char ? path.resolve(o.char) : null;
  const need = () => { if (!dir) die("--char <dir> is required"); };
  const budgetFor = (cfg) => new Budget(Number(o.budget || 0.5), cfg.est);

  if (cmd === "init") {
    need();
    const f = path.join(dir, "character.json");
    if (fs.existsSync(f)) die(`${f} exists`);
    if (o.race && !RACES[o.race]) die(`unknown race '${o.race}': ${Object.keys(RACES).join(", ")}`);
    const cfg = config(o);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(f, JSON.stringify({
      provider: cfg.provider,
      model: cfg.model,
      id: o.id || "TODO Plugin.esm|XXXXXX or player",
      name: o.name || "TODO",
      folder: (o.folder || o.name || path.basename(dir)).toLowerCase().replace(/[^a-z0-9_-]+/g, "-"),
      sex: o.sex || "female",
      race: o.race || "nord",
      look: o.look || "TODO face, age, eyes, hair, build, one or two marks that make them recognisable",
      outfit: o.outfit || "TODO what they wear in game, top to hips",
      palette: o.palette || "",
      keep: o.keep || "TODO the short list the edits keep: same face, same <hair>, same <outfit pieces>",
      refs: [],
      facing: "left",
    }, null, 2) + "\n");
    const todo = ["look", "outfit", "keep"].filter((k) => !o[k]);
    console.log(`wrote ${f}: ` + (todo.length ? `fill in ${todo.join(", ")} (--${todo[0]} "..." on init, or edit the file; docs/portraits.md, step 2)` : "ready for prompt / base") + `. ${cfg.provider}, ${cfg.model}, backdrop ${cfg.backdrop}`);
  } else if (cmd === "prompt") {
    need();
    const c = loadChar(dir), cfg = config(o, c);
    console.log(o.emotion ? editPrompt(c, o.emotion, cfg) : basePrompt(c, dir, cfg));
  } else if (cmd === "base") {
    need();
    const c = loadChar(dir), n = Number(o.n || 1), cfg = config(o, c), budget = budgetFor(cfg);
    console.log(`${cfg.provider}, ${cfg.model}, backdrop ${cfg.backdrop}${cfg.quality ? ", quality " + cfg.quality : ""}`);
    // the next free numbers: an earlier base (maybe the approved one) is never overwritten
    const first = nextBase(dir);
    for (let i = first; i < first + n; i++)
      await generate({ prompt: basePrompt(c, dir, cfg), refs: refsOf(c, dir), out: path.join(dir, `base-${i}.png`), promptId: `${c.folder}-base`, budget, dry: o["dry-run"], cfg });
  } else if (cmd === "approve") {
    need();
    if (!o.base) die("--base <the base you picked, e.g. base-2.png> is required");
    const f = path.join(dir, "character.json"), src = path.resolve(dir, o.base);
    if (!fs.existsSync(f)) die(`no ${f}: run "init --char ${dir}" first`);
    if (!fs.existsSync(src)) die(`no ${src}`);
    const b = fs.readFileSync(src);
    if (sniff(b) !== "png") die(`${src} is ${sniff(b)}, not PNG: convert it to PNG first`);
    fs.writeFileSync(path.join(dir, "approved.png"), b);
    const c = JSON.parse(fs.readFileSync(f, "utf8"));
    c.approved = path.relative(dir, src).split(path.sep).join("/");
    fs.writeFileSync(f, JSON.stringify(c, null, 2) + "\n");
    console.log(`approved ${c.approved}: copied to ${path.join(dir, "approved.png")} and recorded in character.json; emotions and pack use it by default`);
  } else if (cmd === "models") {
    const r = await fetch("https://openrouter.ai/api/v1/images/models");
    if (!r.ok) die(`HTTP ${r.status} from OpenRouter's /api/v1/images/models`);
    const j = await r.json();
    let rows = modelRows(j.data || j);
    if (o.transparent) rows = rows.filter((x) => x.transparent);
    if (o.json) { console.log(JSON.stringify(rows, null, 1)); return; }
    const w = Math.max(5, ...rows.map((x) => x.id.length));
    console.log(`${"model".padEnd(w)}  transparent  formats             refs  2:3`);
    for (const x of rows) console.log(`${x.id.padEnd(w)}  ${(x.transparent ? "yes" : "no").padEnd(11)}  ${(x.formats.join(",") || "-").padEnd(18)}  ${String(x.refs).padStart(4)}  ${x.portrait ? "yes" : "no"}`);
    console.log(`${rows.length} model(s). transparent: takes background "transparent" (no magenta cut-out needed). formats: the output_format values it takes ("-": none, the reply comes as the model sends it and is converted to PNG here). refs: reference images it takes (0: no edits, so no emotions).`);
  } else if (cmd === "emotions") {
    need();
    const c = loadChar(dir), base = baseFile(dir, o), cfg = config(o, c), budget = budgetFor(cfg);
    if (!fs.existsSync(base)) die(`no ${base}`);
    console.log(`${cfg.provider}, ${cfg.model}, backdrop ${cfg.backdrop}${cfg.quality ? ", quality " + cfg.quality : ""}`);
    let list = o.only ? String(o.only).split(",") : DEFAULT_EMOTIONS;
    if (!o.only) {
      const none = list.filter((e) => !emotionLine(c, e));
      if (none.length) console.log(`skipped (no line on this PC): ${none.join(", ")}; add them under "emotions" in character.json or in ${path.relative(process.cwd(), LOCAL_PROMPTS)}`);
      list = list.filter((e) => emotionLine(c, e));
    }
    // one refused or failed emotion doesn't stop the others; a 401/402 (key, credit) stops the run
    const failed = [];
    for (const e of list) {
      try {
        await generate({ prompt: editPrompt(c, e, cfg), refs: [base], out: path.join(dir, "emo", `${e}.png`), promptId: `${c.folder}-${e}`, budget, dry: o["dry-run"], cfg });
      } catch (err) {
        if (!(err instanceof ApiError) || err.status === 401 || err.status === 402) throw err;
        console.log(`ERROR ${e}: ${err.message}`);
        failed.push(e);
      }
    }
    if (failed.length) { console.log(`not made: ${failed.join(", ")} (run again with --only ${failed.join(",")})`); process.exitCode = 1; }
  } else if (cmd === "pack") {
    need();
    if (!o.pack) die("--pack <pack folder> is required");
    const c = loadChar(dir), packDir = path.resolve(o.pack), base = baseFile(dir, o);
    if (!/^[a-z0-9_-]+$/.test(path.basename(packDir))) die(`the pack folder name is the pack id: a-z, 0-9, - and _ only (${path.basename(packDir)})`);
    if (/^TODO/.test(c.id) || !(c.id === "player" || /^[^|]+\.(esm|esp|esl)\|[0-9A-Fa-f]{6}$/.test(c.id))) die(`character.json "id" must be "player" or "Plugin.esm|XXXXXX" (6 hex digits), not '${c.id}'`);
    const mirror = new Set(o.mirror ? String(o.mirror).split(",") : []), oo = outOpts(o);
    const charDir = path.join(packDir, c.folder), written = [], warns = [];
    const jobs = [["default", base]];
    const emo = path.join(dir, "emo");
    if (fs.existsSync(emo)) for (const f of fs.readdirSync(emo).sort()) if (/\.png$/i.test(f)) jobs.push([f.replace(/\.png$/i, "").toLowerCase(), path.join(emo, f)]);
    for (const [name, src] of jobs) {
      if (!/^[a-z0-9_-]+$/.test(name)) { warns.push(`${src}: skipped, an emotion name is a-z, 0-9, - and _ only`); continue; }
      const img = shrink(keyOut(readPng(src), { mirror: mirror.has(name) }, `${c.folder}/${name}.png`), oo.size);
      const dst = path.join(charDir, `${name}.png`);
      writePng(dst, img, oo);
      warns.push(...frameCheck(`${c.folder}/${name}.png`, img));
      written.push(dst);
    }
    const pj = path.join(packDir, "pack.json");
    const pack = fs.existsSync(pj) ? JSON.parse(fs.readFileSync(pj, "utf8")) : { name: o["pack-name"] || path.basename(packDir), author: o.author || "", version: "1.0.0", description: "", facing: "left", scale: 1.0, characters: {} };
    pack.characters = pack.characters || {};
    const entry = { folder: c.folder, name: c.name };
    if ((c.facing || "left") !== (pack.facing || "left")) entry.facing = c.facing;
    pack.characters[c.id] = entry;
    fs.writeFileSync(pj, JSON.stringify(pack, null, 2) + "\n");
    console.log(`wrote ${written.length} image(s) to ${charDir} and ${pj}`);
    for (const w of warns) console.log("  warn: " + w);
    sheet(path.join(dir, "sheet.png"), written);
  } else if (cmd === "cutout") {
    const [src, dst] = o._;
    if (!src || !dst) die("cutout <in.png> <out.png> [--mirror] [--size N] [--palette]");
    const oo = outOpts(o), img = shrink(keyOut(readPng(src), { mirror: !!o.mirror }, path.basename(dst)), oo.size);
    writePng(dst, img, oo);
    for (const w of frameCheck(path.basename(dst), img)) console.log("  warn: " + w);
    console.log(`wrote ${dst}`);
  } else if (cmd === "shrink") {
    const [src, dst] = o._;
    if (!src || !dst) die("shrink <in.png> <out.png> [--size 1024] [--palette]");
    const oo = outOpts(o), before = fs.statSync(src).size, img = readPng(src), out = shrink(img, oo.size);
    writePng(dst, out, oo);
    const after = fs.statSync(dst).size;
    console.log(`wrote ${dst}: ${img.w}x${img.h} -> ${out.w}x${out.h}, ${Math.round(before / 1024)} KB -> ${Math.round(after / 1024)} KB${oo.palette ? " (palette)" : ""}`);
  } else if (cmd === "sheet") {
    const [out, ...items] = o._;
    if (!out || !items.length) die("sheet <out.png> <file or dir> ...");
    const files = items.flatMap((x) => fs.statSync(x).isDirectory() ? fs.readdirSync(x).filter((f) => /\.png$/i.test(f)).sort().map((f) => path.join(x, f)) : [x]);
    sheet(out, files);
  } else if (cmd === "facing") {
    const [packDir] = o._;
    if (!packDir) die("facing <pack dir> [--set colette=right,faralda=left] [--out check.png]");
    const set = {};
    if (o.set) for (const part of String(o.set).split(",")) { const [k, v] = part.split("="); if (!k || !v) die(`--set wants name=left|right, not '${part}'`); set[k.trim()] = v.trim(); }
    let rows;
    try { rows = facingCheck(path.resolve(packDir), set, o.out === true ? "" : o.out || path.join("out", "facing-check.png")); } catch (e) { die(e.message); }
    for (const r of rows) console.log(`${r.folder.padEnd(20)} ${r.facing}${r.own ? "" : " (pack's)"}${r.image ? "" : "  no image"}`);
    console.log("Look at the sheet: every figure must look left, toward the middle of the screen. One that looks right: --set <folder>=right (or left for the reverse).");
  } else {
    const src = fs.readFileSync(__filename, "utf8").split("\n");
    console.log(src.slice(1, src.findIndex((l) => l.startsWith('"use strict"'))).map((l) => l.replace(/^\/\/ ?/, "")).join("\n"));
    process.exit(cmd ? 1 : 0);
  }
}

if (require.main === module) main().catch((e) => die(e.stack || String(e)));
module.exports = { facingCheck, facingOf, flip, readPng, writePng, encodePng, shrink, quantize, cutout, keyOut, hasAlpha, frameCheck, basePrompt, editPrompt, config, buildRequest, generate, openaiCost, Budget, nextBase, modelRows, RACES, EMOTIONS };
