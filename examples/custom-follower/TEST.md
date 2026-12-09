# Test: Ingrid, a follower of her own

Not playable yet: the plugin with the NPC Ingrid is not built (`TODO.md`). What can be tested now:

1. `node tools/test-examples.js`: the stories check clean.
2. The Characters page (Studio or overlay gear) lists the portrait pack "Ingrid" with Ingrid's default portrait.
3. In a scene started from the console (`OSVCall start ingrid-meeting` near an actor with her id, once the plugin
   exists): her lines show her portrait; `ingrid-chat` is offered by the Play button once `ingrid.met` is 1.
