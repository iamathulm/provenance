# Docs and release (v1.0.0): design

## Intent

The last phase. An industry reviewer with about ten minutes should be able to tell what Provenance is,
how it works, how to run it and what was measured, and be able to check each claim. The brief's
definition of done asks for a README covering architecture, setup, runbook, known limits, data
handling, quota and cost, and recovery, and for every requirement to be met or marked failed.

## Goals

- Published scores come from the code that ships.
- One table gives each FR and NFR a status and the file or test behind it.
- The missing pages exist: architecture, runbook, known limits, demo script, changelog.
- A `v1.0.0` release.

## Non-goals

- No new features and no screen changes.
- No work to improve a score. Misses are reported.
- No new load, ingestion or accessibility runs. Those reports keep their dates.
- No re-run of the prompt optimizer. Its report is history and says so.

## Anti-goals

- A claim with nothing behind it, or a miss that a reader has to dig for.
- A command in the docs that nobody ran.
- A second copy of the same fact that can drift from the first.

## Constraints

- Free tiers only, no card. If a quota blocks a run, stop and report; do not pay or swap the judge
  silently.
- Keys stay in `.env`; never printed or committed.
- Phase pull requests against `main`; the user merges.
- The user records the video and approves the deploy and the release.

## Approaches

1. **Re-run the evaluations, then document what they show, misses included (chosen).** Small quota
   cost, no behaviour change, the brief allows a gate marked as failed.
2. **Fix the misses first, then document.** Better numbers if it works. It means retrieval and prompt
   experiments with an uncertain payoff, more quota and more days.
3. **Document the committed numbers with their dates.** No quota. The numbers predate the Word
   chunking change, so they would not describe what ships.

The user picked 1.

## Design

Two pull requests.

**Evidence.** Re-run retrieval (dev and test, with ablations), SQL, answers (10 items per domain and
split, Gemini judge) and guardrails into `eval/reports/`. The app's "Under the hood" page reads those
files, so it updates with the next deploy. Refresh `docs/eval-report.md`, raise any retrieval floor
the new baseline has outgrown, and write `docs/requirements-status.md`. A test checks that every
relative link and every cited test in the docs exists.

**Pages.**

| Page | Holds |
|---|---|
| `README.md` | What it is, live link, one diagram, a short scores table with misses, one-command run, links |
| `docs/architecture.md` | Request path, ingestion and deployment, each with a Mermaid diagram |
| `docs/runbook.md` | Operating, failures, recovery, secrets, quota; links to `deploy.md` rather than copying it |
| `docs/known-limits.md` | Every limit in one place |
| `docs/adr/0011`–`0014` | Sessions and same-origin proxy; cloud hosts; domain profiles; A2UI considered and deferred |
| `docs/demo-script.md` | About five minutes, shot by shot, with a recording checklist |
| `CHANGELOG.md` | One entry per phase |

Also: `DESIGN.md` records the action colour pair noted as owed in `docs/progress.md`, and the version
strings become `1.0.0`.

## Misses and gaps the status table must show

As committed today; the re-run may move the first three.

- Research MRR@10 0.58, target 0.65.
- Company faithfulness 0.82, target 0.85.
- Research sentence coverage 0.90, target 0.95.
- Research retrieval p95 4.0 s for one user, target 3 s.
- Research first-token time was not measured. Company's was measured on 8 answers, not 100 queries,
  because of the free quota.
- RAGAS context precision and recall were not run (ADR-0009).
- No usage alerts are configured (NFR-10). The in-app usage meter exists.
- FR-05 names Voyage reranking; FlashRank is used (ADR-0005).

## Left to the builder

Wording, diagram layout, the order of runbook entries, demo narration.
