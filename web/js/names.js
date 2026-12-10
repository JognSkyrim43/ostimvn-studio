/* File, folder and plugin names made from a mod's display name. The display name is kept as typed (shown with
   textContent, never as HTML); everything that names something on disk goes through here, so one name always gives
   the same folder, plugin and export name. Letters with accents become their plain letter (ö -> o, ß -> ss), markup
   like <b> is dropped, and the rest of what the servers refuse becomes a separator. Plain script in the page
   (window.StudioNames), a CommonJS module in node (tools/test-studio-safety.js). */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.StudioNames = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  // letters that NFKD doesn't split into a base letter and a mark
  const EXTRA = { "ß": "ss", "ẞ": "SS", "æ": "ae", "Æ": "AE", "œ": "oe", "Œ": "OE", "ø": "o", "Ø": "O", "đ": "d", "Đ": "D",
    "ł": "l", "Ł": "L", "þ": "th", "Þ": "Th", "ð": "d", "Ð": "D", "ı": "i", "ħ": "h", "Ħ": "H", "ŋ": "ng", "Ŋ": "Ng" };

  /** plain ASCII letters for a name: "Björn's <b>Mod</b>" -> "Bjorn's Mod" */
  function plain(s) {
    return String(s == null ? "" : s)
      .replace(/<\/?[A-Za-z][^<>]*>/g, " ")
      .replace(/[^\u0000-\u007f]/g, (c) => EXTRA[c] || c)
      .normalize("NFKD").replace(/[̀-ͯ]/g, "")
      .replace(/[^\u0000-\u007f]/g, "");
  }
  /** a folder name / mod id: lower-case letters, digits and dashes, up to max (48) */
  function slug(s, max) {
    return plain(s).toLowerCase().replace(/'/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, max || 48).replace(/-+$/, "");
  }
  /** A story id prefix for a pack id, including ids with dots or underscores. */
  function storyPrefix(id) {
    const name = String(id).toLowerCase();
    if (/^[a-z0-9][a-z0-9-]*$/.test(name) && !name.startsWith("pack--")) return name;
    return "pack--" + Array.from(new TextEncoder().encode(name), (b) => b.toString(16).padStart(2, "0")).join("");
  }
  /** a Mod Organizer 2 folder name the export accepts: letters, digits, spaces and . _ ( ) & ' + -, up to 80 */
  function modFolder(s) {
    return plain(s).replace(/[^A-Za-z0-9 ._()&'+-]+/g, " ").replace(/\s+/g, " ").trim()
      .replace(/^[^A-Za-z0-9]+/, "").slice(0, 80).replace(/[. ]+$/, "");
  }
  /** a plugin base name from a mod id: "lydias-evening" -> "LydiasEvening" */
  function pluginBase(id) {
    return slug(id, 64).split("-").map((x) => x.charAt(0).toUpperCase() + x.slice(1)).join("");
  }
  /** `name`, or "name (2)", "name (3)"… so it differs from every name in `taken` (compared without case) */
  function unique(name, taken) {
    const have = new Set([...(taken || [])].map((x) => String(x).trim().toLowerCase()));
    if (!have.has(name.trim().toLowerCase())) return name;
    const m = /^(.*?) \((copy)(?: (\d+))?\)$/.exec(name);
    for (let n = 2; ; n++) {
      const v = m ? `${m[1]} (copy ${n})` : `${name} (${n})`;
      if (!have.has(v.toLowerCase())) return v;
    }
  }
  /** the name of a copy: "Jenassa (copy)", then "Jenassa (copy 2)"… A copy of a copy doesn't stack the word. */
  function copyName(name, taken) {
    const base = String(name || "My mod").replace(/ \(copy(?: \d+)?\)$/, "");
    return unique(`${base} (copy)`, taken);
  }
  return { plain, slug, storyPrefix, modFolder, pluginBase, unique, copyName };
});
