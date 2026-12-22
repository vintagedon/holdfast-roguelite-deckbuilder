---
title: "Holdfast ML01a pickup review"
description: "Repository state, migration verification, confirmed gameplay findings, and restart discussion"
author: "Codex"
date: "2026-11-07"
status: "Review"
tags:
  - type: report
  - domain: game-design
  - tech: typescript
---

## Pickup and verification

The checkout started clean on `main` at `99e6478a4d105c0e63d20fa35a67c31ade2758d9` (August 12, 2026). A fresh `git ls-remote --heads origin` confirmed GitHub main at exactly that SHA. Both retained local branches (`agent/holdfast-spec-03-asset-foundation` and `m2bcd-simulation-complete`) have zero commits outside main. GitHub returned no open pull requests and nine open issues (#15–23); several describe superseded Pixel Quest work or partly completed flow/card work. There is no preexisting merge backlog.

The pickup's publisher-path and documentation changes are isolated on `codex/ml01a-pickup`. No merge or gameplay rewrite is authorized by this assessment. The user has kept the project paused behind Within Parameters; this report is the GPT contribution for the scoped Don/Claude/GPT discussion, not completed triad approval.

Fresh verification on ML01a:

| Check | Result |
|---|---|
| Python simulation | 367 passed; one existing Pydantic enum-serialization warning |
| Frontend unit tests | 103 passed across 22 files (documentation previously said 101) |
| Production build/browser gate | Passed; six placeholder screens, dark-fantasy skin, required asset MIME checks, zero failed/off-origin requests |
| Eight screen captures | All semantic/gallery/interaction checks passed; all eight decoded RGBA images exactly equal the committed baselines |
| Existing SHA screenshot gate | Reports eight failures because PNG encodings differ by 4–36 bytes despite identical pixels; original baselines left untouched |
| Narrow gameplay probes | Reproduced the four findings below; these are not covered by the green suites |

Copied `node_modules/.bin` launchers had become ordinary files with broken relative imports. `npm ci` repaired them from the migrated local lockfile. That lockfile is ignored and untracked, so the current install is reproducible locally, but a fresh Git clone does not receive it. Pinning/tracking the lockfile and comparing decoded screenshot pixels are follow-up build-hygiene items. Initial restricted-process checks were rerun with the host access required by browser and subprocess tests.

## Hosting restoration

The old imported nginx configuration proves `holdfast.donfather.site` previously served `/opt/agents/www/holdfast` on ML01. ML01a had a hosts entry and a dormant route-map entry, but no active Holdfast site or published directory.

The restored site is `https://holdfast.donfather.site/`, serving `/opt/agents/nginx/www/holdfast`. Its standalone config is `/opt/agents/nginx/config/holdfast-site`, enabled by `/etc/nginx/sites-enabled/ml01a-holdfast`. It reuses existing TLS certificates and the loopback/management listeners (loopback and the management address), with HTTP-to-HTTPS redirection. No certificate or hosts-file changes were required.

Live checks verified HTTPS 200 and HTTP 301 on both loopback and the management address, exact response bytes for all 128 build files, correct JS/CSS/JSON content types, three missing/private-path 404s, and error-free menu-to-map browser navigation. All nine preexisting enabled configurations retained their hashes; all nine sibling homepages retained HTTP 200 and identical response bodies after the graceful reload.

`publish.sh` now targets that ML01a serving folder. Rebuild/stage with `cd game && npm run prepare:public`; publish from the repository root with `./publish.sh`. The copied dependency issue is fixed; `npm install` is needed on a fresh clone until a tracked lockfile exists.

This site exposes the current placeholder shell. The completed 21-card gallery is DEV-only and deliberately absent from the production bundle. A deployed preview is not a claim of a playable complete game.

## Asset-library conclusion

See [the detailed asset assessment](2026-11-07-asset-review.md). The review enumerated all 432 top-level ZIPs, checked archive contents including misleading names and nested bundles, and found eight exact duplicate pairs. Following Don's emphasis and a direct product/source comparison, the primary candidates are Deck Manager for the preferred Alchemy card presentation and collection browsing, Card Forge for card-production/review workflows, Card Battle Foundry for substantial combat-interface adoption, and Card Actions UI 90 for event-bound audio. Card Motion & Magic FX is applicable to the chosen card layout. Party/target HUDs, combat/status cues, reward layouts and map assets support those core choices. Evaluate the amount of reusable implementation directly, with explicit adapters to Holdfast state and data.

Don clarified the adoption approach after the initial assessment: adopt and adapt; purchased source does not have to enter the public repository. The library can remain separate, with selected components adapted and incorporated into the game under their end-product terms. Raw-source redistribution restrictions are a packaging consideration and do not disqualify these candidates.

Card Battle Foundry and the deck manager are real DOM applications with useful reusable pieces. Their different combat/state models affect adaptation effort, while their raw-product publication restrictions affect source storage and distribution. Assess those separately. Other packages use Godot or Canvas, which also affects the integration approach. No purchased source or raw library has been copied into the repository during this review.

# Holdfast pickup: independent development assessment

Date: 2026-11-07 (local). Read-only review. The specialist code inspection was read-only. The coordinating agent restored hosting and ran the checks recorded below. Gameplay code is unchanged. This is a specialist contribution to GPT's assessment, not the Don/Claude/GPT triad review or an approval to execute.

## Assessment

Worth resuming: the shared data, Python engine, browser-safe TypeScript port, seeded RNG, pure calculation layer, state-machine structure, vendored DOM components, and developed card presentation are useful foundations. The current browser application is a presentation shell, not an end-to-end playable campaign. Before implementing the parked combat/flow specs, reconcile the mechanics and stepper defects below. In particular, the existing balance numbers measure an engine whose energy spending does not match its stated budget.

The latest card-amendment worklog records A1.7 complete but operator Q1–Q6 sign-off still pending. The card factory API is deliberately frozen. Don's follow-up identifies Deck Manager's Alchemy collection cards as the preferred visual reference; assess a revised presentation behind that API and update the applicable visual specification/baselines when approved. Source: `/opt/agents/repos/work-logs/2026-08-10-holdfast-worklog-06-card-system-rewrite.md`, Amendment 1 and Handoff; `/opt/agents/repos/holdfast-roguelite-deckbuilder/game/src/ui/cards/contract.ts:6`.

## Confirmed findings

### 1. P1 — Energy cost and energy budget use different units, in both engines

GDD calls Energy the per-turn action budget and sole economic bottleneck (`docs/game-design-document.md:63`), states all stats use scaled integers (`:93`), and defines ordinary card costs such as 2 (`:321`). The actual Vanguard Sentinel has Energy 3000, representing 3 (`data/entities/example-characters.json:10`); Arcane Strike's cost remains 2 after loading because the loader scales only effect values (`game/src/sim/loader.ts:27`). Turn start refreshes current_energy from the scaled Energy stat (`game/src/sim/turnOrder.ts:75`). CombatStepper's affordability and deduction compare/subtract the raw cost without conversion (`game/src/sim/combatStepper.ts:163`, `:275`). The Python authoritative implementation does the same (`simulation/engine/turn_order.py:120`, `simulation/engine/encounters.py:87`).

Public-API probe: load real game data; create a CombatStepper with the real 3-energy Vanguard and a durable test enemy; call advance(), selectCard(0), selectTarget(enemy) three times. Three real 2-energy Arcane Strikes all play during the same turn:

```
{"displayBudget":3,"cardCost":2,"plays":3,"beforeRaw":3000,"afterRaw":2994,"status":"PLAYER_SELECT_CARD"}
```

Separate Python probe with the real loaded Vanguard and Arcane Strike:

```
{"before":3000,"display_budget":3.0,"card_cost":2,"after":2998}
```

Impact: ordinary hands are gated by available cards rather than the advertised small energy budget. Existing cross-language parity does not catch a defect shared by both languages. Fixing this requires an explicit unit convention, regression cases using loaded game data, and reassessing campaign balance afterward. Do not merely change the UI to hide it.

### 2. P1 — The normal browser campaign crashes after world-card acceptance

The loader passes world_deck through without normalizing modifiers (`game/src/sim/loader.ts:69`). Nineteen of the forty world-card modifiers lack tags. Accepting cards stores them unchanged (`game/src/sim/campaignStepper.ts:162`); CombatStepper clones modifiers with `[...modifier.tags]` (`game/src/sim/combatStepper.ts:58`).

Probe: CampaignStepper(12345, actual data), repeatedly call the exact defaultAdvance used by the UI. The thirteenth advancing action fails after one conquered region and six accepted world modifiers:

```
{"actions":13,"phase":"ENCOUNTER_TRANSITION","conquered":1,"activeWorldModifiers":6,"error":"TypeError: modifier.tags is not iterable"}
```

Impact: even the placeholder campaign cannot naturally complete. This is already acknowledged in `game/tests/README.md`; the present stack location is cloneEntity, not that README's older specialHandlers location.

### 3. P1 — Advancing encounters heals wounded characters and resurrects casualties

`CampaignStepper.completeEncounter` reads playerWon but ignores result.survivors and the final combat state, clears combat, and prepares the next encounter (`game/src/sim/campaignStepper.ts:115`). selectedParty() reconstructs the entire selected roster from original character stats (`:244`), and prepareEncounter() uses it afresh (`:265`). The batch campaign engine instead carries its living final_state into subsequent encounters (`game/src/sim/campaign.ts:186`).

Narrow state-transition probe: seed42 first-region combat; restore a controlled valid combat snapshot with Thorn wounded to 1000 HP and Vyn dead at 0; complete with only Thorn listed as survivor. Next combat has both alive at their original HP:

```
completed: thorn_shade hp1000 alive; vyn_channeler hp0 dead
completion.survivors: [thorn_shade]
next encounter: thorn_shade hp146000 alive; vyn_channeler hp103000 alive
```

This is a state-injection regression probe, not a claim that a complete scripted battle produced that exact casualty pattern. It directly establishes the completion boundary loses attrition, the central campaign mechanic.

### 4. P2 — Save/restore silently loses acquired card upgrades

Serialization writes only local card IDs (`game/src/sim/campaignStepper.ts:195`). Restore initializes localCards from unupgraded gameData and never reapplies card_upgrades_applied (`:212`).

Probe: normally drive seed42 to its first upgrade phase, choose Arcane Strike 1A, serialize/restore through JSON. Before: tier1, damage plus Defense shred. After: tier0, damage only. The recorded `card_upgrades_applied` still says 1A, and before/after toJSON equality is true.

Impact: restoration changes subsequent gameplay while the current save-equality assertion can still pass. saveLoad.ts helpers currently have no callers in the browser source, so this is a latent persisted-game defect rather than a presently exposed Continue-button failure.

## What the current green checks establish

- The UI's normal choices are placeholders: first region/party, automatic encounter win, first upgrade/recruit, accept world cards (`game/src/ui/flow.ts:43`, especially `:57`). No real combat screen exists yet. Cards are exercised through the DEV-only gallery (`game/src/ui/router.ts:131` onward).
- The screen walk explicitly stops before later-region world-modifier failure (`game/tests/capture.py:311` through `:325`). Game-over is reached with a separate forced-defeat hook (`:385`). These are good presentation checks; they do not prove a playable campaign.
- CampaignStepper has one test: it reports automatic encounter success and checks JSON equality (`game/src/sim/__tests__/campaignStepper.test.ts:6`). CombatStepper has three narrow tests. Neither covers attrition, gameplay-equivalent restore after upgrades, or a complete campaign.
- Parity tests validate RNG, stats, one restricted combat and one aggressive seed42 batch campaign (`game/src/sim/__tests__/parity.test.ts:13`). They do not compare the interactive CampaignStepper's full trace to Python. I regenerated the seed42 Python summary in memory and compared it with the committed fixture: no differences. The fixture is current; its coverage is limited.
- An existing Python energy-deduction test manually supplies current_energy=5 with cost2 (`simulation/tests/test_encounters.py:73`), bypassing the loaded scaled energy and thereby missing finding1.
- The card gallery and frozen-contract tests use raw display-scale JSON. The future combat UI will receive scaled simulation cards; specs need an explicit conversion boundary so FLAT values render as15 instead of15000 (`game/src/ui/cards/holdfastCard.ts:16`, `:51`; `game/src/sim/loader.ts:37`). This is a downstream integration requirement, not a currently rendered gameplay failure.

## Bounded resume proposal for triad discussion

1. Retain the card API and useful behavior while reviewing the preferred Deck Manager Alchemy presentation with real Holdfast cards. Reconcile that direction with the pending Q1–Q6 review and supersede visual requirements where appropriate.
2. Author a bounded mechanics/stepper repair scope before spec04: energy units in both engines; loader normalization; encounter attrition; behaviorally exact upgrade save/restore; regression tests from loaded data.
3. Add a genuine seeded campaign/stepper parity gate that crosses world acceptance and later combat, and remeasure balance after correcting energy. The old 40–55% numbers remain historical evidence for the old semantics.
4. Refresh parked spec04 and spec05 preconditions, then implement combat and flow screens. Their current prohibition on simulation edits is incompatible with repairing these confirmed defects inside those presentation-only tasks.
5. Finish real save/load UI and a complete browser run without forced outcomes; use visual baselines alongside, not as a substitute for, gameplay assertions.

Also reconcile source-visible spec05 gaps while planning: RESEARCH_PHASE exists in the enum but is never assigned by a normal transition; world candidates are WorldCard objects rather than the Card input accepted by the frozen renderer. Avoid discovering these contract decisions midway through UI implementation.

The triad flow is recorded at `/opt/agents/repos/cluster-coordination-office/decisions/0009-triad-review-flow.md`: one peer originates, the other reviews, discuss with Don, make reasonable edits, return structural issues to discussion. No external reviewer was contacted.

## Probe artifacts

- `2026-11-07-review-probes.ts`: narrow read-only reproduction source; creates in-memory controlled game states only.
- From the repository root, bundle the probe with the installed frontend tool: `game/node_modules/.bin/esbuild docs/2026-11-07-review-probes.ts --bundle --platform=node --format=esm --outfile=/tmp/holdfast-review-probes.mjs`, then run `node /tmp/holdfast-review-probes.mjs`.
- No mechanics, fixtures, balance data or purchased assets were modified by the probes.
