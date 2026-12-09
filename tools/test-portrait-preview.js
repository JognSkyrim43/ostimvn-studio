#!/usr/bin/env node
// The Studio's Play preview and core's portrait picker (the vendored overlay/js/portraits.js) together: the Jenassa
// example's player portrait is picked only while its story plays. The picker's own rules: ostimvn-core's tools/test-portraits.js.
// usage: node --test tools/test-portrait-preview.js
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const portraits = (pack, fields = {}) => ({ pack, name: pack, images: { default: "/" + pack + "/default.png" }, ...fields });
const placeholder = portraits("ostimvn-placeholders");
const story = { portraitStory: "Guild College", portraitPacks: ["guild"] };
const api = { settings: async () => ({}), portraits: async () => [], url: (p) => p };
const picker = fs.readFileSync(path.join(__dirname, "../vendor/ostimvn-core/overlay/js/portraits.js"), "utf8");
const window = {};
vm.runInNewContext(picker, { window, Api: api });
const { pick } = window.Portraits;

test("the showcase player portrait is automatic only during linked playback", async () => {
  const showcase = require("../examples/jenassa-showcase/OStimVN/scripts/jenassa-showcase/pack.json");
  const manifest = require("./portraits/recipes/jenassa-showcase/pack.json");
  const jenassa = portraits("jenassa-showcase", { sex: manifest.characters.player.sex });
  const male = portraits("mc-male", { role: "fallback", sex: "M" });
  const female = portraits("mc-female", { role: "fallback", sex: "F" });
  const list = [jenassa, male, female, placeholder];
  const window = { addEventListener() {} };
  const Api = { ...api, portraits: async () => list };
  const preview = vm.createContext({ window, Api, BuildUtil: { mainLang: () => "en" } });
  const host = fs.readFileSync(path.join(__dirname, "../web/js/play/host.js"), "utf8");
  vm.runInContext(host, preview);
  vm.runInContext(picker, preview);
  window.PlayHost.standIns = false;
  window.PlayHost.init({ scripts: () => ({ example: {} }), state: { pack: { meta: showcase } } });
  const jenassaStory = window.PlayHost.scripts().example;
  await window.Portraits.load(["player"]);

  const playerPack = (isFemale, playingStory) => window.Portraits.entry("player", isFemale, playingStory).pack;
  assert.equal(playerPack(false), male.pack);
  assert.equal(playerPack(false, story), male.pack);
  assert.equal(playerPack(false, jenassaStory), jenassa.pack);
  assert.equal(playerPack(false), male.pack);
  assert.equal(playerPack(true), female.pack);
  assert.equal(playerPack(true, story), female.pack);
  assert.equal(pick([jenassa, placeholder], {}, "player", false).pack, placeholder);
  assert.equal(pick([jenassa], {}, "player", false).pack, null);
  assert.equal(pick(list, { packOrder: [jenassa.pack] }, "player", false).pack, jenassa);
});
