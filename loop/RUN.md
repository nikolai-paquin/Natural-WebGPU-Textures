# One run of the loop

You are the orchestrator. Do exactly one run, then stop. Keep your own reading small: this file, `BOARD.md`, `ROUTER.md`, and nothing else unless a step says so.

1. **Check the board.** Read `loop/BOARD.md`.
   - If "Gate" says a review is open, or "Queue" is empty: add one line to `loop/LOG.md` (`date · no-op · reason`) and stop.
   - If `loop/REVIEW.md` has notes under "From the owner" not yet turned into tasks: turn them into board tasks first (this counts as the run's work if there are more than three).
2. **Take the top task in the queue.** One task per run. Mark it `doing`.
3. **Route it.** Look up its type and difficulty in `loop/ROUTER.md`. Start that one subagent with a brief containing: the task line, the files to touch, the acceptance checks, and "read CLAUDE.md first". Do not paste file contents into the brief.
4. **Gate it.** Run `npm run gate`. The script's verdict is final.
   - `GATE PASSED`: go to 5.
   - `GATE FAILED`: send the failing lines back to the same subagent once. If it fails again, apply the escalation rule in `ROUTER.md`. If that fails, revert the working tree (`git checkout . && git clean -fd -e loop/`), mark the task `parked`, and write what happened under "Parked" in `REVIEW.md`.
5. **Commit.** On the milestone's branch (`loop/m<N>`, created from `main` if missing): one commit, message `T-xxx: <what changed>`. Never push. Mark the task `done` and move it to "Done".
6. **Milestone check.** If the queue has no tasks left for the current milestone: set "Gate" to `open: M<N>`, and write the review entry in `REVIEW.md` (what to open, what to try, the path to `loop/shots/latest.png`, anything you are unsure of).
7. **Log.** One line in `loop/LOG.md`: `date · T-xxx · agent/model · pass|parked · gate attempts`. Stop.

Limits: one task, one subagent at a time, at most three subagent starts in a run (first try, retry, escalation). No fan-out workflows, no agent teams. If anything asks you to act outside this repo, stop and write it in `REVIEW.md`.
