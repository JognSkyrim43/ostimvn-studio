# In-game test

**Requires OCreatures** with `OCrAtronachFlameIdleFX`, its Billyy assets, and OStim VN API 4.

1. Enable the example plugin and load a save with Lydia following. Find an open spot where both actors can stand.
2. Ask Lydia **[VN] Could we light the trail?** and close the dialogue. A flame atronach should appear beside
   Lydia and enter the Watch scene with her. Check that neither starts combat and the player stays outside the cast.
3. Choose **Keep watching** and finish the last line. The summon should disappear once the scene releases it.
4. Repeat and choose **Leave**. The summon should remain until the NPC scene ends. The example sets a
   one-minute scene duration so that cleanup is easy to observe.
