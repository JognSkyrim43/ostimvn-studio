# Test: Jenassa: Coin and Company

Its plugin is the hand-made one (houseCARL). The README's "Start it" and "What to click" list every step; in short:

1. Female player. Journal "Coin and Company", marker on Jenassa (the Drunken Huntsman).
2. "You look like you've seen a few fights.": stage 20. Between 18:00 and 04:00, "About those terms." starts chapter
   1 (stage 30). A male player never sees the lines.
3. Choices raise `jenassa.trust`; ending with trust >= 2: stage 40, else 45.
4. Hire her, find a bench: "By the Hearth" plays on the bench; away from benches, the standing version.
5. With trust <= 1 the Play button offers "Strictly Business" instead.

Automated: `node tools/test-quests.js` parses and lints `OSVEx_JenassaShowcase.esp`;
`node tools/test-examples.js` checks the stories.
