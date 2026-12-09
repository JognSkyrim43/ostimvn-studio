# Test: Ember: a flame atronach

**Requires OCreatures** (the `atronachflame` type and the scene `OCrAtronachFlameIdleMX`). Without it only
`ember-sparks` and `fire-alone` play.

Automated: `node tools/test-examples.js` (section "Ember").

Not yet run in game.

## In game

1. New game or an existing save: the journal has "Warm Hands" (no map marker).
2. Magic > Powers has **Warm your hands** and **Greet an atronach**. Learn Conjure Flame Atronach if needed
   (`player.addspell 000204C3`) and summon one: that is Ember.
3. A man: cast Warm your hands at Ember. The overlay shows "Which story do you want to play?" with Warm hands and
   Watching the sparks. Arrow keys and Enter, or the mouse; Esc closes it and nothing plays. Pick each in turn on two
   saves.
4. A woman: cast Warm your hands at Ember: the sparks story plays at once (no menu).
5. After the story: stage 20, the quest completes; `OSVCall flag ember.warmed` is 1.
6. Before step 5 (the quest takes both powers away when it completes), cast Greet an atronach at another flame
   atronach (`player.placeatme 00023AA6`, then calm it): a man gets `fire-meet`, a woman `fire-alone`.
   `ember.others` goes up by one.
7. Cast Greet an atronach at Ember, at a frost atronach, at a person: nothing plays.
