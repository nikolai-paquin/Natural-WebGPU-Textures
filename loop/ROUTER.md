# Router

A table, not a judgement. The board gives each task a `type` and a `difficulty`; this says who does it.

| type | difficulty | agent | model |
|---|---|---|---|
| chore (rename, move, docs, config) | any | builder | haiku |
| test (add or fix tests) | any | builder | haiku |
| feature | normal | builder | sonnet |
| feature | hard | shader-artist | opus |
| shading (a new shading model, a new GLSL chunk) | any | shader-artist | opus |
| physics (a new solver or behaviour) | any | shader-artist | opus |
| material (a new preset on existing shading) | any | builder | sonnet |
| judge (compare a screenshot with a reference, describe a difference) | any | verifier | haiku |

Pass the model in the Agent call so it overrides the agent file's default.

**Escalation.** After two gate failures on the routed model, one attempt one tier up (haiku → sonnet → opus). There is no tier above opus here: an opus task that fails twice is parked for the owner, who may rerun it on a stronger model.

**Checking is the gate's job.** Use the verifier only for a `judge` task, never to re-run or second-guess `npm run gate`.
