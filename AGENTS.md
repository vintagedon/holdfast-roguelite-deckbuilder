# AGENTS.md

Entry point for AI coding agents working on this repository.

## Project Identity

**Domain:** Game Development / Card Game / Roguelite
**Repository:** https://github.com/vintagedon/holdfast-roguelite-deckbuilder
**Purpose:** A browser-based roguelite deckbuilder where every mechanic runs on a universal modifier engine. The player conquers 6 procedurally generated regions in a finite campaign. Two applications share a data layer: a Python simulation and a full-DOM GameUI frontend, both consuming shared JSON definitions.

## Key Files

| File | Purpose |
|------|---------|
| [docs/game-design-document.md](docs/game-design-document.md) | Source of truth for all mechanics, systems, and architecture |
| [data/](data/) | Shared JSON definitions: cards, characters, regions, world deck |
| `/opt/agents/repos/spec/` | Shared active milestone-spec queue; completed specs archive under its `YYYY-MM/` directories |
| [docs/research/](docs/research/) | Gemini Deep Research output: reference material, not spec |

## Architecture

```
data/          → Shared JSON (cards, characters, regions, world deck)
simulation/    → Python Monte Carlo balance testing (Phase 1)
game/          → Full-DOM GameUI frontend (Phase 2+)
```

Both `simulation/` and `game/` consume `data/`. The simulation's ResolverEngine is authoritative; the GameUI frontend must produce identical results for the same inputs.

## Current State

- **Engine, 07a and 07b.** The [07a handoff](docs/07a-engine-handoff.md) covers live region play, v2 saves, seed 1’s earned crossing and 16 pending world pairs. The [07b handoff](docs/07b-tempo-handoff.md) adds the `tempo` and `tough` profiles for review in development builds. Corrected 07a rules remain the default. Prepare public data before browser runs.
- **Presentation base (operator decision, 2026-12-08):** Adopt and adapt the owned HTML5 Card Game Production Bundle. Use Deck Manager's Alchemy card composition and dimensions in the Battle Foundry combat presentation; Foundry's existing card ratio and the separate frame/FX pack proportions are not requirements. Extend the editable SVG illustration vocabulary for Holdfast. Preserve the card API and authoritative Holdfast rules; add the reviewed hand/targeting behavior around this base. See the decision addendum in [the UI review](docs/2026-12-08-deckbuilder-ui-review.md#operator-direction-production-bundle-as-the-base). This establishes the presentation direction, not implementation dispatch or completed visual acceptance.
- **Phase:** Live campaigns run through the full-DOM GameUI review screens. Spec 06 Amendment 1 card-presentation v2 is complete. Final screens and visual acceptance remain open in 08a and 08b.
- **GDD:** v1.1 (flavor system, tags, fixed-point arithmetic)
- **Tests, 2026-12-22.** 408 Python and 146 frontend tests pass on ml01a and TypeScript is clean. Preserve the original screen baselines. The December 12 counts and the crash on the default region-two route predate 07a.
- **Pickup review:** [2026-11-07 assessment](docs/2026-11-07-pickup-review.md) confirms energy-unit errors in both engines, a world-modifier crash, lost encounter attrition, and upgrades lost on restore. 07a repairs all four. Historical balance results require reassessment after repairs.
- **Preview:** `https://holdfast.donfather.site/` on ML01a, published with `./publish.sh` to `/opt/agents/nginx/www/holdfast`; the card gallery remains DEV-only.
- **M3a Analysis (pre-deck):** `reports/m3-analysis-pre-deck-mechanics/` archived before deck mechanics
- **M3b Analysis (pre-M3c):** `reports/m3-analysis-pre-m3c/` archived before M3c tuning
- **M3c Analysis (pre-M3d):** `reports/m3-analysis-pre-m3d/` archived before M3d tuning
- **Historical M3d analysis.** Preserve `reports/m3-analysis/`. Targeting, effect resolution and cross-engine differences undermine its use for current balance decisions.
- **Next discussion, 2026-12-12.** The [application and spec review](docs/2026-12-12-app-and-spec-review.md) covers Claude's v0.2 edits to [07 mechanics repair](/opt/agents/repos/spec/2026-12-08-holdfast-spec-07-mechanics-repair.md), [08a cards and motion](/opt/agents/repos/spec/2026-12-08-holdfast-spec-08a-bundle-cards-motion.md) and [08b combat integration](/opt/agents/repos/spec/2026-12-08-holdfast-spec-08b-combat-ui-integration.md). Resolve the rules and parity findings before measuring balance. Card assembly can proceed independently after its prerequisites. Combat needs both the engine and cards plus a route through the opening hazard or event. All three drafts await discussion and dispatch. Preserve the frozen `createHoldfastCard` contract. Visual acceptance remains open. The split replaces parked 04. Campaign flow 05 stays parked. Both historical specs remain under `/opt/agents/repos/spec/2026-06/`.
- **Asset approach (operator clarification, 2026-11-07):** Adopt and adapt purchased components. Purchased source can remain in the separate asset library and need not enter this public repository. Raw-source redistribution restrictions are packaging considerations, not a reason to reject useful components or require fresh reimplementation. Evaluate fit, adaptation effort and the selected product's end-product terms.
- **Primary asset candidates (operator emphasis, 2026-11-07):** Card Forge for card production and review; Card Battle Foundry for substantial combat-interface adoption; Card Actions UI 90 for interaction audio. The [asset assessment](docs/2026-11-07-asset-review.md) maps each to Holdfast. Evaluate these directly before prioritizing supporting HUD/decorative packs; adoption remains planning work while the project is paused.
- **Card visual reference (operator follow-up, 2026-11-07):** Don prefers the Fantasy Card Collection & Deck Manager's Alchemy collection cards shown in the supplied screenshot. Promote its editable SVG art, HTML/CSS card composition and browsing code to the primary shortlist. Preserve `createHoldfastCard` behavior/API while allowing its appearance to change; the current SVG composition is not a requirement. Evaluate Card Motion & Magic FX as a supporting animation source. The asset assessment records the exact package and proposed adaptation scope.
- **Interaction references.** The [December 8 review](docs/2026-12-08-deckbuilder-ui-review.md) covers Benny's hand and targeting, Recard's DOM input, the Domutai and heyheythere demos and Storm Keeper's scripted choreography. Use the Alchemy cards in Foundry and adapt the arrow separately. Search the index in `/opt/agents/reference-files/game-assets/` before opening archives. Benny's ZIP moved to `collections/systems/godot/deckbuilder-kit-godot-full.zip` with its original hash. The earlier staging path in 08b is stale.

### M3d Key Findings (5000 seeds x 3 strategies, post-stun-fix-and-AI-rework)

| Strategy | Win Rate | Avg Regions | Avg Turns |
|----------|----------|-------------|-----------|
| aggressive | 49.9% | 4.29 | 67 |
| defensive | 42.2% | 4.17 | 52 |
| balanced | 51.3% | 4.40 | 61 |
| **Spread** | **9.1%** | | |

**GDD Degenerate Signal Checklist (post-M3d):**
- Signal 1 (Win rate in band): ✅ All three strategies in 40-55% band
- Signal 2 (Upgrade dominance): ✅ Upgrade randomization added; RNG tie-breaking
- Signal 3 (World card auto-accept/skip): ✅ AggressiveAI now accepts net-positive world cards
- Signal 4 (Speed ceiling): ✅ Stun loop fixed; SPEED_MIN_FLOOR=10 prevents 0-Speed stun locks
- Signal 5 (Card combo win rate): ✅ deep_focus_01 fixed in M3b; no anomaly

**Convergence warning:** All strategies pick same first region >80% of the time (difficulty ordering forced).

### M3d Changes Applied

| Change | Details |
|--------|---------|
| Stun fix | `shield_bash_01` Speed PCT_SUB 100 to 50; `SPEED_MIN_FLOOR=10` added to `engine/stats.py` |
| AggressiveAI v2 | Tank guarantee, combo-aware scoring, focus-fire on lowest HP, net-positive world card acceptance |
| Upgrade randomization | `_pick_greedy_upgrade` and `pick_greedy_upgrade` both accept `rng`; tied candidates chosen randomly |
| New tests | `test_speed_floor.py` (5), `test_aggressive_ai_v2.py` (5), `test_upgrade_picker.py` (5) |
| Archives | `reports/m3-analysis-pre-m3d/` snapshot before M3d tuning |

### M3c Changes Applied

| Change | Details |
|--------|---------|
| Speed PCT cap | `SPEED_PCT_CAP = 75` in `engine/stats.py`; capped at +75% from pct modifiers |
| Adrenaline stacking | "stack" to "replace" (prevents double-stacking +30% speed) |
| AggressiveAI fix | Emergency heal at <25% HP; overkill prevention; AoE preference with 2+ enemies |
| Enemy HP budget | `100 + difficulty * 25` (up from `90 + difficulty * 25`); defense caps raised |
| Collector branch fix | Branch keys correctly mapped to A/B families |
| New tests | `test_speed_cap.py` (5), `test_aggressive_ai.py` (3), `test_collector_fix.py` (7) |

### M3b Changes Applied

| Change | Details |
|--------|---------|
| `deck_copies` on Card model | Field added; all 15 base cards + 6 hazard cards updated in JSON |
| deep_focus_01 fix | energy_cost 0 to 1, FLAT_ADD Energy value 3 to 1 (eliminated infinite energy loop) |
| Deck system | `initialize_deck`, `draw_cards`, `discard_hand`, `discard_card` added |
| Combat loop rewrite | Uses hand/draw/discard mechanics + multi-play per turn + seeded RNG |
| Upgrade tree loader | `loader.py` loads `data/cards/upgrade-trees.json`; `GameData.upgrade_trees` populated |

### Delivered Milestones

| Milestone | Spec | Delivered |
|-----------|------|-----------|
| **M1** | `openspec/changes/archive/2026-03-17-m1-data-schemas/` | Pydantic models, JSON data files, 95 tests |
| **M2a** | `/opt/agents/repos/spec-ml01/archived-manual/2026-03-17-holdfast-spec-01-m2a-resolver-combat-spec.md` | Stat resolver, CT turn order, encounter resolution |
| **M2b** | `/opt/agents/repos/spec-ml01/archived-manual/2026-03-17-holdfast-spec-02-m2b-procedural-generation-spec.md` | Character/enemy/region/encounter generators |
| **M2c** | `/opt/agents/repos/spec-ml01/archived-manual/2026-03-17-holdfast-spec-03-m2c-campaign-loop-spec.md` | Data loader, campaign state, full macro loop |
| **M2d** | `/opt/agents/repos/spec-ml01/archived-manual/2026-03-17-holdfast-spec-04-m2d-ai-heuristics-spec.md` | 3 player AIs, enhanced enemy AI, Monte Carlo runner |
| **M3a** | `staging/m3a-balance-analysis-spec.md` | Telemetry, analysis package, 5000-seed run, balance report |
| **M3b** | `staging/m3b-deck-mechanics-spec.md` | Deck system, upgrade tree loader, deep_focus_01 fix |
| **M3c** | `staging/m3c-balance-tuning-spec.md` | Speed cap, AI fixes, enemy HP tuning |
| **M3d** | (inline fixes) | Stun fix, AggressiveAI v2, upgrade randomization |
| **M4a** | (TypeScript resolver port) | Browser-safe sim package, parity fixtures, seeded RNG |
| **M4b** | `/opt/agents/repos/spec-ml01/archived-manual/2026-05-01-holdfast-spec-04-m4b-phaser-frontend-spec-v3.md` | Phaser 4 first playable, steppers, scenes, Pixel Quest public prep |
| **M4b-GUI** | `/opt/agents/repos/spec/2026-06/2026-06-22-holdfast-spec-01-gameui-vendor-dom-shell.md` | GameUI vendored (dark-fantasy), Phaser removed, vanilla DOM screen router + placeholder screens, Playwright baselines |
| **M4b-GUI-02** | `/opt/agents/repos/spec/2026-06/2026-06-22-holdfast-spec-02-card-renderer.md` | Data-driven `createHoldfastCard` over `createCard` (energy badge, effect icons, accent tint, upgrade pips, shine, inspect modal), RPG icon staging, DEV-gated card-gallery route + 8th dark-fantasy baseline |
| **M4b-GUI-03** | `/opt/agents/repos/spec/2026-06/2026-06-22-holdfast-spec-03-asset-foundation-build-correctness.md` | Stage vendored `game/vendor/gameui/` into gitignored `public/vendor/` so `vite build` serves the dark-fantasy skin; removed dead Pixel Quest staging; vendored card-icon subset in-repo (`game/assets/card-icons/`) for a hermetic build; `check-public` guards each staged family; `capture.py --build` build-output acceptance gate (build + `vite preview` + skin/asset/network assertions) |
| **M4b-GUI-06** | `/opt/agents/repos/spec/2026-08/2026-08-10-holdfast-spec-06-card-system-rewrite.md` | Frozen card contract, tall six-region deckbuilder frame, Runic Relic-derived five-layer mixed SVG/PNG art, SVG cost badges and upgrade gems, card backs, full 21-card gallery geometry/interaction assertions and baseline, root-path build gate, and scoped publisher |

## Critical: STAT_SCALE Awareness

`STAT_SCALE = 1000`. Entity `base_stats` in JSON are pre-scaled (HP 140 stored as 140000). **Card effect values in JSON are at display scale** (Arcane Strike FLAT_SUB value: 15, not 15000). The M2c data loader scales FLAT card values by STAT_SCALE at load time. PCT and MULTIPLY values are NOT scaled. Read the M2c spec "Critical: Card Value Scaling" section before touching the campaign loop.

Generation bounds (`data/entities/generation-bounds.json`) are at display scale. M2b generators handle their own scaling.

## Core Concept: Universal Modifier Engine

Everything in the game is modifier arrays on a 5-stat model (HP, Power, Speed, Defense, Energy). Cards, hazards, character passives, outpost upgrades, world events all resolve through the same engine. Read the GDD modifier tuple format and resolution order before implementing anything.

## Implementation Constraints

- Simulation targets 40-70% win rate across seeds, not 100% solvability
- Card upgrade branches must never pit economy manipulation against flat damage
- Speed percentage modifiers scale exponentially with the CT system; must be capped or taxed
- ResolverEngine must be pure functions: deterministic, no side effects, no UI coupling
- All game state must be serializable as JSON at any point
- All generators use `random.Random(seed)` instances, never global `random`
- Integer-only arithmetic in all game math, no floats

## Execution Environment

**Primary execution:** ML01a (`/opt/agents/repos/holdfast-roguelite-deckbuilder/`)
**Host contract:** `/opt/agents/repos/docs/environments/ml01a-project-work.md`
**Python:** `/opt/agents/venv/bin/python`; do not install into system Python.
**Review:** Scoped Don/Claude/GPT triad; the pickup assessment is the GPT contribution, not completed triad approval.
**Historical tooling:** ML01 used OpenCode/aoe and Claude.ai Projects; those records do not establish ML01a runtime requirements.

## Repository Structure

```
holdfast-roguelite-deckbuilder/
├── assets/                         # Game art (licensed asset pack, gitignored)
├── data/                           # Shared JSON definitions
├── docs/
│   ├── documentation-standards/    # Templates, tagging strategy
│   ├── research/                   # GDR output, reference material
│   └── game-design-document.md     # Source of truth for all mechanics
├── game/                           # Full-DOM GameUI frontend (Phase 2+)
├── internal-files/                 # Working documents
├── mods/
│   └── default/flavor/             # Word pools, epithet conditions
├── openspec/                       # OpenSpec metadata and archived change proposals
├── reports/                        # Monte Carlo analysis outputs
├── scripts/                        # Helper scripts
├── shared/                         # Cross-project utilities
├── simulation/                     # Python Monte Carlo simulation
│   ├── models/                     # Pydantic data models
│   ├── engine/                     # Resolver engine
│   ├── generation/                 # Procedural generators
│   ├── campaign/                   # Campaign loop
│   ├── agents/                     # AI heuristics and Monte Carlo runner
│   └── tests/                      # 367 tests
├── staging/                        # Staged work (gitignored)
├── AGENTS.md                       # This file
├── CLAUDE.md                       # Pointer to AGENTS.md
├── LICENSE                         # MIT
└── README.md
```

## Conventions

- **Documentation:** Use templates from `docs/documentation-standards/`
- **Commits:** Conventional commits (`feat:`, `fix:`, `docs:`, `test:`)
- **Tests:** `pytest simulation/tests/ -v` must pass before every commit
- **Frontmatter:** YAML frontmatter with tags from `docs/documentation-standards/tagging-strategy.md`
- **Interior READMEs:** Every directory has one

## Session Pattern

1. Read this file
2. Read the spec for the milestone you're working on from `/opt/agents/repos/spec/`
3. Read the GDD if working on mechanics or data schemas
4. Check directory READMEs for the area you're working in
5. Do work
6. Run `pytest simulation/tests/ -v`; all tests must pass
7. Update this file's "Current State" section if project state changed
