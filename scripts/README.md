<!--
---
title: "Holdfast replay and measurement tools"
description: "Reproduce local command traces, paired comparisons and the combat tempo tables"
author: "Codex"
date: "2026-12-19"
version: "1.0"
status: "Active"
tags:
  - type: directory-readme
  - domain: [game-design, simulation]
  - tech: [python, typescript]
---
-->

# Replay and measurement

Run from the repository root. Use the [07b handoff](../docs/07b-tempo-handoff.md) for browser controls. Keep outputs private. Actor snapshots, hand identities and unannounced plans are privileged. Never feed the observer back into a policy.

## Discovery

Use an empty output directory. The two optional study inputs are the private comparison and duration CSVs. Supply their paths under `$OUT/input` as shown to assert the original measurements. Omit the comparison argument if running without those inputs. Python imports the archived simulation for the first pair. The earlier combined experiment limits regional Energy terms during generation, multiplies elite HP at conversion and changes Speed after setup.

```bash
set -e
P=/opt/agents/venv/bin/python
OUT=$(mktemp -d)
mkdir -p "$OUT/input" "$OUT/stock"
git archive 21006a635005a9b16327277546a69aa6f199aff0 simulation data mods scripts | tar -x -C "$OUT/stock"
cp /opt/agents/repos/spec/reviews/2026-12-18-holdfast-combat-tempo/comparison.csv "$OUT/input/"
cp /opt/agents/repos/work-logs/evidence/2026-12-18-holdfast-run-length/counts.csv "$OUT/input/"
TEMPO_ROOT="$OUT/stock" "$P" scripts/tempo.py "$OUT/training" stock combined --compare "$OUT/input/comparison.csv"
"$P" scripts/tempo.py "$OUT/training" control speed floor energy plans tempo tough
"$P" scripts/tempo_tables.py "$OUT/training" stock combined control speed floor energy plans tempo tough
"$P" scripts/tempo_review.py "$OUT/training" > "$OUT/training/results.md"
"$P" scripts/tempo_targets.py "$OUT/training" stock control
"$P" scripts/tempo_hazards.py "$OUT/training" > "$OUT/hazard-minima.jsonl"
```

The cumulative steps are defined by [version 1](../data/tempo.json). Control contains the target and restore fixes. Speed adds role rolls, floor adds the regional cap and persistent protection, energy changes deployed hero bases, plans commits the first card, tempo adds one-impact hazards and tough changes only elite HP. Each step uses three policies on the same 100 boards. The held-out cohort has already been evaluated once. Regenerate its tables from saved CSVs and compressed traces using the last two reporting programs with profiles `stock combined control tempo tough`. Use new boards for any new tuning.

## Replay

```bash
"$P" scripts/tempo_opening.py > "$OUT/openings.jsonl"
"$P" scripts/tempo_fork.py tempo > "$OUT/branch-tempo.json"
"$P" scripts/tempo_fork.py plans > "$OUT/branch-plans.json"
"$P" scripts/tempo_worked.py > "$OUT/worked.jsonl"
"$P" scripts/tempo_cases.py | cmp - game/src/sim/__fixtures__/tempo.json
"$P" scripts/replay.py > "$OUT/control.ndjson"
"$P" scripts/tempo_parity.py plans tempo tough > "$OUT/paired.ndjson"
"$P" scripts/tempo_parity.py tempo > "$OUT/repeat.ndjson"
grep '"profile":"tempo"' "$OUT/paired.ndjson" | cmp - "$OUT/repeat.ndjson"
cd game
./node_modules/.bin/vite-node tests/tempo.ts "$OUT/paired.ndjson" "$OUT/branch-tempo.json"
./node_modules/.bin/vite-node tests/tempo.ts "$OUT/repeat.ndjson" "$OUT/branch-tempo.json"
./node_modules/.bin/vite-node tests/replay.ts "$OUT/control.ndjson"
```

`replay.py` preserves historical commands for two Balanced routes whose corrected targeting choices changed. Leave the existing fixtures intact. The campaign audit and paired comparisons use the corrected agents. The standalone battle fixtures hash each accepted or rejected command, including the visible projection and private result. The campaign driver compares both TypeScript paths with Python and reissues tickets after restore.

## Reading the files

Join campaigns and encounters on profile, policy and seed, then order by ordinal and zero-based slot. A trace line has the same key. Its battles skip events, whose receipts are recorded separately. Exact commands include automatic transitions. Compare the first differing position before interpreting route changes. Later position counts also reflect shifted inputs. Missing ratios and unimplemented mechanics have empty cells.

`tempo_threats.py` compares one card on a copy against projected passes. Count a commitment once if a hero invalidates it, lowers projected loss or puts another hero activation ahead. An attack with immediate positive loss belongs to the damaging subset. Canceled attacks may still be followed by reactive plays. Actual receipts and immediate projections answer different questions. The hazard policy scores survivors, then HP, then lower cost. The discovery audit searches defensive and Energy actions on the original deals, folding duplicate copies. All those entrants survive even the pass forecast. Pure healing, Speed and Power cannot improve impact mitigation on those boards. Net HP change includes ticks and healing.
