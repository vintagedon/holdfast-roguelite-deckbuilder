---
title: "Holdfast application, asset and specification review"
description: "Reproductions, decisions and proposed acceptance changes for the December v0.2 drafts"
author: "Codex"
date: "2026-12-12"
version: "1.0"
status: "Review"
tags:
  - type: report
  - domain: [game-design, simulation, frontend]
  - status: under-review
---

# Holdfast review for Don and Claude

**Keep the DOM frontend, the production bundle and Claude's split of 08. Revise 07 before using it to establish a new balance baseline.** The most consequential finding is in the simulation. On the first 50 seeds across three strategies, 26.5% of observed plays supplied an invalid recipient list to a single-target effect. The browser also plays a different opening hand from both batch engines.

This is the GPT review of the December 12 v0.2 drafts. Holdfast remains paused behind Within Parameters. The proposals below need discussion. No implementation, visual approval, shared spec edits or publication follow from this review.

| Draft | Recommendation | What would make it ready |
|---|---|---|
| [07, mechanics repair](/opt/agents/repos/spec/2026-12-08-holdfast-spec-07-mechanics-repair.md) | Revise scope | Cover all actors, choose hand and carry rules, separate engine parity from balance measurement. |
| [08a, bundle cards and motion](/opt/agents/repos/spec/2026-12-08-holdfast-spec-08a-bundle-cards-motion.md) | Keep independent of 07 | Resolve private restore and test ownership. Prove a real five-card hand before finishing the art set or regenerating effects. |
| [08b, combat integration](/opt/agents/repos/spec/2026-12-08-holdfast-spec-08b-combat-ui-integration.md) | Keep after both | Correct the kit path. Require a reachable first fight and a verified handoff in a build containing both prerequisites. |

## What works today

The Python simulation runs six-region campaigns. Shared JSON, the seeded generator, fixed-point stat resolver, charge time scheduler, test fixtures and card factory are valuable foundations. The browser has a working router, skin, data loader, partial steppers and a development gallery. Its normal path still chooses defaults and asserts encounter wins in [flow.ts](../game/src/ui/flow.ts#L43). The campaign cannot be played through the browser yet.

| Fresh check on ML01a | Result |
|---|---|
| Repository | `codex/ml01a-pickup` at `eab4d1f`, five commits ahead and zero behind `main`. Local and remote main matched `99e6478`. No same-name remote pickup branch at review. Direction notes in AGENTS and the December 8 review were already uncommitted. |
| Tests and build | 367 Python tests passed with one Pydantic serialization warning. 103 frontend tests passed in 22 files. TypeScript, Vite build and the six-screen production check passed. |
| Images | All eight development captures matched baseline dimensions and decoded RGBA exactly. All eight PNG encodings differed. Compared in memory, preserving the originals. The stock [capture function](../game/tests/capture.py#L275) writes the screenshot before checking its hash, even in check mode. |
| [ML01a preview](https://holdfast.donfather.site/) | The nginx site already serves the app. All 128 files matched the local build. The site and Vite preview both crash after the current acceptance walk ends. |
| Development gallery | 21 cards, selection and keyboard inspection worked. The current +2 exemplar changes the label and tier only. The inspect control is clipped to 1 px until keyboard focus. A pointer click timed out. Disabled GameUI cards also block pointer input. |

**Reproduce the crash** by starting the default seed 12345, using the first choices, accepting all three world cards, deploying to region two and pressing Resolve Encounter. The 14th click including Begin Campaign throws `modifier.tags is not iterable` in the unminified probe. [The loader](../game/src/sim/loader.ts#L62) passes world modifiers through unchanged and [combat cloning](../game/src/sim/combatStepper.ts#L54) spreads their tags. Nineteen of 40 omit tags. The [November probes](2026-11-07-review-probes.ts) also still reproduce cost 2 spending only 2 of 3,000 raw energy, a dead teammate returning alongside a fully healed survivor, and a saved Arcane Strike 1A reverting to base despite equal serialized snapshots.

**Two false passes in browser acceptance** deserve an owner before 07 and 08a diverge.

1. The panel texture actually requested is `/vendor/gameui/components/panels/dark-fantasy-assets/panel-bg.webp`. Nginx returns 404 and Vite returns 200 with HTML. The harness checks the correct file under `themes/` separately. Override the [relative theme URL](../game/vendor/gameui/themes/dark-fantasy.css#L126) in app-owned CSS, check actual request types and decoding, and review the resulting pixel changes. No nginx change is needed.
2. [main.ts](../game/src/main.ts#L35) exposes `window.__holdfast.showGameOver()` in production. It calls the fabricated defeat path. Move all forced screen fixtures to a private test entry. Give 07 ownership of honest campaign progression checks and 08a ownership of isolated card captures and the pixel comparator. A shared harness change must work regardless of which lands first. A production build with no gallery cannot by itself prove the new cards render.

## 07 needs a stronger rules baseline

### 1. Validate all actions before spending energy

I observed the arguments to Python's [play_card](../simulation/engine/encounters.py#L74) and passed them unchanged to the original function. Each play counted once if an ALLY_SINGLE or ENEMY_SINGLE effect received a list of the wrong length or side relative to its caster. SELF and automatic group recipients were excluded. Repeating with freshly loaded data per campaign gave identical counts.

| Strategy, seeds 1 to 50 | All plays | Invalid player plays | Invalid enemy plays | Total invalid |
|---|---:|---:|---:|---:|
| Aggressive | 9,644 | 2,893 | 727 | 3,620 |
| Defensive | 6,313 | 79 | 484 | 563 |
| Balanced | 9,037 | 1,922 | 527 | 2,449 |
| **Total** | **24,994** | **4,894** | **1,738** | **6,632** |

[AggressiveAI](../simulation/agents/heuristics.py#L183) can send a buff or heal to the enemy. [BalancedAI](../simulation/agents/heuristics.py#L419) sees the self-heal on Drain Life and can aim the attack at an ally. A mixed single-target and area attack can apply its direct hit to every enemy. [The interactive stepper](../game/src/sim/combatStepper.ts#L177) accepted Arcane Strike on its caster and Phalanx on an enemy. A UI highlight cannot correct these simulation results.

Extend M0/M4 to validate the action in Python, TypeScript batch and the stepper for players and enemies. Let AI score legal choices. Resolve each effect against its own recipients. Reject bad input before any mutation, and ensure an AI cannot endlessly retry a rejected play. Count invalid proposals and resolutions in the rerun. Require zero illegal resolutions. This correction can preserve strategy preferences.

**One pointer pick is enough.** I reconstructed all 111 variants from the 15 base cards, six hazards and 90 upgrade nodes with their prerequisites. None requires independent ally and enemy picks or uses GLOBAL. Ten combine a single enemy and all enemies. Two Stone Wall variants combine one ally, all allies and all enemies. Highlight the chosen ally and show the secondary recipients separately. A new two-pick card should fail the data test.

### 2. Separate matching rules from matching AI

I compared the seven fields in the existing [seed 42 campaign test](../game/src/sim/__tests__/parity.test.ts#L56) for both batch runners across the same 150 seed/strategy pairs. **134 matched all seven fields, 15 differed on total turns and one changed winner.** This screen for divergence runs each AI normally. Matching summaries can hide different actions.

| Reproduction | First observed difference | Acceptance change |
|---|---|---|
| Balanced seed 15 | Encounter 3, play 36, turn 8. Defensive enemy `mage_plains_6457` uses Stone Wall on itself in Python and Frost Bolt on Kaelen for 35 in TypeScript. Python wins in 93 turns. TypeScript loses after five regions in 82. | Keep M5's identical action transcript. Add a separate AI decision test. Python calls [role-aware AI](../simulation/agents/enemy_ai_v2.py#L70) while [TS batch](../game/src/sim/encounters.ts#L102) and [stepper](../game/src/sim/combatStepper.ts#L263) use simpler selectors. |
| Seed 42, Vanguard Sentinel with the 15 base cards in loader order against Scavenger Patrol | Both batches deal and discard five before the first action. They start play with two Shield Bashes, Adrenaline, Cleanse and Phalanx. The stepper plays the first five, beginning with Frost Bolt. | Adopt one shuffle per actor at combat setup and draw once at the actor's first turn. Specify discard timing, reshuffle and RNG state. Update both [Python](../simulation/engine/encounters.py#L242) and [TS](../game/src/sim/encounters.ts#L141) batch fixtures deliberately. |
| Hand A, B, A with the third card chosen | The stepper leaves B, A. [discardCard](../game/src/sim/turnOrder.ts#L115) removes the first matching ID. | Consume the selected slot. Require a revision for UI commits, verify actor and encounter identity, and reject repeated play, end-turn and completion. |

The [GDD hand section](game-design-document.md#the-hand) still describes a fixed hand and round redeal. M3b introduced seeded draw piles per actor. I recommend keeping the latter, plus the current two starters. Record those decisions alongside the current Deep Focus and Shield Bash values before using GDD examples as test expectations.

Keep M-D4's atomic command and cloned previews. Require the UI to supply the revision it captured at gesture start. Check that a rejection leaves state, RNG and the next legal action intact. Define the action and event sequence for end-turn, death and timeout as carefully as for card play. Today [endTurn](../game/src/sim/combatStepper.ts#L193) can discard and advance without checking the phase, and a second advance can skip a pending player. Do not let playback, pause, or cancellation move the simulation. Report projected CT from the engine without peeking at hidden cards.

### 3. Define what a modifier does

Keep M-D1. Costs remain in display units. Convert once for affordability and payment, preserve scoring and display units, and test the 1,999/2,000 boundary. Limit the scan to spending and affordability code, alongside behavior tests that catch aliases. Explicitly distinguish printed cost, effective cost and energy paid. A correct subtraction alone leaves several errors intact.

| Controlled evidence | Decision or regression needed |
|---|---|
| Deep Focus on 3 energy leaves 2,999 raw and raises base energy to 4,000 in both engines. | Apply instant energy to the current pool. After paying 1 and gaining 1, expect 3 now and a normal refresh next turn. |
| Immolate on 60 HP yields 56 immediately, then 56, 56, 60. [Turn start](../simulation/engine/turn_order.py#L87) expires modifiers without applying periodic HP changes. | Define tick timing, number of ticks, mitigation, healing and death. Keep tick and death events even when [advance](../game/src/sim/combatStepper.ts#L134) skips a dead actor. |
| A wounded Vanguard at 122 of 140 reads as 100% to [AI](../simulation/agents/heuristics.py#L73). Cleanse raises a full Vanguard to 150 and has no purge effect in JSON. | Separate maximum and current HP for AI, display and saves. Decide the overheal and cleanse rules before promising either on a card. |
| Glass Cannon gives the same Vanguard −859 effective HP and death at first turn start. Overclocked gives 0, 3, 3 energy on successive turns. | Test the described effects, including the 1 HP rule and second-turn suppression. Decide whether turns count per actor or across the entire encounter. |
| Fifteen of 20 world cards contain tagged effects. Blood Magic and Echo Chamber currently change ordinary stats. Fog of War's enemy Power penalty lands on the party. | Inventory all 20 by real behavior. Wire the three existing special handlers into both runtimes, define event triggers and recipient sides, and flag unsupported rules. Loading every card without throwing only tests shape. |

The [world deck](../data/campaign/world-deck.json) encodes some behaviors with placeholder values. [Character creation](../simulation/campaign/runner.py#L62) currently puts the entire active world list on each hero. Some rules need explicit decisions or content changes outside 07's current no-data-change scope. Keep tuning separate from making advertised effects work.

| World cards | What to prove in the effect table |
|---|---|
| Forced March, Rations Cut, Reckless Assault, Heavy Armor | Apply ordinary flat and percentage terms once, to the correct side, with the stated caps. |
| Fog of War, Overclocked, Temporal Shift, Pacifism Protocol | Check the first three turns, including blind, attack restrictions, delayed effects and energy refresh. |
| Blood Magic, Vampiric Contract, Leyline Tap, Barricaded, Echo Chamber | Check actual play, kill and turn triggers, cost changes, repeated effects and decay. |
| Scavenger's Greed, Cursed Relic | Check rewards, draft timing and enemy modifiers independently of hero stats. |
| Tunnel Vision, Martyrdom, Unstable Mutagen | Check recipient selection, elite and minion identity, and reproducible random choices across restore. |
| Glass Cannon, Hyper-Metabolism | Check HP override, maximum HP and status duration changes. |

### 4. Decide what crosses an encounter boundary

M-D2 asks for Python behavior and a single application of persistent effects. Today these conflict. The [runner](../simulation/campaign/runner.py#L288) reuses survivors with active modifiers and CT, then [combat](../simulation/engine/encounters.py#L223) and [hazard resolution](../simulation/engine/encounters.py#L361) add region effects again. Generated region effects stack. The browser rebuilds the party from the roster instead.

| Boundary | Proposed rule for review |
|---|---|
| Region entry | Take a snapshot of unique participants. Apply passives, outpost, region and active world effects once per eligible recipient. Keep source identities so refresh and re-entry cannot duplicate them. |
| Within a region | Carry wounds, loss of party members and explicitly region-long effects. Preserve event rewards or costs for their stated duration. Reset combat CT, hand, piles, energy and combat-only statuses at a new fight. The CT and status reset changes Python behavior and needs a decision. |
| Region exit | Preserve existing roster availability across regions. Credit original participants once. Use deployed headcount for upgrade count, as in the [GDD](game-design-document.md#the-macro-loop). Test an undersized party and a casualty. |
| Save and restore | Keep M-D3's explicit version rejection. Persist effective cards or validated branch history, scoped modifiers, party, enemy IDs, RNG, remaining world deck, pending choices and action revision. Continue after restore and compare next events and outcomes. |

**Hazards and events need an explicit contract.** In six generated regions per seed for seeds 1 to 100, 348 approaches were hazards and 252 were events. Of the hazards, 283 had no HP FLAT_SUB effect, the only hazard operation the resolver applies. In 230 hazard encounters the region also had an enemy-only effect that the hazard path applies to heroes. These groups overlap. The six named hazard cards are separate from the generator's random modifier arrays. Rendering them in a gallery proves no gameplay coverage. A controlled event HP cost of 15 on a 1 HP actor left it alive at −14. Specify event recipients, lethal costs, hazard duration and which effects carry forward. Record the decision on mitigation play separately.

**Guard campaign commands and identities.** A fresh seed 42 stepper accepted `selectUpgrade("arcane_strike_01", "3B_from_2B")` before any conquest and entered draft. [CampaignStepper](../game/src/sim/campaignStepper.ts#L134) allows one upgrade, samples every world offer from the full deck and seeds combat with campaign seed plus encounter index. The batches award by capacity, remove drawn world cards and share a campaign RNG stream. The stepper also ends before the final reward sequence. Pin phase order, prerequisites, exclusions, reward count, remaining deck, RNG ownership and the final victory boundary in M2/M3/M5. A hand-picked transcript alone can bypass all these differences.

The first 5,000 TypeScript campaign initializations yielded two pairs of identical starter IDs. With seed 2244, selecting only `rael_sentinel` puts two different Raels in combat. Seed 3126 repeats this with `vyn_blade`. Both were checked through the current placeholder route. Name-based region IDs also collided in seven of 500 Python maps. Seed 105 loses difficulty 3 to difficulty 5 in the `forgotten_plains` dictionary entry. Use stable instance IDs from generation slots in both engines, independent of display names and without consuming additional random draws.

### 5. Give the new measurement a clear meaning

I recommend two decisions within the repair work. First agree legal actions, turn order, draw, carry, save and the three-way trace. Then agree the effect support table and run the 15,000 campaigns once those rules are meaningful. If the second part deserves its own milestone, let 08b depend on the tested combat and campaign interfaces and keep the balance conclusion pending. The current drafts tie 08b to all of M5, so this change requires agreement.

Keep the old reports unchanged. In addition to seed, code and input hashes, record illegal plays, timeouts, unsupported effects and actual upgrade histories. The [runner](../simulation/campaign/runner.py#L421) overwrites earlier choices for the same card in its summary. [Collectors](../simulation/analysis/collectors.py#L204) therefore see the last branch per card and campaign. Include a cross-check against ordered choices. Do not tune toward the old rates.

Two follow-ups belong in later design work. In 2,500 generated starter candidates, all passives were HP (1,408) or Speed (1,092). The [generator](../simulation/generation/characters.py#L135) picks the largest raw stat and those two stats always exceed the other three under the current bounds. Also, outpost data loads and active bonuses can be applied, but I found no acquisition path in either campaign loop. Revisit variety and progression with the parked flow work.

## 08a and the asset library

The December 11 [library intake](/opt/agents/reference-files/game-assets/index/2026-12-11-intake-review.md) organized 60 ZIPs. The current default-version search returned 43 reviewed components and 1,093 candidate rows, including alternatives and nested packs. I searched the index, checked relevant archive members and verified all four distinct archive hashes pinned in 08a and 08b. I exercised the hosted browser demos separately. This was a targeted review of the catalog, without executing raw vendor projects or qualifying every candidate.

### The first visual proof

I measured the first Alchemy tile in [Deck Manager](https://game.lan/demos/web-fantasy-card-collection-deck-manager/) after selecting Alchemy and filtering the collection to that set.

| Viewport width | Card width × height | Art height |
|---:|---:|---:|
| 1,600 | 220 × 318 | 143 |
| 1,280 | 199 × 303 | 129 |
| 768 | 198 × 303 | 128 |
| 390 | 173 × 291 | 111 |

These are reference measurements in CSS pixels. **The reference changes aspect ratio.** Begin with the 199 × 303 and 220 × 318 desktop examples. Preserve the teal illustration, gold marks, cream text area, cost and title hierarchy. Put target and duration in the space reclaimed from quantity controls. At narrow widths, use a scrollable hand and an enlarged inspection view. Test in the actual available height alongside a representative target field. The existing 390 × 844 menu puts Begin Campaign at y=780 below a large status area. A combat screen needs its own layout.

Build one sample hand early in U1. Use Arcane Strike, Phalanx, Drain Life, Stone Wall 3A and a fully upgraded Frost Bolt. Show a duplicate and an unaffordable card in a second state. Verify the name, cost, who is affected and the most important result at rest. Make the full sequence reachable by pointer, touch and keyboard, including on disabled cards. Use actual effects from each branch in the [gallery](../game/src/ui/screens/card-gallery.ts#L105). Both final branches of Shield Bash, Frost Bolt and Drain Life have five effects. Use the existing card contract, and compare the display-scale gallery against 07's adapter when integrating. Keep U-Q1 through U-Q3 for Don's review.

### Which assets earn their place

| Source | Use and limit |
|---|---|
| HTML5 Card Game Production Bundle 1.0.0 | Keep all three roles. Adapt Manager's DOM, art and inspection. Use Card Forge for proof sheets and data review. Use Battle Foundry for the battle arrangement, pile browsing, journal and result presentation. Holdfast owns the rules. |
| Manager and Foundry SVGs | The 48 illustration files are 24 byte-unique subjects, split into 12 Alchemy and 12 dark fantasy. Amber Tonic, Quicksilver Vial and Phoenix Essence are plausible starting points for Heal Potion, Acid Flask and Immolate. Budget new subjects and palette work. Repeated gradient IDs such as `ground` and `metal` need isolation via image elements or per-instance prefixes when inlined. |
| Gilded Grove Alchemy Card Pack | A useful secondary donor with eight art subjects and 16 icons. Try the Emberglass Vial and storm or guard motifs where Manager lacks a clear subject. Its ZIP uses backslashes in member names. Record the exact paths, normalize only for controlled staging and keep the chosen Manager frame. |
| Motion & Magic 1.0.1 and Card Actions UI 90 | [The FX preview](https://game.lan/demos/web-card-motion-magic-fx-preview/) returned 18 PNG responses across two themes and nine clips without errors. Parameterize the pack generator after hand geometry is settled. Test rim corners at every supported ratio or use stretchable edges. Pin the generator dependencies and selected Alchemy output. Audition audio groups 01 draw, 19 select, 06 play and 28 discard. Keep sound and motion independent of game state. |
| Benny, Recard, Combat Feedback 2.1.5 | Keep Benny's hand and aim states, translate its curve to an SVG overlay, and use Recard only for useful DOM input behavior. Keep the cancellation and stale-preview corrections in the [December 8 review](2026-12-08-deckbuilder-ui-review.md). Use feedback events for actual changes. |
| Party & Target HUD 1.1.1, Accessible Combat Feedback, Status Effect Clarity, ATB and Battle Forecast | Use selected party rows, pattern and label cues, status turn counts and forecast layout if needed. Use the engine for predicted results and CT order. A projected order cannot establish the enemy's next choice. |
| Later flow work | WAYTHREAD and the new Ink Hex Map Kit are map references. DRAFTWELL can inform draft presentation. The HTML5 RPG UI Systems and Controls & Onboarding bundles include reward and save/settings components. Leave progression, save schema and legal upgrades in Holdfast. |

I played Blackthorn Ward in the [Foundry demo](https://game.lan/demos/web-card-battle-foundry-combat-ai/). The hand went from five cards to four, energy from three to two and block rose by eight. It resolves a click immediately. Reuse the composition and replace that action binding. The hosted copy returned 404 for `oathbreakers-blade.svg`, which is present in the owned ZIP. Use the pinned inputs for staging. The [utility shelf](https://utilities.game.lan/tools/) has HUD Layout Composer, Game UI Scaling Tester, Pixel UI Stress Lab and Sprite Feel Lab. Card Forge is available locally in the bundle. I see no reason to buy another template or migrate engines for this work.

### Restore and delivery

U0 names a private derivative repository. A GitHub metadata read returned 404 for this account, which cannot distinguish missing access from an absent repository. Confirm who can create or supply the pinned commit, who can write later revisions and how a fresh build reads it. A public branch push alone cannot produce that private commit. Keep raw sources and restricted derivatives private, preserve notices and use a separate review surface for any non-shareable captures.

Track the frontend lockfile. Stage derived assets after [prepare-public.mjs](../game/scripts/prepare-public.mjs#L43) clears the assets directory. Verify repeated preparation and a clean checkout with access to the declared inputs. Run both an isolated built card review and a production check for absent test hooks. A missed archive or file hash should identify the exact missing input.

## 08b needs a way into combat

The current [encounter generator](../game/src/sim/generation/encounters.ts) always starts with a hazard or event. The settlement can also be an event. Seed 12345 starts with **hazard → event → combat**. Once M2 removes the auto-win path, a passive placeholder in U4 would prevent the first real fight.

Give U4 a minimal route from Begin Campaign through a real hazard result and an explicit event choice, using 07's resolver. Carry the resulting party into the fight, play to a genuine outcome once and show the next phase. Leave the complete map, research, recruitment and save UI in 05. Keep the controlled three-versus-two fixture in a separate test entry. Verify the production path with its actual starting party, including a seed with two successive events. Keep drag, click, keyboard, touch, cancellation, reduced motion and stale-command coverage, then ask Don to judge U-Q4 and U-Q5.

**Update the Benny pin location in 08b.** Relative to the library root, use `collections/systems/godot/deckbuilder-kit-godot-full.zip`. The old staging path is gone. The [relocation ledger](/opt/agents/reference-files/game-assets/index/intake-relocations.json) and current file match the existing SHA-256 beginning `6d31a0380470`. No replacement download is needed.

## Recommended order for discussion

1. Describe the pickup accurately. It includes [publish.sh](../publish.sh#L8) changing the target to the ML01a web root, alongside docs and probes. Review it as a pickup and publisher change or split the path change if a strictly documentation-only PR is desired. Keep the proposed separate base, one pull request per dispatched spec and Don's merge authority.
2. Agree the hand, carry, identity, reward and effect decisions in 07. Keep the scope of supported game rules explicit before remeasuring balance.
3. Let 08a progress independently once its private inputs and shared browser checks have owners. Use the actual-size hand to judge the card direction early.
4. Base 08b on a revision that contains both the accepted card work and the required 07 implementation. A local API description cannot supply absent code. Keep 05 parked until a real fight and handoff work.

### Reproduction notes

Use `/opt/agents/venv/bin/python -m pytest simulation/tests/ -v` at the repository root. In `game/` run `npm test`, `npm run prepare:public` and `/opt/agents/venv/bin/python tests/capture.py --build`. Preserve the original PNGs by comparing screenshots in memory or in a disposable output directory. The [pickup review](2026-11-07-pickup-review.md) documents the earlier probes. Additional scripts, per-strategy counts, comparative traces, screenshots and response logs are in the ignored ML01a folder `local/astra-review-2026-12-12/`. The 150-run comparison is diagnostic. No post-repair balance run, new visual acceptance or third-party asset integration was attempted.
