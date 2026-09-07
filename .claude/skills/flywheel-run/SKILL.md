---
name: flywheel-run
description: Execute a process contract as the runtime — follow its fixed rules, persist to the repo's datastore per DATA.md, prove the write, mature the contract. Use to run an operation defined with /flywheel-process; Claude is the backend.
argument-hint: "[process-slug] [input...]"
allowed-tools: Read, Edit, Write, Grep, Glob, Bash
---

# /flywheel-run — execute a process (Claude as the backend)

Run this process against the given input: **$ARGUMENTS**

There is no static backend here — **you are the execution**. You follow the contract's fixed rules the way a service would, apply judgment only where the contract permits, and land the result in the repo's real datastore.

## 0. Progress ledger (spans the whole run)

At run start, materialize each contract Rule as a visible task in the host task system (one task per Rule, in order) and update states (`pending → in_progress → completed`, `blocked` on gates/failures) **at every transition**. Telemetry is two-tier: append **one JSON line per transition** to `.claude/flywheel/runs/<slug>/<date>.jsonl`, and render the HTML report `.claude/flywheel/runs/<slug>/<date>.html` from that JSONL only at gates/blockers and at the final report — declared repo extensions may adjust the filenames (e.g. a per-profile suffix) — (ledger + timings, gates, unit telemetry, outputs, verdict, and a **cost block labelled as proxies** — totals of the per-transition `cost` fields `bytes_out` / `tool_calls` / `elapsed_s`, never tokens — never secrets); republish the artifact to the same stable URL each time the HTML is rendered, never per Rule transition. Chat is for gates, blockers, and the final report only — routine progress lives in the ledger. If the task system or artifact publishing is unavailable, proceed anyway and say so in the final report (fail-open, never block the run).

## 1. Load the contract and the data strategy

Parse the first token as the process slug and the rest as input. Read `.claude/flywheel/processes/<slug>.md`. If it is missing, stop and point the user to `/flywheel-process <description>` — do not improvise a contract. Read `.claude/flywheel/DATA.md` for the persistence access/conventions, and the process's own **Persistence** section for any per-process override. If the contract's frontmatter declares `extensions:`, read each `.claude/flywheel/extensions/<name>.md` and honor it for the whole run — extensions may add inputs (parse their tokens, e.g. `profile=<id>`, with the extension's defaults), output namespacing, isolation rules, telemetry naming, or capability fallbacks. Extensions never override the contract's Rules, Output schema, or Guardrails.

## 2. Execute against the fixed rules

Follow **Rules (fixed contract)** step by step on the given input, under the conventions of every declared extension (namespacing, isolation, added inputs). Within **Judgment latitude** — and only there — apply reasoning to make the result better than a rote script would; never let judgment override Rules, Output schema, or Guardrails. Produce a result that conforms **exactly** to the **Output schema** (every field, correct type). If an input is invalid or a rule cannot be satisfied, follow the Guardrails' partial-failure path and record it — do not fabricate fields to make the output look complete.

## 3. Persist per the repo's strategy — and prove it landed

Write the result to the store named in DATA.md / the contract's Persistence section, using the concrete tool it specifies (a `psql`/CLI command, a Postgres/Supabase MCP call, an ORM/repo script). Rules:

- **Idempotent** — upsert on the declared idempotency key; re-running the same input must not create duplicate rows.
- **Safe** — wrap multi-statement writes in a transaction; obey the destructive-operation ban (no `DROP`/`DELETE`/`TRUNCATE`/schema changes without explicit human confirmation).
- **Verified** — show the actual write (the SQL/tool call) and confirm it with evidence: affected-row count or a read-back of the row. A persist you did not observe landing does not count as done — the same standard `/flywheel-work` holds for tests.

If the process declares a `metric`, dispatch the `evaluator` agent to independently check the persisted result against it (as `/flywheel-autoloop` does) before reporting success, rather than trusting your own read.

## 4. Reflect and mature the contract

After a successful run, spend one short reflection on whether the contract should get sharper — but **only on evidence from this run**, at most one refinement, and never drift for its own sake:

- A rule was ambiguous and you had to make a call → tighten the rule so the next run is deterministic.
- A recurring input shape, edge case, or data-quality issue the Rules don't mention → note the guard.
- A judgment heuristic that measurably improved the output → promote it from ad-hoc to written latitude.

If (and only if) something qualifies, append a dated entry to the contract's **Improvement log**:

```
### <YYYY-MM-DD> — <one-line what changed>
<why, from this run's evidence>
```

If the refinement changes the fixed Rules, Output schema, or Persistence, also bump the contract's `version` and edit the relevant section — the Improvement log records *why*, the sections stay the source of truth. Most runs add nothing; that is correct. Stage the contract if you changed it.

## 5. Report

Report tersely: the input, the key output fields, **where it persisted** (table + row id/keys, with the read-back evidence), the evaluator verdict if one ran, and any maturation. If a durable, cross-process lesson emerged (not process-specific), suggest `/flywheel-compound`.
