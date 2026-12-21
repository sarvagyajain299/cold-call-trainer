# Notes: things to add and do

Personal to-do and ideas list for this project. Add new items at the top of "Inbox". Move them when done.
Planned phases live in `../PROJECT_SCOPE_AND_FUTURE_PLANS.md`; nothing here starts until you say so.

## Inbox (new ideas, not sorted yet)

- Do one real call to confirm the live highlight lands while the prospect is still talking (only tested with simulated lines).

- Desktop lessons UI: scrolling should move the lesson forward, instead of having to click to advance.
  - Why: mouse scrolling is familiar, and familiarity is what makes something intuitive.
  - Alternative: clicking anywhere moves the lesson forward, but only when the screen has no box or button the user must click.
- Scorecard: detect interruptions and talking over each other (new), and name the slurred words (partly there).
  - Pace and the "share of words understood clearly" already exist; slurring could list the specific low-confidence words from Deepgram.
  - Interruptions: compare user word timestamps (Deepgram) with prospect turn times in the ElevenLabs transcript. Overlap = both talking at once. Report "you cut them off N times" and "they cut you off N times".
  - Cost about $0 (maths on data we already fetch). About 1-2 hours with tests.
  - First check: do the recording and transcript times line up to the second? (unverified, see ../PROJECT_CONTEXT.md section 6.2). Also check whether ElevenLabs marks interrupted turns itself.

## To do


## Later / maybe

- [ ] Step 5 items (region voices, progress charts, ambient sound, drill mode, edit/delete projects, backups). See ../PROJECT_CONTEXT.md section 6.
- [ ] Add `recordings/` to `.gitignore` before any commit.

## Done

- 2026-11-21: Answer bank keeps your own good replies (coach score 7+ or a win). Scorecard shows "New answers from this call" (Keep / Edit / Delete / approve and add to facts). Project facts now feed the coach, lessons, persona and backup sheet, so better lines stop inventing prices. [You] and [Company] fill from the project. Website project: script and backup sections written and saved ($0.039).
- 2026-11-21: Word-for-word script ("Write my script", Opus medium, measured $0.027), rewrite with before/after review that keeps your edits, answer bank from past calls (free), "Check this" on numbers or promises not in the project facts, live highlight (keywords, then Haiku 5.5 at about $0.0001 a lookup), project fields for your name, company and facts. Focus is now per project with names hidden.
