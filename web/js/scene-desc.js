// What a scene shows, in words: the scene descriptions, intents (mood) and positions of OStimNet, and for scenes
// without a description the auto-description of OStim Navigator. Both are by tetherball88
// (https://github.com/tetherball88/OStimNet, https://github.com/tetherball88/OStimNavigator) and used with the
// author's permission (not covered by OStim VN's licence): the description builder below is a JavaScript port of OStim Navigator's
// SceneDescriptionBuilder.cpp. Its wording (the phrase tables of SceneDescriptionData.h and the builder's sentence
// templates) is not in the repo: tools/ostimnet-data.js extracts it into data/local/scene-tables.json. Without it a
// scene with no description gets a plain line of OStim's codewords (codewordLine()).
// Shared by the Studio page (scene picker, live MCP) and tools/studio-mcp (scene records of js/mcp/scenes.js).
//   notes(local, installed, actions, tables) -> N      the OStimNet data: the local copy (data/local/ostimnet-scenes.json), then installed over it
//   annotate(records, N)                              sets desc, descFrom ("ostimnet" | "inherited" | "auto"), intent, positions
//   build(record, N)                                  the auto-description, with {{scenedata.actors.N}} placeholders
//   fill(text, names) / namesFor(record) / short(record, names, max)
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.OsvSceneDesc = factory();
})(typeof self !== "undefined" ? self : this, function () {
"use strict";

// ---------------------------------------------------------------- tables (OStim Navigator's SceneDescriptionData.h)
const POSITIONS = ["missionary","butterfly","matingpress","piledriver","anvil","bridge","seashell","cowgirl","reversecowgirl","amazon","doggystyle","prone","standing","bodyguard","nelson","carry","spooning","scissors","pretzel","lap","lotus","reverselotus","facesitting","sixtynine","spitroast","wheelbarrow","idle"];
const POSITION_ALIASES = {"69":"sixtynine","mating-press":"matingpress","mating press":"matingpress","pile-driver":"piledriver","pile driver":"piledriver","reverse-cowgirl":"reversecowgirl","reverse cowgirl":"reversecowgirl","rcg":"reversecowgirl","girl on top":"cowgirl","doggy":"doggystyle","doggy-style":"doggystyle","doggy style":"doggystyle","prone bone":"prone","prone-bone":"prone","full nelson":"nelson","fullnelson":"nelson","spoon":"spooning","scissoring":"scissors","lap dance":"lap","lapdance":"lap","lotus position":"lotus","reverse lotus":"reverselotus","face-sitting":"facesitting","face sitting":"facesitting","queening":"facesitting","sixty-nine":"sixtynine","sixty nine":"sixtynine","spit-roast":"spitroast","spit roast":"spitroast","spitroasting":"spitroast","wheel barrow":"wheelbarrow","wheel-barrow":"wheelbarrow","rest":"idle","resting":"idle"};
const POSITION_COMMON = {"prone":"prone bone","reversecowgirl":"reverse cowgirl","matingpress":"mating press","piledriver":"pile driver","reverselotus":"reverse lotus","sixtynine":"sixty-nine","spitroast":"spit roast"};
const ACTOR_TAG_LABELS = {"allfours":"on all fours","bendover":"bent over","drowsy":"drowsy","facingaway":"facing away","handstanding":"handstanding","kneeling":"kneeling","lyingback":"lying on their back","lyingbottom":"lying on the bottom","lyingfront":"lying face-down","lyingside":"lying on their side","onbottom":"on the bottom","ontop":"on top","sitting":"sitting","sleeping":"sleeping","legsover":"legs over","legsup":"legs up","legswrapped":"legs wrapped","levitated":"levitated","restrained":"restrained","spreadlegs":"legs spread","squatting":"squatting","standing":"standing","suspended":"suspended","upsidedown":"upside-down","climaxing":"climaxing"};
const TYPO_ALIASES = {"holdinleg":"holdingleg","holdinghigh":"holdingthigh","fingeringmouth":"oralfingering"};
const SELF_ACTIONS = ["malemasturbation","femalemasturbation","fingerinmouthmasturbation"];
const FURNITURE = {"alchemytable":["at","an alchemy table"],"bench":["on","a bench"],"chair":["on","a chair"],"cookingpot":["at","a cooking pot"],"enchantingtable":["at","an enchanting table"],"shelf":["against","a shelf"],"table":["on","a table"],"tableleanmarker":["against","a table"],"tableleanmarkerbbls":["against","a table"],"wall":["against","a wall"],"wardrobe":["against","a wardrobe"],"wardrobethick":["against","a wardrobe"],"wardrobethin":["against","a wardrobe"],"bed":["on","a bed"],"singlebed":["on","a bed"],"doublebed":["on","a bed"],"bedroll":["on","a bedroll"]};
const INTENTS = ["platonic","romantic","lustful","transactional","dom","aggressive"];
const SEXUAL_ACTIONS = ["vaginalsex","analsex","tribbing","vaginaltailsex","analtailsex","blowjob","deepthroating","deepthroat","vulvaleating","cunnilingus","vulvallicking","lickingvagina","anallicking","anilingus","rimjob","penilelicking","lickingpenis","testicularlicking","lickingtesticles","lickingnipple","suckingnipple","3pp_kissfellatio1","3pp_kissfellatio2","3pp_lickingpenis","3pp_cunnilingus","handjob","footjob","boobjob","thighjob","buttjob","tailjob","3pp_boobjob","3pp_buttjob","vaginalfingering","vaginalfisting","vaginaltoying","analfingering","analfisting","analtoying","oraltoying","grindingpenis","grindingthigh","grindingfoot","grindingobject","vulvalrubbing","rubbingclitoris","rubbingpenisagainstface","gropingbreast","gropingbutt","gropingtesticles","oralfingering","breastslapping","3pp_gropingbreast","3pp_gropingbutt","facial","cumonbutt","cumonchest","cumonvulva","malemasturbation","femalemasturbation","fingerinmouthmasturbation"];

// The wording (OStim Navigator's) is not in the repo: tools/ostimnet-data.js makes data/local/scene-tables.json and the
// Studio hands it to notes(). PHRASES: type -> [actorDrives, targetDrives, thirdPartyDrives, modifierPhrase, selfPhrase,
// mutualPhrase, actorOrgan, targetOrgan, tier (1 primary, 2 secondary, 3 supporting, 4 silent), isTwoSided,
// isCollapsibleMutual]. W: the builder's templates: geometryRoles { position: [wording, wording when the target is the
// subject] }, suffixes { dp, spitroast, sixtynine }, twoHands, groupSelf { male, female }, shaft, strapon.
let GEOMETRY = {}, BODY_PART_LABELS = {}, W = {};
const PHRASE = {};
function setTables(t) {
  for (const k of Object.keys(PHRASE)) delete PHRASE[k];
  GEOMETRY = (t && t.geometry) || {};
  BODY_PART_LABELS = (t && t.bodyParts) || {};
  W = t || {};
  for (const [k, a] of Object.entries((t && t.phrases) || {}))
    PHRASE[k] = { actorDrives: a[0], targetDrives: a[1], thirdPartyDrives: a[2], modifierPhrase: a[3], selfPhrase: a[4], mutualPhrase: a[5], actorOrgan: a[6], targetOrgan: a[7], tier: a[8], isTwoSided: a[9], isCollapsibleMutual: a[10] };
}
const SELF = new Set(SELF_ACTIONS);
const FALLBACK_ALIASES = { sex: "vaginalsex", anal: "analsex", bj: "blowjob", deepthroat: "deepthroating", cunnilingus: "vulvaleating", lickingvagina: "vulvallicking",
  lickingpussy: "vulvallicking", lickingpenis: "penilelicking", lickingtesticles: "testicularlicking", anilingus: "rimjob", lickinganus: "anallicking", rubbingclitoris: "vulvalrubbing",
  fingering: "vaginalfingering", fisting: "vaginalfisting", toying: "vaginaltoying", hug: "hugging", cuddle: "cuddling", kiss: "kissing", frenchkiss: "frenchkissing", massage: "massaging",
  vampirebite: "vampirebiting", breastslide: "breastsliding", spank: "spanking", choke: "choking", mount: "mounting", spoon: "spooning" };
const HAND_ACTIONS = new Set(["holdingarm", "holdingbody", "holdingchin", "holdingfoot", "holdinghand", "holdinghead", "holdinghip", "holdingleg", "holdingneck", "holdingthigh",
  "handjob", "vaginalfingering", "vaginalfisting", "analfingering", "analfisting", "vulvalrubbing", "malemasturbation", "femalemasturbation", "fingerinmouthmasturbation",
  "vaginaltoying", "analtoying", "oraltoying", "gropingbreast", "gropingchest", "gropingbutt", "gropingtesticles", "3pp_gropingbreast", "3pp_gropingbutt",
  "oralfingering", "choking", "spanking", "breastslapping", "pullinghair", "pullingtail", "massaging", "pattinghead", "strokinghead", "strokingtail", "ticklingfoot", "reading", "hugging"]);
const NO_HAND_QUALIFIER = new Set(["holdingbody", "hugging", "cuddling", "massaging", "massagingtail", "reading"]);

// ---------------------------------------------------------------- the OStim action table (aliases, tags, hand)

function actionDb(N) {
  if (N && N._db) return N._db;
  const actions = (N && N.actions) || {}, alias = new Map();
  for (const [t, a] of Object.entries(actions)) for (const x of a[0] || []) alias.set(x, t);
  const db = {
    resolve: (raw) => { const l = String(raw).toLowerCase(); return alias.get(l) || l; },
    find: (t) => actions[db.resolve(t)] || actions.default || null,
    hasTag: (t, tag) => { const a = db.find(t); return !!a && (a[1] || []).includes(tag); },
    usesHand: (t) => { const a = actions[db.resolve(t)]; return (a && a[2] === 1) || HAND_ACTIONS.has(t); },
    phrase: (t) => {
      if (PHRASE[t]) return PHRASE[t];
      const a = db.find(t);
      for (const x of (a && a[0]) || []) if (PHRASE[x]) return PHRASE[x];
      return null;
    },
  };
  if (N) N._db = db;
  return db;
}
function canonical(raw, db) {
  let r = db.resolve(raw);
  if (TYPO_ALIASES[r]) r = db.resolve(TYPO_ALIASES[r]);
  if (!PHRASE[r] && FALLBACK_ALIASES[r]) r = FALLBACK_ALIASES[r];
  return r;
}

// ---------------------------------------------------------------- actors

const ref = (i) => "{{scenedata.actors." + i + "}}";
function profile(a, i, tags) {
  const s = String((a && a.intendedSex) || "").toLowerCase();
  const sex = s === "male" ? "M" : s === "female" ? "F" : "";
  return { index: i, ref: ref(i), sex, hasStrapon: false, isClimaxing: tags.includes("climaxing"),
    poss: sex === "M" ? "his" : sex === "F" ? "her" : "their", refl: sex === "M" ? "himself" : sex === "F" ? "herself" : "themselves", of: ref(i) + "'s" };
}
function targetModPoss(P, subj, t) {
  if (t < 0 || t >= P.length) return "their";
  const T = P[t];
  if (P.length === 2 && subj >= 0 && subj < P.length && subj !== t && P[subj].sex !== T.sex && T.sex) return T.poss;
  return T.of;
}
// organ: an OStim body-part requirement id; owner.hasStrapon swaps the two the strap-on stands for
function organWord(organ, owner) {
  if (owner.hasStrapon && (organ === "penis" || organ === "testicles")) return W.strapon || organ;
  return (organ && BODY_PART_LABELS[organ]) || organ || "";
}
const shaftWord = (organ, owner) => (organ === "penis" && owner.hasStrapon ? W.strapon || organ : W.shaft || "");
const humanize = (raw) => String(raw).replace(/[_-]+/g, " ").replace(/ +/g, " ");
function joinAnd(items) {
  if (!items.length) return "";
  if (items.length === 1) return items[0];
  if (items.length === 2) return items[0] + " and " + items[1];
  return items.slice(0, -1).join(", ") + ", and " + items[items.length - 1];
}
function joinModifiers(mods) {
  if (mods.length < 2) return mods[0] || "";
  const pre = (s) => { const a = s.indexOf(" "); const b = a < 0 ? -1 : s.indexOf(" ", a + 1); return b < 0 ? ["", s] : [s.slice(0, b + 1), s.slice(b + 1)]; };
  const out = [];
  for (let i = 0; i < mods.length;) {
    const [p, t] = pre(mods[i]);
    if (p && t) {
      const tails = [t]; let j = i + 1;
      while (j < mods.length) { const [p2, t2] = pre(mods[j]); if (p2 === p && t2) { tails.push(t2); j++; } else break; }
      if (tails.length > 1) { out.push(p + joinAnd(tails)); i = j; continue; }
    }
    out.push(mods[i]); i++;
  }
  return joinAnd(out);
}

function furniturePhrase(rec) {
  const l = String(rec.furniture || "").toLowerCase();
  if (!l || l === "none" || l === "floor") return "";
  if (FURNITURE[l]) return FURNITURE[l][0] + " " + FURNITURE[l][1];
  return "on " + (/^[aeiou]/.test(l) ? "an" : "a") + " " + humanize(l);
}

function posture(rawTags, P) {
  const tags = new Set(rawTags.map((t) => { t = String(t).toLowerCase(); return t === "acingaway" ? "facingaway" : t === "laying" ? "lyingback" : t; }));
  const has = (t) => tags.has(t);
  const info = { verbSingular: "", verbPlural: "", modifiers: "", hasStance: false, prefersFurniture: false,
    isFacingAway: has("facingaway"), isRearEntryPosture: has("allfours") || has("bendover") || has("lyingfront") };
  info.isLyingBack = has("lyingback") || has("lyingbottom") || has("onbottom");
  info.isLyingBackOrSitting = info.isLyingBack || has("sitting");
  info.isLyingBackOrSide = info.isLyingBack || has("lyingside");
  const poss = P.poss;
  const stances = [
    [() => has("allfours"), "is on all fours", "are on all fours", "allfours", true],
    [() => has("bendover") && has("standing"), "stands bent over", "stand bent over", "bendover_standing", false],
    [() => has("bendover") && has("kneeling"), "kneels bent over", "kneel bent over", "bendover_kneeling", true],
    [() => has("bendover"), "bends over", "bend over", "bendover", false],
    [() => has("handstanding"), "does a handstand", "do handstands", "handstanding", false],
    [() => has("lyingback"), "lies on " + poss + " back", "lie on their backs", "lyingback", true],
    [() => has("lyingfront"), "lies face-down", "lie face-down", "lyingfront", true],
    [() => has("lyingside"), "lies on " + poss + " side", "lie on their sides", "lyingside", true],
    [() => has("lyingbottom"), "lies on the bottom", "lie on the bottom", "lyingbottom", true],
    [() => has("squatting"), "squats", "squat", "squatting", false],
    [() => has("kneeling"), "kneels", "kneel", "kneeling", true],
    [() => has("sitting"), "sits", "sit", "sitting", true],
    [() => has("standing"), "stands", "stand", "standing", false],
    [() => has("suspended"), "hangs suspended", "hang suspended", "suspended", false],
    [() => has("upsidedown"), "is upside-down", "are upside-down", "upsidedown", false],
    [() => has("levitated"), "floats levitated", "float levitated", "levitated", false],
    [() => has("ontop"), "is on top", "are on top", "ontop", false],
    [() => has("onbottom"), "is underneath", "are underneath", "onbottom", true],
  ];
  let primary = "";
  for (const [ok, s, p, k, f] of stances) if (ok()) { info.verbSingular = s; info.verbPlural = p; primary = k; info.prefersFurniture = f; break; }
  info.hasStance = !!primary;
  const mods = [];
  if (has("facingaway")) mods.push("facing away");
  if (has("ontop") && primary !== "ontop") mods.push("on top");
  else if (has("onbottom") && primary !== "onbottom" && primary !== "lyingbottom") mods.push("underneath");
  const legs = [];
  if (has("legsover")) legs.push("raised overhead"); else if (has("legsup")) legs.push("raised");
  if (has("spreadlegs")) legs.push("spread");
  if (has("legswrapped")) legs.push("wrapped");
  if (legs.length) mods.push("with " + poss + " legs " + joinAnd(legs));
  if (has("suspended") && primary !== "suspended") mods.push("suspended off the ground");
  if (has("upsidedown") && primary !== "upsidedown") mods.push("upside-down");
  if (has("restrained")) mods.push("restrained");
  if (has("sleeping")) mods.push("asleep"); else if (has("drowsy")) mods.push("drowsy");
  info.modifiers = mods.join(" ");
  return info;
}
function applyMounting(p, targetRef) {
  for (const tok of ["on top", "underneath"]) if (p.modifiers.includes(tok)) p.modifiers = p.modifiers.replace(tok, "").trim().replace(/ {2,}/g, " ");
  if (!p.hasStance || p.verbSingular === "sits" || p.verbSingular === "is on top") {
    p.verbSingular = "straddles " + targetRef; p.verbPlural = "straddle " + targetRef; p.hasStance = true; return;
  }
  const phrase = p.verbSingular === "kneels" || p.verbSingular === "squats" ? "straddling " + targetRef : ", straddling " + targetRef;
  if (!p.modifiers) p.modifiers = phrase;
  else if (phrase[0] === ",") p.modifiers += phrase;
  else p.modifiers = phrase + " " + p.modifiers;
}
function postureSentence(P, postures, furn) {
  const n = P.length;
  if (!n) return "";
  if (!postures.some((p) => p.hasStance)) return furn ? joinAnd(P.map((p) => p.ref)) + (n === 1 ? " is " : " are ") + furn + "." : "";
  let owner = 0;
  if (furn) {
    const i = postures.findIndex((p) => p.hasStance && p.prefersFurniture);
    owner = i >= 0 ? i : postures.findIndex((p) => p.hasStance);
  }
  const groups = [];
  for (let i = 0; i < n; i++) {
    if (!postures[i].hasStance) continue;
    let merged = false;
    if (!postures[i].modifiers) for (const g of groups) {
      const r = g.members[0];
      if (!postures[r].modifiers && postures[r].verbPlural === postures[i].verbPlural) { g.members.push(i); if (furn && i === owner) g.hasFurn = true; merged = true; break; }
    }
    if (!merged) groups.push({ members: [i], hasFurn: !!furn && i === owner });
  }
  const clauses = groups.map((g) => {
    const r = g.members[0];
    let c = g.members.length === 1 ? P[r].ref + " " + postures[r].verbSingular : joinAnd(g.members.map((i) => P[i].ref)) + " " + postures[r].verbPlural;
    if (g.hasFurn && furn) c += " " + furn;
    if (postures[r].modifiers) c += (postures[r].modifiers[0] !== "," ? " " : "") + postures[r].modifiers;
    return c;
  });
  if (!clauses.length) return "";
  if (clauses.length === 1) return clauses[0] + ".";
  if (clauses.length === 2) return clauses[0] + " while " + clauses[1] + ".";
  return joinAnd(clauses) + ".";
}

// ---------------------------------------------------------------- hands

function stripWithHand(s) { for (const suf of [" with his hand", " with her hand", " with their hand"]) if (s.length > suf.length && s.endsWith(suf)) return s.slice(0, -suf.length); return s; }
const canQualify = (s) => !/hand|fingers|fist| with |wrapping /.test(s);
function joinHandPieces(pieces, hands) {
  if (!pieces.length) return "";
  if (pieces.length === 2 && hands === 2 && pieces.every((p) => p.usesHand && p.canQualifyHand)) {
    const p0 = stripWithHand(pieces[0].text); let p1 = stripWithHand(pieces[1].text);
    if (canQualify(p0) && canQualify(p1)) {
      const s0 = p0.indexOf(" "), s1 = p1.indexOf(" ");
      if (s0 >= 0 && s0 === s1 && p0.slice(0, s0) === p1.slice(0, s1)) p1 = p1.slice(s1 + 1);
      return p0 + " with one hand and " + p1 + " with the other";
    }
  }
  return joinModifiers(pieces.map((p) => p.text));
}

// ---------------------------------------------------------------- actions

const INTERCOURSE = new Set(["vaginalsex", "analsex", "tribbing", "vaginaltailsex", "analtailsex"]);
const ORAL = new Set(["blowjob", "deepthroating", "penilelicking", "testicularlicking", "vulvallicking", "vulvaleating", "anallicking", "rimjob", "3pp_kissfellatio1", "3pp_kissfellatio2", "3pp_lickingpenis", "3pp_cunnilingus"]);
const CUMSHOT = new Set(["facial", "cumonbutt", "cumonchest", "cumonvulva"]);
const BEHIND_FOREPLAY = new Set(["vaginalfingering", "vaginalfisting", "vaginaltoying", "analfingering", "analfisting", "analtoying", "vulvalrubbing", "vulvallicking", "vulvaleating",
  "anallicking", "rimjob", "3pp_cunnilingus", "gropingbreast", "gropingbutt", "3pp_gropingbreast", "3pp_gropingbutt", "hugging"]);
function tierOf(type, phrase, db) {
  if (phrase) return phrase.tier;
  if (db.hasTag(type, "sexual")) return 1;
  if (db.hasTag(type, "sensual") || db.hasTag(type, "romantic")) return 2;
  return 3;
}
function render(tmpl, P, a, t, ph, plural) {
  const A = P[a], T = P[t];
  const reps = [["{A_poss}", A.poss], ["{A_refl}", A.refl], ["{A_of}", A.of], ["{A_organ}", ph ? organWord(ph.actorOrgan, A) : ""], ["{A_shaft}", shaftWord(ph ? ph.actorOrgan : "", A)],
    ["{A}", A.ref], ["{T_mod_of}", targetModPoss(P, a, t)], ["{T_poss}", T.poss], ["{T_of}", T.of], ["{T_organ}", ph ? organWord(ph.targetOrgan, T) : ""],
    ["{T_shaft}", shaftWord(ph ? ph.targetOrgan : "", T)], ["{T}", T.ref], ["{s}", plural ? "s" : ""]];
  for (const [k, v] of reps) tmpl = tmpl.split(k).join(v);
  return tmpl;
}
const pluralFor = (i, hands) => (i >= 0 && i < hands.length ? hands[i] <= 1 : true);
function renderCore(act, P, hands) {
  const A = P[act.actor], T = P[act.target], pl = pluralFor(act.actor, hands);
  if (!act.phrase) { const l = humanize(act.type); return act.isSelf ? A.ref + " performs " + l : A.ref + " performs " + l + " on " + T.ref; }
  const ph = act.phrase;
  if (act.isMutual && ph.mutualPhrase) return A.ref + " and " + T.ref + " " + ph.mutualPhrase;
  if (act.isSelf) return render(ph.selfPhrase || ph.actorDrives, P, act.actor, act.actor, ph, pl);
  if (act.isTargetDriven && ph.targetDrives) return render(ph.targetDrives, P, act.actor, act.target, ph, pl);
  if (act.isThirdPartyDriven && ph.thirdPartyDrives) return render(ph.thirdPartyDrives, P, act.actor, act.target, ph, pl);
  return render(ph.actorDrives, P, act.actor, act.target, ph, pl);
}
function renderFinite(m, P, hands) {
  if (!m.phrase || !m.phrase.actorDrives) return "";
  const full = render(m.phrase.actorDrives, P, m.actor, m.target, m.phrase, pluralFor(m.actor, hands));
  const pre = P[m.actor].ref + " ";
  return full.startsWith(pre) ? full.slice(pre.length) : full;
}

// ---------------------------------------------------------------- positions

/** the scene's canonical positions: OStimNet's (meta) or else its scene tags that name one (as Navigator fills them) */
function positionsOf(rec, meta) {
  const raw = meta && meta.positions && meta.positions.length ? meta.positions : (rec.tags || []);
  const out = [];
  for (const r of raw) {
    let k = String(r).toLowerCase();
    k = POSITION_ALIASES[k] || k;
    if (POSITIONS.includes(k) && !out.includes(k)) out.push(k);
  }
  return out;
}
function describedPositions(list) {
  const out = list.map((p) => String(p).toLowerCase()).map((p) => POSITION_ALIASES[p] || p).filter((p, i, a) => p !== "idle" && p !== "standing" && a.indexOf(p) === i);
  const broad = (p) => (p === "missionary" || p === "cowgirl" || p === "doggystyle" ? 0 : 1);
  return out.map((p, i) => [p, i]).sort((a, b) => broad(b[0]) - broad(a[0]) || a[1] - b[1]).map((x) => x[0]);
}
const impliesBehind = (p) => ["doggystyle", "prone", "bodyguard", "spooning", "reversecowgirl", "reverselotus", "nelson", "wheelbarrow"].includes(p);
function positionMatches(pos, act) {
  if (pos === "facesitting") return ["vulvallicking", "vulvaleating", "anallicking", "rimjob", "buttsmothering", "3pp_cunnilingus"].includes(act.type);
  if (pos === "sixtynine") return ORAL.has(act.type);
  if (pos === "spitroast") return INTERCOURSE.has(act.type) || act.type === "blowjob" || act.type === "deepthroating";
  return INTERCOURSE.has(act.type);
}
function geometry(pos, act, P) {
  const g = GEOMETRY[pos];
  if (!g || !g[0]) return "";
  const n = P.length;
  const plain = () => (g[0].startsWith("in ") ? " " + g[0] : ", " + g[0]);
  if (act.isSelf || act.isMutual || act.actor < 0 || act.actor >= n || act.target < 0 || act.target >= n || act.actor === act.target) return plain();
  const roles = (W.geometryRoles || {})[pos];
  if (!roles) return plain();
  return render(act.gramSubj === act.target ? roles[1] : roles[0], P, act.actor, act.target, null, false);
}

// ---------------------------------------------------------------- the composer (Navigator's ComposeSceneDescription, offline)

/** without the wording: who is in the scene, the furniture, and OStim's action and position ids, e.g. "{{0}} and {{1}}
    on a bed. Actions: kissing (0 with 1), ... Positions: lap." (placeholders as in build) */
function codewordLine(rec, db) {
  const n = (rec.actors || []).length, refs = [];
  for (let i = 0; i < n; i++) refs.push(ref(i));
  const furn = furniturePhrase(rec), acts = [], seen = new Set();
  for (const raw of rec.actions || []) {
    const a = Number.isInteger(raw.actor) ? raw.actor : -1, t = Number.isInteger(raw.target) ? raw.target : -1;
    if (a < 0 || a >= n || !raw.type) continue;
    const type = db.resolve(raw.type), s = t >= 0 && t < n && t !== a ? type + " (" + ref(a) + " with " + ref(t) + ")" : type + " (" + ref(a) + ")";
    if (!seen.has(s)) { seen.add(s); acts.push(s); }
  }
  const pos = describedPositions(rec.positions || []);
  return joinAnd(refs) + (furn ? " " + furn : "") + "." + (acts.length ? " Actions: " + acts.join(", ") + "." : "") + (pos.length ? " Positions: " + pos.join(", ") + "." : "");
}

/** the auto-description of a scene record (js/mcp/scenes.js record: actors, actorTags, actions, tags, furniture;
    positions when known), with {{scenedata.actors.N}} placeholders */
function build(rec, N) {
  const db = actionDb(N);
  const actorsIn = rec.actors || [], n = actorsIn.length;
  if (!n) return "";
  if (!Object.keys(PHRASE).length) return codewordLine(rec, db);   // no wording on this machine (tools/ostimnet-data.js)
  const aTags = (i) => ((rec.actorTags || [])[i] || []).map((t) => String(t).toLowerCase());
  const P = actorsIn.map((a, i) => profile(a, i, aTags(i)));
  const postures = actorsIn.map((a, i) => posture(aTags(i), P[i]));
  const furn = furniturePhrase(rec);
  const positions = describedPositions(rec.positions || []);
  const sceneTags = new Set((rec.tags || []).map((t) => String(t).toLowerCase()));

  // 1. resolve and deduplicate
  const actions = [], seenExact = new Set(), seenTwo = new Set();
  for (const raw of rec.actions || []) {
    const ra = Number.isInteger(raw.actor) ? raw.actor : -1;
    if (ra < 0 || ra >= n || !raw.type) continue;
    const type = canonical(raw.type, db);
    if (!type) continue;
    const phrase = db.phrase(type), tier = tierOf(type, phrase, db);
    if (tier === 4) continue;
    const rt = Number.isInteger(raw.target) ? raw.target : -1, rp = Number.isInteger(raw.performer) ? raw.performer : -1;
    const isSelf = SELF.has(type) || rt < 0 || rt >= n || rt === ra || n <= 1;
    const target = isSelf ? ra : rt, performer = rp >= 0 && rp < n ? rp : ra;
    const base = { type, phrase, tier, consumed: false, subjModifiers: [], thirdPartyClauses: [], positionSuffix: "", rearEntryCue: false, isTargetDriven: false, isThirdPartyDriven: false, gramSubj: -1, gramObj: -1 };
    if (!isSelf && phrase && phrase.isTwoSided) {
      const lo = Math.min(ra, target), hi = Math.max(ra, target), key = type + "|" + lo + "|" + hi;
      if (seenTwo.has(key)) continue;
      seenTwo.add(key);
      actions.push(Object.assign(base, { actor: lo, target: hi, performer: lo, isSelf: false, isMutual: true }));
      continue;
    }
    const k = [type, ra, target, performer].join("|");
    if (seenExact.has(k)) continue;
    seenExact.add(k);
    actions.push(Object.assign(base, { actor: ra, target, performer, isSelf, isMutual: false }));
  }
  // 2. reciprocal pairs
  for (let i = 0; i < actions.length; i++) {
    const a = actions[i];
    if (a.consumed || a.isSelf || a.isMutual || !a.phrase || !a.phrase.isCollapsibleMutual) continue;
    for (let j = i + 1; j < actions.length; j++) {
      const b = actions[j];
      if (b.consumed || b.isSelf || b.isMutual) continue;
      if (b.type === a.type && b.actor === a.target && b.target === a.actor) {
        const lo = Math.min(a.actor, a.target), hi = Math.max(a.actor, a.target);
        a.actor = lo; a.target = hi; a.isMutual = true; b.consumed = true; break;
      }
    }
  }
  // 2b. hands
  const hands = new Array(n).fill(0);
  for (const a of actions) {
    if (a.consumed) continue;
    a.usesHand = db.usesHand(a.type);
    a.canQualifyHand = a.usesHand && !NO_HAND_QUALIFIER.has(a.type);
    if (!a.usesHand) continue;
    hands[a.actor]++;
    if (a.isMutual && a.target !== a.actor) hands[a.target]++;
  }
  // 3. anchors
  let anchorTier = 3;
  for (const a of actions) if (!a.consumed && a.tier < anchorTier) anchorTier = a.tier;
  let anchors = [], hasCumshot = false;
  actions.forEach((a, i) => {
    if (a.consumed) return;
    if (CUMSHOT.has(a.type)) hasCumshot = true;
    if (a.tier !== anchorTier) return;
    a.isTargetDriven = !a.isSelf && !a.isMutual && a.performer === a.target && a.performer !== a.actor && !!a.phrase && !!a.phrase.targetDrives;
    a.isThirdPartyDriven = !a.isSelf && !a.isMutual && a.performer !== a.actor && a.performer !== a.target;
    const tpT = a.isThirdPartyDriven && a.phrase && a.phrase.thirdPartyDrives && a.phrase.thirdPartyDrives.startsWith("{T}");
    a.gramSubj = a.isTargetDriven || tpT ? a.target : a.actor;
    a.gramObj = a.isTargetDriven || tpT ? a.actor : a.target;
    anchors.push(i);
  });
  const prio = (i) => { const a = actions[i]; return INTERCOURSE.has(a.type) ? 0 : ORAL.has(a.type) ? 1 : CUMSHOT.has(a.type) ? 4 : a.isSelf ? 3 : 2; };
  anchors = anchors.map((x, k) => [x, k]).sort((x, y) => prio(x[0]) - prio(y[0]) || x[1] - y[1]).map((x) => x[0]);
  // 4. third-party performers' holds
  for (const ai of anchors) {
    const an = actions[ai];
    if (!an.isThirdPartyDriven) continue;
    for (const m of actions) {
      if (m.consumed || m.tier === anchorTier || m.isSelf || m.isMutual) continue;
      if (m.actor === an.performer && (m.target === an.actor || m.target === an.target)) {
        const pred = renderFinite(m, P, hands);
        if (pred) { an.thirdPartyClauses.push({ text: pred, usesHand: m.usesHand, canQualifyHand: m.canQualifyHand }); m.consumed = true; }
      }
    }
  }
  // 5. positions that already say "from behind" / "straddling"
  let behind = positions.some(impliesBehind);
  let straddle = positions.some((p) => ["cowgirl", "reversecowgirl", "amazon", "facesitting", "lap", "lotus", "reverselotus"].includes(p));
  // 5b. mounting
  for (const m of actions) {
    if (m.consumed || m.type !== "mounting" || m.isSelf || m.isMutual) continue;
    let inferred = false;
    if (!positions.length && n === 2 && postures[m.target].isLyingBackOrSitting) {
      for (const ai of anchors) {
        const an = actions[ai];
        if ((an.type === "vaginalsex" || an.type === "analsex") && an.actor === m.target && an.target === m.actor && !an.positionSuffix) {
          const pos = postures[m.actor].isFacingAway ? "reversecowgirl" : "cowgirl";
          an.positionSuffix = geometry(pos, an, P); straddle = true; if (pos === "reversecowgirl") behind = true;
          m.consumed = true; inferred = true; break;
        }
      }
    }
    if (inferred) continue;
    const covered = anchors.some((ai) => { const an = actions[ai]; return an.isTargetDriven && an.gramSubj === m.actor && an.gramObj === m.target; });
    if (straddle || covered) m.consumed = true;
    else { applyMounting(postures[m.actor], P[m.target].ref); m.consumed = true; }
  }
  // 6. modifiers onto anchors with the same subject and object
  for (const m of actions) {
    if (m.consumed || m.tier === anchorTier || m.isSelf || m.isMutual || !m.phrase || !m.phrase.modifierPhrase) continue;
    for (const ai of anchors) {
      const an = actions[ai];
      if (an.isMutual || an.subjModifiers.length >= 3) continue;
      if (m.actor === an.gramSubj && m.target === an.gramObj) {
        const t = render(m.phrase.modifierPhrase, P, m.actor, m.target, m.phrase, pluralFor(m.actor, hands));
        if (t) { an.subjModifiers.push({ text: t, usesHand: m.usesHand, canQualifyHand: m.canQualifyHand }); m.consumed = true; }
        break;
      }
    }
  }
  // 7. position geometry onto matching anchors
  const unattached = [];
  for (const pos of positions) {
    let attached = false;
    for (const ai of anchors) {
      const an = actions[ai];
      if (!an.positionSuffix && positionMatches(pos, an)) { const g = geometry(pos, an, P); if (g) { an.positionSuffix = g; attached = true; break; } }
    }
    if (!attached && !anchors.length && GEOMETRY[pos] && GEOMETRY[pos][0]) unattached.push(GEOMETRY[pos][0]);
  }
  // 7b. inferred cowgirl
  if (!positions.length) for (const ai of anchors) {
    const an = actions[ai];
    if (!an.isTargetDriven || an.positionSuffix || (an.type !== "vaginalsex" && an.type !== "analsex")) continue;
    if (postures[an.actor].isLyingBackOrSitting && !postures[an.target].isRearEntryPosture && !postures[an.target].isLyingBackOrSide) {
      const pos = postures[an.target].isFacingAway ? "reversecowgirl" : "cowgirl";
      an.positionSuffix = geometry(pos, an, P); straddle = true; if (pos === "reversecowgirl") behind = true;
    }
  }
  if (!behind) for (const ai of anchors) {
    const an = actions[ai];
    if (an.isTargetDriven || an.isSelf || an.isMutual || an.positionSuffix || postures[an.actor].isLyingBack) continue;
    const tp = postures[an.target];
    const rearSex = ["vaginalsex", "analsex", "vaginaltailsex", "analtailsex"].includes(an.type) && (tp.isFacingAway || tp.isRearEntryPosture);
    const rearFore = BEHIND_FOREPLAY.has(an.type) && (tp.isFacingAway || (tp.isRearEntryPosture && an.type !== "gropingbreast" && an.type !== "hugging"));
    if (rearSex || rearFore) an.rearEntryCue = true;
  }
  if (!positions.length) {
    let dp = -1, spit = -1, six = -1;
    if (n >= 3) for (let t = 0; t < n && dp < 0; t++) {
      let c = 0, last = -1;
      for (const ai of anchors) { const a = actions[ai]; if ((a.type === "vaginalsex" || a.type === "analsex") && a.target === t) { c++; last = ai; } }
      if (c >= 2) dp = last;
    }
    if (dp < 0 && sceneTags.has("dp")) for (const ai of anchors) if (INTERCOURSE.has(actions[ai].type)) dp = ai;
    if (dp < 0 && n >= 3) for (let m = 0; m < n && spit < 0; m++) {
      let pen = false, oral = -1;
      for (const ai of anchors) { const a = actions[ai]; if ((a.type === "vaginalsex" || a.type === "analsex") && a.target === m) pen = true; if (["blowjob", "deepthroating", "penilelicking"].includes(a.type) && a.actor === m) oral = ai; }
      if (pen && oral >= 0) spit = oral;
    }
    if (dp < 0 && spit < 0) for (let i = 0; i < anchors.length && six < 0; i++) {
      const a1 = actions[anchors[i]];
      if (!ORAL.has(a1.type) || a1.isSelf) continue;
      for (let j = i + 1; j < anchors.length; j++) { const a2 = actions[anchors[j]]; if (ORAL.has(a2.type) && !a2.isSelf && a2.actor === a1.target && a2.target === a1.actor) { six = anchors[i]; break; } }
    }
    const sfx = W.suffixes || {};
    if (dp >= 0 && !actions[dp].positionSuffix) actions[dp].positionSuffix = sfx.dp || "";
    else if (spit >= 0 && !actions[spit].positionSuffix) actions[spit].positionSuffix = sfx.spitroast || "";
    else if (six >= 0 && !actions[six].positionSuffix) actions[six].positionSuffix = sfx.sixtynine || "";
  }
  // 8. anchor clauses
  const clauses = [], done = new Array(anchors.length).fill(false);
  const otherAnchor = (skip, who) => anchors.some((ai, k) => k !== skip && (actions[ai].gramSubj === who || actions[ai].actor === who));
  const bare = (a) => a.isSelf && !a.subjModifiers.length && !a.positionSuffix;
  let maleM = [], femaleM = [];
  anchors.forEach((ai, k) => {
    const a = actions[ai];
    if (!bare(a) || otherAnchor(k, a.actor)) return;
    if (a.type === "malemasturbation" && !P[a.actor].hasStrapon) maleM.push(a.actor);
    else if (a.type === "femalemasturbation") femaleM.push(a.actor);
  });
  const group = W.groupSelf || {};
  if (!group.male) maleM = [];
  if (!group.female) femaleM = [];
  if (maleM.length >= 2) anchors.forEach((ai, k) => { const a = actions[ai]; if (a.type === "malemasturbation" && bare(a) && !otherAnchor(k, a.actor)) done[k] = true; }); else maleM = [];
  if (femaleM.length >= 2) anchors.forEach((ai, k) => { const a = actions[ai]; if (a.type === "femalemasturbation" && bare(a) && !otherAnchor(k, a.actor)) done[k] = true; }); else femaleM = [];
  for (let k = 0; k < anchors.length; k++) {
    if (done[k]) continue;
    const a = actions[anchors[k]];
    if (a.consumed) continue;
    const plainHj = (x) => x.type === "handjob" && !x.isSelf && !x.isTargetDriven && !x.isThirdPartyDriven && !x.subjModifiers.length && !x.positionSuffix;
    if (plainHj(a) && W.twoHands) {
      let second = -1;
      for (let q = k + 1; q < anchors.length; q++) { if (done[q]) continue; const b = actions[anchors[q]]; if (plainHj(b) && b.actor === a.actor && b.target !== a.target) { second = q; break; } }
      if (second >= 0) {
        const b = actions[anchors[second]];
        const text = W.twoHands.split("{A}").join(P[a.actor].ref).split("{T_of}").join(P[a.target].of).split("{T_organ}").join(organWord("penis", P[a.target]))
          .split("{U_of}").join(P[b.target].of).split("{U_organ}").join(organWord("penis", P[b.target]));
        clauses.push({ subj: a.actor, isMutual: false, usesHand: true, text, pred: "" });
        done[k] = done[second] = true; continue;
      }
    }
    let text = renderCore(a, P, hands);
    if (!text) continue;
    if (a.rearEntryCue) { if (a.type === "hugging" && text.endsWith(" in a hug")) text = text.slice(0, -9); text += " from behind"; }
    text += a.positionSuffix;
    if (a.subjModifiers.length) {
      const sh = a.gramSubj >= 0 && a.gramSubj < n ? hands[a.gramSubj] : 0;
      const m0 = a.subjModifiers[0];
      if (a.usesHand && a.gramSubj === a.actor && sh === 2 && a.subjModifiers.length === 1 && m0.usesHand && m0.canQualifyHand) {
        const mt = stripWithHand(m0.text);
        text += canQualify(mt) ? ", " + mt + " with " + P[a.gramSubj].poss + " other hand" : ", " + m0.text;
      } else text += ", " + joinHandPieces(a.subjModifiers, sh);
    }
    if (a.isThirdPartyDriven) {
      const pr = P[a.performer].ref;
      text += a.thirdPartyClauses.length ? " while " + pr + " " + joinHandPieces(a.thirdPartyClauses, hands[a.performer]) + " to guide the rhythm and pace" : " while " + pr + " guides the rhythm and pace";
    } else if (!a.isSelf && !a.isMutual && a.performer !== a.actor && !a.isTargetDriven) text += ", with " + P[a.performer].ref + " setting the pace";
    const rc = { subj: a.gramSubj, isMutual: a.isMutual, usesHand: a.usesHand && a.gramSubj === a.actor, text, pred: "" };
    if (!a.isMutual && a.gramSubj >= 0 && a.gramSubj < n) { const pre = P[a.gramSubj].ref + " "; if (text.startsWith(pre)) rc.pred = text.slice(pre.length); }
    if (a.isSelf && rc.subj >= 0 && rc.pred) {
      const prev = [...clauses].reverse().find((c) => !c.isMutual && c.subj === rc.subj);
      if (prev) {
        let pred = rc.pred;
        if (prev.usesHand && rc.usesHand && hands[rc.subj] === 2) { const s = stripWithHand(pred); if (canQualify(s)) pred = s + " with " + P[rc.subj].poss + " other hand"; }
        prev.text += " and " + pred;
        continue;
      }
    }
    clauses.push(rc);
  }
  if (maleM.length) clauses.push({ subj: -1, isMutual: true, text: joinAnd(maleM.map((i) => P[i].ref)) + group.male });
  if (femaleM.length) clauses.push({ subj: -1, isMutual: true, text: joinAnd(femaleM.map((i) => P[i].ref)) + group.female });
  // 9. the rest, by actor
  const extra = [];
  for (const m of actions) { if (m.consumed || m.tier === anchorTier || !m.isMutual) continue; const t = renderCore(m, P, hands); if (t) extra.push(t + "."); m.consumed = true; }
  for (let i = 0; i < n; i++) {
    const preds = [];
    for (const m of actions) {
      if (m.consumed || m.tier === anchorTier || m.actor !== i) continue;
      const full = renderCore(m, P, hands), pre = P[i].ref + " ";
      if (full.startsWith(pre)) preds.push({ text: full.slice(pre.length), usesHand: m.usesHand, canQualifyHand: m.canQualifyHand });
      else if (full) extra.push(full + ".");
      m.consumed = true;
    }
    if (preds.length) extra.push(P[i].ref + " " + joinHandPieces(preds, hands[i]) + ".");
  }
  // 10. the paragraph
  const out = [];
  let ps = postureSentence(P, postures, furn);
  if (ps) {
    if (!clauses.length && !extra.length && unattached.length) { ps = ps.slice(0, -1) + ", " + joinAnd(unattached) + "."; unattached.length = 0; }
    out.push(ps);
  }
  for (let i = 0; i < clauses.length; i++) {
    const c = clauses[i], d = clauses[i + 1];
    if (d && c.text.length <= 95 && d.text.length <= 95 && !c.text.includes(" while ") && !d.text.includes(" while ")) { out.push(c.text + ", while " + d.text + "."); i++; }
    else out.push(c.text + ".");
  }
  out.push(...extra);
  if (unattached.length && out.length) out[out.length - 1] = out[out.length - 1].slice(0, -1) + ", " + joinAnd(unattached) + ".";
  if (!hasCumshot) { const c = P.filter((p) => p.isClimaxing).map((p) => p.ref); if (c.length) out.push(joinAnd(c) + (c.length === 1 ? " is climaxing." : " are climaxing.")); }
  if (!out.length) out.push(joinAnd(P.map((p) => p.ref)) + (n === 1 ? " is idle." : " are together."));
  return out.join(" ");
}

// ---------------------------------------------------------------- OStimNet's data

/** the notes from the local file (data/local/ostimnet-scenes.json, may be missing) and an installed OStimNet ({
    descriptions: { id: text }, meta: { lower id: [intent, positions] } } each; installed wins an id), OStim's action
    table ({ actions: { type: [aliases, tags, hand] } }) and the local phrase tables (data/local/scene-tables.json, may
    be missing: no auto-descriptions then) */
function notes(bundled, installed, actions, tables) {
  setTables(tables);
  const desc = new Map(), meta = new Map();
  for (const [src, from] of [[bundled, "local"], [installed, "installed"]]) {
    if (!src || typeof src !== "object") continue;
    for (const [id, t] of Object.entries(src.descriptions || {})) if (typeof t === "string" && t.trim()) desc.set(id.toLowerCase(), { text: t.trim(), from });
    for (const [id, m] of Object.entries(src.meta || {})) if (Array.isArray(m)) meta.set(id.toLowerCase(), { intent: String(m[0] || "").toLowerCase(), positions: Array.isArray(m[1]) ? m[1].map((x) => String(x).toLowerCase()) : [] });
  }
  return { desc, meta, actions: (actions && actions.actions) || {}, hasTables: Object.keys(PHRASE).length > 0, installed: !!(installed && Object.keys(installed.descriptions || {}).length), _db: null };
}

/** sets on each record: desc (placeholders kept), descFrom, intent ("" when none), positions. A scene without its own
    description takes the one of the scene whose first animation it plays (as OStim Navigator inherits them) */
function annotate(list, N) {
  const byAnim = new Map();
  for (const r of list) if (r.anim0 && N.desc.has(r.id.toLowerCase()) && !byAnim.has(r.anim0)) byAnim.set(r.anim0, r.id.toLowerCase());
  for (const r of list) {
    const k = r.id.toLowerCase(), m = N.meta.get(k);
    r._hay = null;
    r.intent = m ? m.intent : "";
    r.positions = positionsOf(r, m);
    const d = N.desc.get(k);
    const inh = !d && r.anim0 && byAnim.get(r.anim0);
    if (d) { r.desc = d.text; r.descFrom = "ostimnet"; }
    else if (inh && inh !== k) { r.desc = N.desc.get(inh).text; r.descFrom = "inherited"; }
    else { r.desc = null; r.descFrom = "auto"; }
  }
  return list;
}
/** a record's description (the auto one is built the first time it is asked for) */
function descOf(r, N) {
  if (r.desc == null) { try { r.desc = build(r, N) || ""; } catch (e) { r.desc = ""; } r.descFrom = "auto"; }
  return r.desc;
}

// ---------------------------------------------------------------- placeholders

const ORD = ["first", "second", "third", "fourth", "fifth", "sixth"];
/** "the man", "the woman", "the first woman", "the wolf" ... for each actor of a scene */
function namesFor(rec) {
  const base = (rec.actors || []).map((a) => {
    const t = String((a && a.type) || "npc").toLowerCase();
    if (t && t !== "npc") return t.replace(/[_-]+/g, " ");
    const s = String((a && a.intendedSex) || "").toLowerCase();
    return s === "male" ? "man" : s === "female" ? "woman" : "person";
  });
  return base.map((b, i) => {
    const same = base.filter((x) => x === b).length;
    return "the " + (same > 1 ? ORD[base.slice(0, i).filter((x) => x === b).length] + " " : "") + b;
  });
}
/** the text with its {{scenedata.actors.N}} replaced by names (an array by actor index), sentences capitalised */
function fill(text, names) {
  const t = String(text || "").replace(/\{\{\s*scenedata\.actors\.(\d+)\s*\}\}/gi, (m, i) => (names && names[i]) || "actor " + (Number(i) + 1));
  return t.replace(/(^|[.!?]\s+)([a-z])/g, (m, p, c) => p + c.toUpperCase()).replace(/\s+/g, " ").trim();
}
/** the description filled and cut to max characters at a word (default 160) */
function short(rec, N, names, max) {
  const t = fill(descOf(rec, N), names || namesFor(rec));
  max = max || 160;
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1).replace(/[\s,;:]+\S*$/, "");
  return cut + "…";
}
/** does the record match a text query: every word in its description, id or pack */
function matches(rec, N, q) {
  const words = String(q || "").toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  if (rec._hay == null) rec._hay = (rec.id + " " + (rec.name && rec.name !== rec.id ? rec.name + " " : "") + (rec.pack || "") + " " + fill(descOf(rec, N), namesFor(rec)) + " " + (rec.intent || "") + " " + (rec.positions || []).join(" ")).toLowerCase();
  const hay = rec._hay;
  return words.every((w) => hay.includes(w));
}

/** each actor slot's role in plain words, from the scene data only (actor tags, actions with actor / target /
    performer, furniture): ["actor 0 (the man): sits on the chair, actor 1 on top", "actor 1 (the woman): kneels on
    actor 0's lap; sets the pace (vaginalsex)"]. full: also the actions each one does (scene_info). [] when the scene
    has neither actor tags nor actions */
const POSE = [["allfours", "is on all fours"], ["handstanding", "does a handstand"], ["upsidedown", "is upside down"], ["suspended", "is held up off the ground"],
  ["lyingback", "lies on the back"], ["layingback", "lies on the back"], ["lyingfront", "lies face down"], ["lyingside", "lies on the side"],
  ["bendover", "bends over"], ["squatting", "squats"], ["kneeling", "kneels"], ["sitting", "sits"], ["standing", "stands"]];
function roles(rec, full, poseNames) {
  const acts = rec.actors || [], n = acts.length;
  const tagsOf = (i) => new Set(((rec.actorTags || [])[i] || []).map((t) => String(t).toLowerCase()));
  const actions = (rec.actions || []).filter((a) => a && Number.isInteger(a.actor) && a.actor >= 0 && a.actor < n);
  if (!n || (!(rec.actorTags || []).some((l) => l && l.length) && !actions.length)) return [];
  const names = namesFor(rec), lbl = (i) => poseNames?.[i] || "actor " + i;
  const T = acts.map((_, i) => tagsOf(i));
  const tops = [], bottoms = [];
  T.forEach((t, i) => { if (t.has("ontop")) tops.push(i); if (t.has("onbottom")) bottoms.push(i); });
  const furn = String(rec.furniture || "").toLowerCase(), onFurn = furn && furn !== "none" && furn !== "floor" ? " on " + (FURNITURE[furn] ? FURNITURE[furn][1].replace(/^an? /, "the ") : "the " + humanize(furn)) : "";
  // the acts someone drives (not a grope or a finish)
  const sexual = new Set(SEXUAL_ACTIONS.filter((x) => !/groping|slapping|oralfingering|^cum|facial/.test(x)));
  return acts.map((_, i) => {
    const t = T[i], parts = [];
    const pose = (POSE.find(([k]) => t.has(k)) || [])[1] || "";
    let p = pose;
    if (t.has("ontop") && bottoms.length === 1 && bottoms[0] !== i) {
      const b = bottoms[0], lap = T[b].has("sitting") && !T[b].has("lyingback");
      p = (pose || "is") + (lap ? ` on ${lbl(b)}'s lap` : ` on top of ${lbl(b)}`);
    } else if (t.has("ontop")) p = (pose || "is") + " on top";
    else {
      if (p && onFurn && /^(sits|lies)/.test(p)) p += onFurn;
      if (t.has("onbottom") && tops.length) p = (p || "is") + (tops.length === 1 ? `, ${lbl(tops[0])} on ${t.has("sitting") && !t.has("lyingback") ? "the lap" : "top"}` : ", under the others");
    }
    if (p) parts.push(p);
    if (t.has("facingaway")) parts.push(n === 2 ? `facing away from ${lbl(1 - i)}` : "facing away");
    if (t.has("spreadlegs")) parts.push("legs spread");
    if (poseNames) return parts.join(", ");
    const words = [];
    // who moves: the performer when OStim names one (cowgirl: the woman on top), else the action's actor
    const leads = [...new Set(actions.filter((a) => sexual.has(a.type) && (Number.isInteger(a.performer) ? a.performer : a.actor) === i && a.target !== a.actor).map((a) => a.type))];
    if (leads.length) words.push(`sets the pace (${leads.slice(0, 3).join(", ")})`);
    if (full) {
      const does = actions.filter((a) => a.actor === i).map((a) => (Number.isInteger(a.target) && a.target !== i ? `${a.type} → ${lbl(a.target)}` : a.type + " (self)"));
      if (does.length) words.push("does " + [...new Set(does)].join(", "));
    }
    return `${lbl(i)} (${names[i]}): ${parts.join(", ") || "-"}${words.length ? "; " + words.join("; ") : ""}`;
  });
}

/** A three-person description can name the middle person in animation slot order. */
function middleSlot(rec) {
  if (rec?.actors?.length !== 3) return -1;
  const desc = String(rec.desc || "");
  const match = desc.match(/(?:^|[.!?]\s+|[,;]\s+)(?:the )?(?:\{\{\s*scenedata\.actors\.([0-2])\s*\}\}|(first|second|third)\s+(?:person|actor|man|woman))\s+(?:(?:is|sits|stands|kneels|lies)\s+)?(?:in the middle\b|between\s+(?:the\s+(?:other two|first|second|third)|\{\{\s*scenedata\.actors\.))/i);
  return match ? (match[1] == null ? ORD.indexOf(match[2].toLowerCase()) : Number(match[1])) : -1;
}

return { POSITIONS, POSITION_ALIASES, POSITION_COMMON, INTENTS, SEXUAL_ACTIONS, PHRASES: PHRASE, build, notes, annotate, descOf, positionsOf, namesFor, fill, short, matches, roles, middleSlot };
});
