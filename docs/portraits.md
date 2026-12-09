# Making portraits with an image model

This guide is for agents (and people) who make a portrait pack with an image model. It works with two models and one
script, `tools/portraits/portraits.js` (Node 22+, no installs):

- **Nano Banana 2** (Google) through OpenRouter. The default.
- **GPT Image** (OpenAI, `gpt-image-2.6-sunburst`) directly through OpenAI, or through OpenRouter.

The result is a pack in the format of `ostimvn-core/docs/packs.md`: a cut-out `default.png` plus one image per emotion, and a
`pack.json`.

The method in one line: **generate one base portrait, approve it, then make every emotion as an edit of that base.**
Editing the approved base keeps the face, hair and clothes the same across emotions. Generating each emotion from
scratch gives a different person every time.

The background depends on the model:

- Nano Banana 2 draws on a **flat magenta** background. The script cuts the magenta out.
- GPT Image 2.5 / 2.6 draws on a **real transparent** background. No cut-out is needed; the script keeps the image as
  it is.

## Which model

| | Nano Banana 2 (default) | GPT Image 2.6 |
|---|---|---|
| Command option | none (`--provider openrouter`) | `--provider openai` (OpenAI key), or `--model openai/gpt-image-2.6-sunburst` (OpenRouter key) |
| Background | flat magenta, cut out by the script | transparent PNG straight from the model |
| Same person across edits | good | good; OpenAI reads the base at high fidelity on its own |
| Image size | about 1024x1024 | 1024x1536 (portrait) |
| Price per image | about $0.05 | about $0.15–0.25 at quality `high` (estimate: OpenAI prices by token, see below) |
| Refusals | Google's filter: a refusal returns no image | OpenAI's filter (`moderation` left at its default `auto`): a refusal returns no image or an HTTP 400 |
| Magenta, pink or purple clothes | not possible (cut out) | fine |

Pick Nano Banana 2 for low cost. Pick GPT Image when the character wears magenta, pink or purple, when the hair edge
on magenta looks bad, or when the user asks for it. **Use the same model for the base and its emotions.**

Other models: `node tools/portraits/portraits.js models` lists OpenRouter's image models (no key needed). Columns:
`transparent` (takes `background: "transparent"`, so no magenta cut-out), `formats` (the `output_format` values it
takes), `refs` (how many reference images: 0 means no edits, so no emotions), `2:3` (takes the portrait aspect ratio).
`--transparent` shows only those that make a transparent background; `--json` prints the rows as JSON.

PNG output: GPT Image is asked for `output_format: "png"`. Nano Banana 2 on OpenRouter takes no `output_format`
(its entry in the model list names none), so it can't be asked for PNG; a JPEG or WebP reply is converted to PNG by
the script (Windows: built in; elsewhere ImageMagick).

Cost: the script logs the real cost of every image. OpenRouter replies with the cost. OpenAI replies with token
counts; the script prices them at OpenAI's published rates for gpt-image-2 / 2.5 / 2.6: $5 per 1M text input tokens,
$8 per 1M image input tokens, $30 per 1M image output tokens. An emotion edit also pays for the base as image input.
One character with a base, a spare base and five emotions is about $0.35 with Nano Banana 2, about $1.50 with GPT
Image at `high`.

## Rules for agents

- **The key.** The user gives the key. Never ask for it in chat, never print it, never write it into the repo, a log or
  a commit. It goes into an environment variable or a key file in the user's home folder (outside the repo):

  | Provider | Environment variable | Key file |
  |---|---|---|
  | `openrouter` | `OPENROUTER_API_KEY` | `~/.config/ostimvn/openrouter.key` |
  | `openai` | `OPENAI_API_KEY` | `~/.config/ostimvn/openai.key` |

  If neither is there, stop and ask the user to set one of them.
- **Spending.** Every paid command has `--budget` (US dollars, default 0.5) and stops before a call would pass it. Run
  each command with `--dry-run` first: it prints the request (endpoint, model, size, background) and the prompts, and
  spends nothing. Tell the user what a run will cost before a batch (images × the price in the table above). With GPT
  Image at `high`, $0.5 covers only two images: ask the user before raising `--budget`.
- **Characters are adults.** The script writes "an adult ... clearly in their twenties or older" into every base
  prompt. The outfit and style are whatever the user's `character.json` says.
- **No copied art.** Reference images (`refs`) set the rendering style only. Use the user's own images or screenshots
  of their own game. Don't use other people's portrait art or a mod's art as a reference.
- **Work folder.** Generate into `out/portraits/<character>/` (git-ignored). Only the finished pack is shipped, and
  OStim VN's own release does not ship portraits (`ostimvn-core/tools/stage.ps1 -Release` skips `ostimvn-core/packs/`).
- **Look at every image** before the next step (open the PNG with your image reader). The checklists below say what
  to look for.

## Step 1. Make the character folder

```
node tools/portraits/portraits.js init --char out/portraits/lydia --id "Skyrim.esm|0A2C8E" --name Lydia --race nord --sex female
```

Give the description on the same line and skip editing the JSON (step 2 says what to write):

```
node tools/portraits/portraits.js init --char out/portraits/lydia --id "Skyrim.esm|0A2C8E" --name Lydia --race nord --sex female --look "Late twenties, steady grey eyes, dark brown hair in a low braid." --outfit "Steel plate armour over a brown tunic." --keep "same face, same braid, same steel armour" --palette "steel grey, brown leather"
```

| Option | What | Example |
|---|---|---|
| `--char` | the work folder for this character | `out/portraits/lydia` |
| `--id` | the character id: `"player"`, or `"<plugin>\|<6 hex digits>"` of the base NPC record (`ostimvn-core/docs/packs.md`, `ostimvn-core/docs/resources.md`) | `"Skyrim.esm\|0A2C8E"` |
| `--name` | the name shown on the Characters page | `Lydia` |
| `--race` | one of the races in the table below | `dunmer` |
| `--sex` | `female` or `male` | `female` |
| `--folder` | the folder name inside the pack (default: the name in lower case) | `lydia` |
| `--look`, `--outfit`, `--keep`, `--palette` | the step 2 fields, written into `character.json` (left out: `TODO`, fill them in later) | `--keep "same face, same braid"` |
| `--provider` | `openrouter` (default) or `openai`. Stored in `character.json` | `openai` |
| `--model` | another model id. Stored in `character.json` | `openai/gpt-image-2.6-sunburst` |

It writes `out/portraits/lydia/character.json` (fields you didn't give are `TODO`), plus `provider` and `model`. Every later command
uses them, so the base and the emotions come from the same model. The same options on a later command override them
for that run.

GPT Image, three ways:

```
node tools/portraits/portraits.js init --char out/portraits/lydia --id "Skyrim.esm|0A2C8E" --name Lydia --race nord --provider openai
node tools/portraits/portraits.js init --char out/portraits/lydia --id "Skyrim.esm|0A2C8E" --name Lydia --race nord --model openai/gpt-image-2.6-sunburst
node tools/portraits/portraits.js init --char out/portraits/lydia --id "Skyrim.esm|0A2C8E" --name Lydia --race nord --provider openai --model gpt-image-2.5-sunburst
```

The first uses the OpenAI key, the second the OpenRouter key. Use the third if OpenAI refuses `background:
transparent` for 2.6 (see Troubleshooting).

## Step 2. Describe the character

Fill in `character.json` (or give the fields to `init`: `--look`, `--outfit`, `--keep`, `--palette`). The script
builds the prompts from it; you write descriptions, not whole prompts.

| Field | Required | What to write |
|---|---|---|
| `look` | yes | Face and body in 2–4 sentences: age, face shape, eyes, hair (colour, length, style), build, one or two marks that make the character recognisable (a scar, war paint, freckles). Don't repeat the race features (the script adds them) |
| `outfit` | yes | What they wear in game, from the shoulders to the hips: materials, colours, one or two details. With Nano Banana 2 (magenta backdrop): no magenta, pink or purple (that colour is cut out) |
| `keep` | yes | The short list every emotion edit must keep: `same face, same <hair>, same <outfit pieces>`. Name the things that drift: the hairstyle, a scar, the armour |
| `palette` | no | Three or four colours (`"steel grey, dark brown leather, faded blue"`) |
| `expression` | no | The base expression. Default: calm, a faint friendly half-smile, mouth closed. The base becomes `default.png` |
| `refs` | no | Style reference images, paths relative to the folder. Up to 3 |
| `emotions` | no | Your own emotions, `{ "tired": "Expression: ... Head ... Hands ..." }` (one line each, same form as the table below) |
| `facing` | no | `"left"` (default). Set `"right"` if the approved base looks to the viewer's right. Check a finished pack with `portraits.js facing <pack folder>` (`ostimvn-core/docs/packs.md`, "Facing") |
| `prompt` | no | A full base prompt that replaces the built one. Only when the built one can't do it |
| `provider`, `model` | no | Written by `init`. See "Which model" |
| `backdrop` | no | `"magenta"` or `"transparent"`. Default: `transparent` for GPT Image 2.5 / 2.6, `magenta` for every other model |
| `quality` | no | GPT Image only: `low`, `medium` or `high` (default `high`). Lower is cheaper |

Example, Lydia:

```json
{
  "id": "Skyrim.esm|0A2C8E",
  "name": "Lydia",
  "folder": "lydia",
  "sex": "female",
  "race": "nord",
  "look": "A woman in her late twenties with a calm, steady face, a strong jaw, grey eyes and straight dark brown hair tied back in a low ponytail, a few loose strands at the temples. A soldier's upright posture.",
  "outfit": "Polished steel plate armour of a Whiterun housecarl: a steel cuirass with riveted plates over a dark brown padded tunic, steel pauldrons, a brown leather belt with a plain iron buckle.",
  "palette": "steel grey, dark brown leather, muted gold",
  "keep": "same face, same dark brown low ponytail, same grey eyes, same steel cuirass and pauldrons, same brown belt",
  "refs": [],
  "facing": "left"
}
```

Example, a Dunmer:

```json
{
  "id": "MyFollower.esp|000D62",
  "name": "Ravyn",
  "folder": "ravyn",
  "sex": "female",
  "race": "dunmer",
  "look": "A Dunmer woman in her thirties with a narrow face, high cheekbones, a sharp watchful look and black hair cut to the jaw with one side shaved. Three short ash-black war paint lines under the left eye.",
  "outfit": "A dark chitin armour cuirass in layered plates over a charcoal hooded tunic with the hood down, a red cloth sash at the waist, leather bracers.",
  "palette": "charcoal, chitin brown, dark red",
  "keep": "same face, same jaw-length black hair with the shaved side, same war paint under the left eye, same chitin cuirass, same red sash",
  "facing": "left"
}
```

The main character: `--id player`, and describe the player's own character (a screenshot of the player in game is a
good style and likeness reference in `refs`).

## Step 3. Make the base and approve it

```
node tools/portraits/portraits.js prompt --char out/portraits/lydia               (read the prompt)
node tools/portraits/portraits.js base --char out/portraits/lydia --n 2 --dry-run
node tools/portraits/portraits.js base --char out/portraits/lydia --n 2 --budget 0.2
```

The first line of the output names the provider, the model and the backdrop. Check it is the one you want.

This writes the next free numbers: `base-1.png` and `base-2.png` the first time, `base-3.png` and `base-4.png` the next
time. An existing base is never overwritten. Open the new ones. Pick one only when all of these are true:

- [ ] One adult person, matching `look` and `outfit`.
- [ ] Head to hips: the head near the top, the body cut off at the bottom edge (not a full body, not only a face).
- [ ] Turned toward the viewer's left. If it looks right, set `"facing": "right"` in `character.json` and keep it, or
      generate again.
      Judge by the body, not the eyes (a turned body with a head facing the camera counts as the body's way).
- [ ] Magenta backdrop: a flat magenta background, no shadow, no floor, no magenta tint on the hair or the clothes,
      and nothing magenta, pink or purple on the person.
- [ ] Transparent backdrop: the script printed no `warn: transparency was asked for`. A checkerboard you can see in the
      image is a drawn one, not transparency: generate again.
- [ ] Hands with five fingers, if they show.

None fits? Change `look` / `outfit` (be more concrete: colours, materials, shapes), and run `base` again. The new
images get the next numbers; the old ones stay. Tell the user which base you picked, or show them and let them pick.

Then approve the one you picked:

```
node tools/portraits/portraits.js approve --char out/portraits/lydia --base base-2.png
```

It copies it to `approved.png` and records `"approved": "base-2.png"` in `character.json`. `emotions` and `pack` use
`approved.png` when `--base` is left out. Approve another one later and they follow it.

## Step 4. Make the emotions from the base

```
node tools/portraits/portraits.js emotions --char out/portraits/lydia --dry-run
node tools/portraits/portraits.js emotions --char out/portraits/lydia --budget 0.3
```

The default set is the Characters page's standard emotions (`ostimvn-core/overlay/data/portraits.js`): about $0.30 with Nano
Banana for seven images. `--only happy,shy` makes just those; `smug`, `flustered`, `pout`, `tired`, `thinking` and
`laugh` are built in too. Two of the standard emotions have no line in the repo: write their lines (and any other
emotion) under `"emotions"` in `character.json`, or once for every character in the git-ignored
`web/data/local/portrait-prompts.json` (`{ "emotions": { "<name>": "Expression: ... Head ... Hands ..." } }`);
an emotion without a line is skipped and listed. Each one is an edit of the approved base, never of another
emotion. Files go to `emo/<emotion>.png`.

Open each one:

- [ ] The same person as the base: face, hair, marks, clothes. Only the expression, head angle and hands changed.
- [ ] The same framing and the same turn to the viewer's left.
- [ ] Still the same background: flat magenta, or transparent (no `warn: transparency was asked for`).

A bad one: make it again with `--only <emotion>`. An emotion that faces the wrong way: make it again, or flip it in
step 5 with `--mirror <emotion>`.

## Step 5. Cut out and build the pack

```
node tools/portraits/portraits.js pack --char out/portraits/lydia --pack out/portraits/pack/my-portraits --pack-name "My Portraits" --author "<pseudonym>"
```

- The approved base becomes `default.png`; each `emo/<emotion>.png` becomes `<emotion>.png`.
- An image that already has transparency (GPT Image) is copied as it is, and the script prints
  `already transparent, no magenta cut-out`. Every other image gets the magenta cut-out.
- `pack.json` is written (or the character is added to an existing one). The pack folder's name is the pack id
  (a-z, 0-9, - and _).
- `--mirror shy,happy` flips those images left to right.
- File size: the PNGs are written losslessly with per-row adaptive filters (about a third smaller than plain
  filter-0 PNGs; a 1024 px cut-out is 0.7 to 0.8 MB). `--size <px>` scales each image down so its larger side is at
  most that (default 1024: 1024 art is kept as it is). `--palette` writes up to 256 colours with dithering (lossy,
  about a third of the size again; grain shows only when zoomed in): use it only if size matters more than the last
  bit of quality. `cutout` takes the same two options, and `shrink <in.png> <out.png> [--size N] [--palette]`
  re-encodes a finished image (no cut-out; `out` may be `in`).
- It prints warnings from the framing check (the figure doesn't reach the bottom edge, the head is too low, off centre,
  empty after the cut-out) and writes `out/portraits/lydia/sheet.png`: every cut-out on a checkerboard.

Open `sheet.png`:

- [ ] No magenta fringe around the hair and the shoulders; no holes in the person.
- [ ] Every image faces the same way.

A hole in the person (magenta backdrop) means the clothes or hair had magenta-like colour: change the `outfit` /
`palette` and start again from step 3, or switch to GPT Image. Add more characters by running steps 1–5 for each with the same `--pack`.

## Step 6. Install and look

The pack is an MO2 mod (`ostimvn-core/docs/packs.md`, "Making a pack as an MO2 mod"):

```
<mod folder>/OStimVN/portraits/my-portraits/pack.json
<mod folder>/OStimVN/portraits/my-portraits/lydia/default.png ...
```

In game, the Characters page lists it under Packs. Without the game: copy the pack folder into `out/mock/portraits/`,
run `tools\ui-serve.ps1` and open http://127.0.0.1:8777/characters.html (the mock serves `ostimvn-core/packs/` and
`out/mock/portraits/` like the DLL serves `Data/OStimVN/portraits`). Size and facing per character are set on the
Characters page; a pack-wide correction is `scale` in `pack.json`.

For story-specific player art, add the portrait pack's folder ID to `portraits` in the **story** pack's
`pack.json`. The link makes the portrait available for automatic selection while that story plays. For generic
player art, set `"role": "fallback"` in the **portrait** pack's `pack.json` and set `sex` to `"M"` or `"F"`
on `characters.player` if the art is sex-specific. See [Which image shows](https://github.com/JognSkyrim43/ostimvn-core/blob/main/docs/packs.md#which-image-shows) for
the selection order and player overrides.

## Prompt reference

The script builds these; this is what they say, so you can write a `prompt` or an `emotions` entry in the same form.

**Base prompt** (`prompt` command prints the full text):

1. Style: a photoreal 3D character render like a modern Skyrim portrait, realistic skin, hair and materials,
   cinematic light (not an illustration, not anime).
2. Framing: head to hips, turned three-quarters toward the viewer's left, head top about 8% from the top edge, eyes a
   quarter of the way down, cut off at the hips.
3. The person: `An adult <Race> <woman|man> from Skyrim, clearly in their twenties or older.` + `look` + the race
   features + the expression.
4. `Clothing:` + `outfit` + the palette.
5. Backdrop, magenta: a flat solid magenta #FF00FF background, no gradient, no shadow, no magenta spill; nothing
   magenta, pink or purple on the subject; 1024x1024.
   Backdrop, transparent: a fully transparent background (real alpha, not a drawn checkerboard), no floor, no shadow,
   clean edges on the hair. No size in the text (the request sets 1024x1536).
   With `refs`: the references are style only, draw a different person.

**Edit header** (starts every emotion; magenta version):

> Edit the attached image. Keep the exact same person: `<keep>`, the same clothing exactly as it is, the same realistic
> 3D render style, the same lighting, the same head-to-hips crop and framing, the same three-quarter turn toward the
> viewer's left, the same flat solid magenta #FF00FF background with no shadow. Change only the facial expression, the
> head angle and the arm and hand pose as described. 1024x1024.

The transparent version says "the same fully transparent background (real alpha) with no shadow" and ends with "Do
not redesign the character." instead of the size. (OpenAI's guide says to repeat the transparency in every edit.)

**What the script sends** (`--dry-run` prints it):

| Provider and model | Endpoint | Body |
|---|---|---|
| OpenRouter, Nano Banana 2 | `POST https://openrouter.ai/api/v1/images` | JSON: `model`, `prompt`, `input_references` (the base or `refs` as data URLs) |
| OpenRouter, GPT Image | same | JSON: as above plus `aspect_ratio: "2:3"`, `quality`, `output_format: "png"`, `background: "transparent"` |
| OpenAI, base without `refs` | `POST https://api.openai.com/v1/images/generations` | JSON: `model`, `prompt`, `n: 1`, `size: "1024x1536"`, `quality`, `output_format: "png"`, `background: "transparent"` |
| OpenAI, emotion (or base with `refs`) | `POST https://api.openai.com/v1/images/edits` | multipart: the same fields, the image(s) as `image[]` files, `input_fidelity` only if you pass `--input-fidelity` |

Leave `--input-fidelity` out for gpt-image-2 / 2.5 / 2.6: OpenAI says to omit it (gpt-image-2 always reads input
images at high fidelity). Only gpt-image-1.5 takes `high`.

**Emotions** (one line each: expression, head, hands):

| Emotion | Line |
|---|---|
| `happy` | A warm, genuine smile that reaches the eyes, cheeks slightly lifted. Head tilted a little toward the viewer. One hand resting lightly on the belt |
| `sad` | Inner ends of the brows raised, eyes lowered and a little glossy, mouth corners slightly down. Head bowed a little, shoulders dropped. Hands loosely clasped in front of the waist |
| `angry` | Brows drawn down and together, eyes narrowed, jaw set, lips pressed into a firm line. Chin lowered slightly. One hand clenched into a fist at the side |
| `shy` | A small embarrassed smile, gaze glancing down and away, a faint natural flush. Head tilted down. One hand tucking a strand of hair behind the ear |
| `surprised` | Eyebrows raised high, eyes wide, lips parted in a small "oh". Head pulled back slightly. One hand raised halfway toward the chest, fingers open |
| `thinking` | One brow slightly raised, eyes looking up and to the side, lips pursed a little. Head tilted. Index finger and thumb resting at the chin |
| `laugh` | An open, joyful laugh showing the upper teeth, eyes crinkled, cheeks lifted. Head tipped back slightly. One hand raised loosely near the mouth |
| `smug` | A knowing smirk, one brow raised, eyes half-lidded on the viewer. Head tilted. One hand on the hip |
| `flustered` | A bright blush, eyes darting away, mouth open mid-word. Head pulled back. Both hands raised in front of the chest, palms out |
| `pout` | Lower lip pushed out, cheeks slightly puffed, eyes off to the side. Head turned a little away. One fist on the hip |
| `tired` | Drooping eyelids, a small yawn behind the hand, shoulders slack. Head tilted. One hand over the mouth |

Scripts name emotions in their lines (`"emotion": "happy"`, `docs/reference.md`); a missing image falls back to
`default`. Make the emotions the character's scripts use.

**Races** (`race` in `character.json`; the script adds these features):

| Race | Features |
|---|---|
| `nord` | fair skin, light blond or light brown hair, tall strong build, pale blue or grey eyes |
| `imperial` | olive skin, dark brown hair, average build, brown eyes |
| `breton` | fair skin with light freckles, chestnut hair, slightly softer features, green or hazel eyes |
| `redguard` | dark brown skin, black hair short or tied back, brown eyes, athletic build |
| `altmer` | golden skin, very tall slender build, long golden or pale hair, long pointed ears, amber eyes |
| `dunmer` | ash grey-blue skin, glowing red eyes, dark hair, pointed ears, sharp cheekbones |
| `bosmer` | tan skin, shorter lithe build, reddish-brown hair, short pointed ears, amber eyes |
| `orc` | grey-green skin, small lower tusks, dark hair, broad shoulders, strong jaw |
| `argonian` | reptilian head with a short snout, fine scales, a crest of horns or frills instead of hair, reptile eyes |
| `khajiit` | feline head and face with short fur, cat ears, cat eyes and whiskers, fur on the hands and arms |

The `look` field can override any of these ("white hair" in `look` wins over the race's hair).

## Troubleshooting

| What you see | Do this |
|---|---|
| `ERROR no openrouter API key` / `no openai API key` | Ask the user to set the variable or write the key file the message names. Don't ask for the key in chat |
| `ERROR HTTP 402` / `401` | The account has no credit, or the key is wrong. Tell the user |
| `ERROR HTTP 400` from OpenAI that names `background` or `transparent` | This model doesn't take a transparent background. Use `--model gpt-image-2.5-sunburst`, or `--backdrop magenta` (the magenta cut-out then runs) |
| `ERROR HTTP 400` from OpenAI that names `input_fidelity` | Leave `--input-fidelity` out |
| `ERROR HTTP 403` from OpenAI | The key's organisation or project has no access to this model (OpenAI may ask for organisation verification). Tell the user |
| `ERROR HTTP 400` from OpenAI about safety, or `no image in the reply` | The model refused or a filter stopped it. Rephrase or simplify the wording of `look` / `outfit` and try once more. Then tell the user |
| `--provider openai takes a GPT Image model` | `character.json` or `OSV_IMAGE_MODEL` has a non-GPT model. Pass `--model gpt-image-2.6-sunburst` or fix `model` |
| `can't make a transparent background` | Only GPT Image 2.5 / 2.6 make one. Remove `"backdrop": "transparent"` or pick one of those models |
| `budget guard` | The run would pass `--budget`. Raise it only if the user agreed to the cost |
| `no token prices known ... logged the estimate` | An OpenAI model outside gpt-image-2 / 2.5 / 2.6: the cost log holds the estimate. Check the real cost on the OpenAI usage page |
| `warn: transparency was asked for but the image has none` | Generate it again. Still none: `--backdrop magenta` for this character (base and emotions) |
| A checkerboard drawn into the picture | Not transparency. Generate again |
| `the reply is jpg/webp, not PNG` | The automatic conversion failed. Convert the file to PNG (any image editor), then `approve` it or use it with `--base` |
| `no approved base` | Run `approve --char <dir> --base base-<n>.png`, or pass `--base` |
| `the border colour ... is not magenta` | The model ignored the backdrop. Generate again; the cut-out needs the flat magenta |
| Each emotion looks like a different person | Make the emotions from the approved base (`approve`, or `--base`). Put the drifting details into `keep` |
| The person turns the other way in one emotion | `--only <emotion>` again, or `pack --mirror <emotion>` |
| Holes in the cut-out | Magenta, pink or purple on the person. Change `outfit` / `palette`, start from step 3 |
| A pale or pink edge around the hair | Generate the base again (a sharper edge on plain magenta); the cut-out unmixes thin edges but not a pink glow |

## Files

- `tools/portraits/portraits.js`: the commands (`init`, `prompt`, `base`, `approve`, `emotions`, `pack`, `cutout`,
  `shrink`, `sheet`, `models`).
  Defaults: `openrouter` with `google/gemini-nano-banana-2.1`, `openai` with `gpt-image-2.6-sunburst`.
  `--provider` / `--model` (or `provider` / `model` in `character.json`, or `OSV_IMAGE_PROVIDER` / `OSV_IMAGE_MODEL`)
  pick others. `node tools/portraits/portraits.js` with no command prints the full option list.
- `tools/portraits/test.js`: an offline test (no API calls, a mocked fetch for both providers):
  `node tools/portraits/test.js`.
- `~/.config/ostimvn/image-costs.jsonl`: one line per paid image (time, provider, model, prompt id, cost, where the
  cost came from: `usage.cost`, `usage-tokens` or `estimate`, file name). `OSV_CONFIG_DIR` moves `~/.config/ostimvn`.
- `ostimvn-core/docs/packs.md`: the pack format. `ostimvn-core/spec/pack.schema.json`: the schema of `pack.json`.

## Sources (checked 2026-12-03)

- OpenAI Images API reference, create and edit:
  https://developers.openai.com/api/reference/resources/images/methods/generate.md,
  https://developers.openai.com/api/reference/resources/images/methods/edit.md
- OpenAI image prompting guide (GPT Image 2.6): https://developers.openai.com/api/docs/guides/image-prompting
- OpenAI image generation guide (cost, `input_fidelity`): https://developers.openai.com/api/docs/guides/image-generation
- OpenAI pricing (token prices): https://developers.openai.com/api/docs/pricing
- OpenRouter Image API: https://openrouter.ai/docs/api/api-reference/images/generate-an-image.md and the live model
  list https://openrouter.ai/api/v1/images/models (which models take `background: "transparent"`)

Not confirmed: OpenAI's API reference lists transparent backgrounds for gpt-image-2.5 (and gpt-image-2 in preview) but
doesn't name 2.6; the 2.6 prompting guide and OpenRouter's model list say 2.6 takes it. OpenAI publishes no per-image
price for 2.6, only token prices, so the per-image prices above are estimates.
