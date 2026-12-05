# The loop and its usage guard

## How the loop works

A scheduled run takes the top task from `loop/BOARD.md`, hands it to one subagent chosen by `loop/ROUTER.md`, and accepts the result only if `npm run gate` prints `GATE PASSED`. Then it commits on the milestone branch and logs the run. It never pushes. The steps, and the limits on each run, are in `loop/RUN.md`; read that rather than this page for how a run goes.

## The usage guard (first half)

Claude Code can hand a status-line command a JSON description of the session, including how much of the 5-hour and weekly allowances is used (`rate_limits.five_hour.used_percentage` and `rate_limits.seven_day.used_percentage`). `scripts/usage-statusline.mjs` reads that from stdin, writes `{ "fiveHour", "sevenDay", "at" }` to `loop/usage.json` (a figure is `null` when it was not given; the file is git-ignored) and prints a line such as `5h 24% · 7d 41%`.

To turn it on, add this to your own Claude Code settings (for example `~/.claude/settings.json`), with the path to this repository:

```json
{
  "statusLine": { "type": "command", "command": "node /path/to/this/repo/scripts/usage-statusline.mjs" }
}
```

Nothing in this repository edits any settings file. The second half, a run that reads `loop/usage.json` and stops when usage is high, is not written yet.

## Caveat

It is untested whether a scheduled (unattended) run receives these figures at all. The status line may only run in an interactive session, and the figures may be absent for some plans. Until that is seen working, treat `loop/usage.json` as possibly missing or stale (check `at`), and do not rely on it to stop a run.
