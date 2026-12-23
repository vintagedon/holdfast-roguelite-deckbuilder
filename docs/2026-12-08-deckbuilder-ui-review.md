---
title: "Holdfast deckbuilder interaction and asset refresh"
description: "Current local assets, playable template comparisons and GitHub interaction donors"
author: "Codex"
date: "2026-12-08"
status: "Review"
tags:
  - type: report
  - domain: frontend
  - status: under-review
---

# Holdfast: card interaction and UI review — December 8, 2026

## Recommendation

Treat the remaining presentation work as a combat interaction layer around Holdfast's existing cards and rules. The strongest complete interaction donor inspected is **Benny's free Deckbuilder Kit**, already downloaded. **Recard** supplies a useful native-DOM alternative for hand geometry and pointer/touch handling. Domutai and heyheythere provide playable benchmarks for targeting and pacing. Template Foundry supplies the preferred card appearance, party HUD, motion, feedback and audio.

Start with a small adapted combat scene before buying another full game template. Keep the current HTML/TypeScript frontend for this comparison; the Godot examples contain reusable geometry, state transitions and animation recipes that can be translated. An engine migration is a separate product decision, not required to gain those behaviors. This review does not dispatch implementation or change Holdfast's paused status.

## Evidence and current library

- Canonical library: `/opt/agents/reference-files/game-assets/`; start with `AGENTS.md`, `README.md`, `index/README.md` and the read-only `tools/asset_library.py find/compare` commands.
- Inspected catalog generation: `426b4e3e07ff55d3a281bb017db91b84cb818a29af835d1f4794298f0f7eabb0`. Search reports 43 reviewed components and 1,038 candidate rows overall; these are not unique product counts. The Template Foundry organization receipt records 421 moved ZIPs and 21 retained files. Many November paths are now historical.
- `staging-and-updates/deckbuilder-kit-godot-full.zip` is present on disk but absent from this catalog generation, including staged searches. It arrived after the indexed intake. No catalog refresh or promotion was performed.
- Static inspection read ZIP members in memory and GitHub source files. The original archives were not extracted, changed or executed. Browser checks used published demos and disposable sessions. No paid source was purchased.
- The checkout remains on `codex/ml01a-pickup`, starting this review at `09bf92f`. This is an asset/UI assessment, not a fresh comprehensive gameplay audit. The November mechanics findings remain open.

## Local free kit: substantial implementation to adapt

Exact source: `/opt/agents/reference-files/game-assets/staging-and-updates/deckbuilder-kit-godot-full.zip`, 12,631,352 bytes, SHA-256 `6d31a0380470b2094e3a913f067575b09943ad55189e064529f8c8cd59855fb3`.

The included documentation identifies **Benny/Banc d'essai Deckbuilder Kit 1.0.0**, dated October 30, with a Godot 4.5 project marker. This is distinct from the three paid products Don linked. It contains 18 deckbuilder GDScript files, demo source, 45 declared test functions, and Inventory Kit 1.2.0 including its `pro/` modules and art. Tests were inspected, not run. [Publisher and free download](https://elliottfhotmailfr.itch.io/deckbuilder-kit-godot); [public demo](https://banc-essai.site-testeurs.workers.dev/deckbuilder-kit/).

All paths in this table are members of that exact ZIP:

| Behavior | Actual source | Holdfast use |
|---|---|---|
| Fan, overlap, hover lift and neighbor spacing | `addons/deckbuilder_kit/ui/combat_view.gd:692–726` | Adapt responsive geometry and motion around `createHoldfastCard` output |
| Idle/drag/aim/busy/ended interaction states | Same file, `:729–876` | Adopt state transitions, click-to-target fallback and explicit cancellation |
| Curved targeting arrow | Same file, `:889–911` | Translate the quadratic curve, arrowhead, target snapping and feedback to an SVG overlay |
| Target and intent presentation | `ui/fighter_view.gd:189–218,249–320` | Bind to active party member, legal allies/enemies and Holdfast's CT order |
| Ordered combat events and playback | `nodes/combat.gd:171–194,231–253`; `ui/combat_view.gd:447–564` | Adapt an event presenter for Holdfast's existing `StepEvent` output |
| Pile browser | `ui/card_picker.gd:74–155`; `ui/combat_view.gd:636–640` | Reuse inspection behavior while preserving hidden draw order |

The donor needs correction during adaptation: Escape has no DRAG cancellation branch; cancel clears the selected view before resetting its target-dependent preview; mouse selection and keyboard selection disagree on affordability checks. Some playback updates read final live state rather than the event's intermediate state. These are specific source-level findings, not a claim of a fully tested kit. Its six UI tests do not exercise pointer dragging or the targeting curve.

The publisher's public browser demo was also exercised: entered the mine, hovered/dragged Strike, aimed at Living Ore, switched to Copper Crawler and released. The arrow and target emphasis followed the pointer; Copper Crawler changed 26→20 HP, energy 3→2 and the hand 5→4, with the first enemy unchanged. This confirms the demonstrated interaction. The hosted export was not byte-matched to the local ZIP and the local project was not imported/run. No page-script errors were observed in this bounded browser probe.

Its core assumes one hero and alternating rounds; target highlighting means any living enemy. Holdfast needs ally/self/all-target effects, multiple party members and continuous CT scheduling. Adopt the presentation implementation while retaining Holdfast's rules and state. Source is described as MIT in its README/license; the license has a final scope-line typo naming `skill_tree_kit`, recorded for provenance. Inventory artwork has separate end-product terms. The existing private-library approach remains suitable.

## Paid template comparison

| Product | What was checked | Assessment for Holdfast |
|---|---|---|
| [Domutai / Hollow Crown](https://domutai.itch.io/roguelike-deckbuilder-kit) | Public browser demo: start, map, battle, hover, drag arrow, highlighted target, successful play | Strong visual/interaction benchmark. The continuous curved arrow and large target outline make the action clear. Source was not inspected. |
| [heyheythere Deckbuilder Kit](https://heyheythere.itch.io/deckbuilder-kit) | Public browser demo: start, map, two-enemy battle, aim at each enemy, release to play | Strong alternate benchmark. Moving the arrow between enemies changes the corner highlights; the played card leaves the hand. Pixel styling is separable from these behaviors. Source was not inspected. |
| [MrLeonn / Cindervault](https://mrleonn.itch.io/roguelike-deckbuilder-template-godot) | Product listing only; no playable public demo or owned source located | Broad claimed feature set, but insufficient evidence to rank its interaction feel above the available free kit or tested demos. |

Observed listing prices on December 8: Domutai $14.99 list / $11.24 sale; heyheythere $7.99; Cindervault $2.25. These are dated observations, not purchase recommendations or guaranteed future prices.

In the Domutai probe, Strike reduced the enemy from 26 to 20 HP and energy from 3 to 2. In heyheythere, Swing reduced the selected second enemy from 13 to 7 HP and energy from 3 to 2; moving aim to that enemy moved the target brackets. No page-script errors were observed during those bounded probes. These checks establish the demonstrated interaction, not full-run correctness, performance, mobile or controller quality. Escape opened Domutai's pause overlay during another drag and the subsequent release still played the card; Holdfast needs an explicit cancellation/pause contract instead of assuming a donor handles it.

## GitHub findings

### Recard: native browser hand and gestures

[Recard](https://github.com/drusifer/recard), reviewed commit `36810d8e99164b8a977384069c0faca6cc659682`, is MIT JavaScript/DOM/Web Components. Its [fan geometry](https://github.com/drusifer/recard/blob/36810d8e99164b8a977384069c0faca6cc659682/src/pileables/Stackable.js#L232-L248) uses centered rotation and quadratic vertical displacement. `src/components/FanPile.js`, `src/dragDrop.js` and `src/touchDrag.js` supply concrete mouse/touch dragging, drop feedback and cancellation handling.

This is the closest language/rendering match. Adopt focused interaction pieces; its multiplayer card-table state, networking and rules are outside Holdfast's need. No combat targeting arrow was verified. Static source inspection only; no installation or runtime qualification.

### Storm Keeper: animation and composition source

Don's [Ludo sample](https://github.com/Ludo-AI/ludo-godot-samples/tree/f0534ce9a64e9ad43a62c0494ca2e9ae8eed0802/samples/deckbuilder) is useful for layered card construction, readable rules plates, fan/hover/play timing, enemy animation and a consistent art workflow. Its current `main.gd` is an automated presentation: `_ready()` invokes `game_run()`/`show_run()`, `game_run()` supplies scripted card sequences, and `play()` moves a synthetic cursor. The inspected scripts do not provide user input handling for the apparent drag interaction. The [listing](https://ludoaigames.itch.io/storm-keeper-godot-deckbuilder) also says the battle plays itself.

Use this source for visual choreography and card composition; it does not supply the interactive targeting controller. Code is MIT; supplied art/audio are CC BY 4.0, with the font separately OFL. This is a source assessment, not a native runtime test.

### Other focused references

- [chun92/card-framework](https://github.com/chun92/card-framework/tree/a74b713863adb27a22965a8e6ed039d0c4016791): MIT, v1.4.0, Godot 4.6+. `hand.gd` and `draggable_object.gd` have focused fan, hover, holding, movement, reordering and invalid-drop-return behavior. No targeting arrow was located. A reasonable alternative hand implementation to compare with Benny/Recard.
- [db0/godot-card-game-framework](https://github.com/db0/godot-card-game-framework/tree/f3ca9afd9705ff895839253fad208360d2f45146): actual curved `TargetingArrow.gd` with hover highlighting and completion signal, but Godot 3.4-generation and AGPL-3.0. Direct source incorporation has different terms from the MIT candidates; lower-priority reference given the available alternatives.
- [DesirePathGames/Slay-The-Robot](https://github.com/DesirePathGames/Slay-The-Robot/tree/4dac5abe0d19382f8ace2cec5ed3fd77e2a0e11d): MIT/Godot 4.6, substantial framework. Its inspected hand uses click-card then click-enemy. It is more rules infrastructure than Holdfast needs for this interaction gap.

## What the refreshed Template Foundry library adds

Paths below are relative to `/opt/agents/reference-files/game-assets/`:

| Component | Current source | Role |
|---|---|---|
| Preferred Alchemy cards | `template-foundry/art-and-ui/Fantasy-Card-Collection-Deck-Manager-v1.0.0.zip` | Retain the preferred visual direction; no need to reopen the art search |
| Card Battle Foundry | `template-foundry/art-and-ui/Card-Battle-Foundry-v1.0.0.zip` | Useful DOM piles, journal, status and results code; **no fan/drag/targeting arrow** in inspected source |
| Motion & Magic FX | `template-foundry/art-and-ui/Card-Motion-Magic-FX-Pack-v1.0.1.zip` | Draw/play/discard/upgrade motion and overlays; target feedback marks a card, not an aiming arrow |
| Party & Target HUD 1.1.1 | `collections/art-and-ui/Fantasy-RPG-Party-Target-HUD-v1.1.1.zip` | Added encounter/HUD lab; core helper and two core stylesheets byte-identical to 1.0.0 |
| Combat Feedback 2.1.5 | `collections/systems/combat-feedback-pack/Combat-Feedback-Pack-v2.1.5.zip` | Useful native-DOM damage/heal popups, callout strips, hit reactions, effect caps, reduced motion and timer cleanup |
| Card Actions UI 90 | `sfx_card_actions_ui_90/` | Accepted-action audio, kept separate from simulation RNG |

The browser catalog is useful but is not a mirror of every current download. The hosted [party HUD](https://game.lan/demos/web-fantasy-rpg-party-target-hud-template-foundry/) serves **1.0.0**, although 1.1.1 is available locally. The hosted [Practice Ring](https://game.lan/demos/web-combat-feedback-the-practice-ring/) serves **2.1.5**; a tested critical hit changed HP 280→196 and created one active popup. The [Battle Foundry demo](https://game.lan/demos/web-card-battle-foundry-combat-ai/) confirmed immediate click-to-play: a guard card changed hand 5→4, energy 3→2 and block 0→8.

[Utilities](https://utilities.game.lan/tools/) currently lists eleven tools. HUD Layout Composer, Sprite Feel Lab, Game UI Scaling Tester and Pixel UI Stress Lab support layout/timing/readability work. Card Forge was not listed on this hosted shelf; its local source remains available. The tools are production aids, not the missing combat input controller.

## Proposed Holdfast proof

Build one isolated encounter with the preferred cards, three party members, two enemies, visible CT order and one hand belonging to the active character. Demonstrate attack-to-enemy, support-to-ally, self and area effects. Show hover/inspect, a curved arrow, valid/invalid targeting, return-to-hand cancellation, accepted-play motion, damage/status feedback and pile inspection. Compare Benny's interaction behavior with Recard's native-DOM implementation before choosing code to carry forward.

Preserve `createHoldfastCard`'s API. Put hand layout and targeting around it; read the active actor and effects from Holdfast. Do not call `selectCard` merely to preview a drag: it immediately resolves cards that need no target. Commit accepted actions once and let the engine emit presentation events. The current `selectTarget` only checks whether an entity is alive, while `effectTargets` returns selected single targets without ally/enemy filtering; authoritative target legality belongs in the repair scope, not only in CSS highlights.

The proof should explicitly cover cancellation while dragging, pause/focus loss, unaffordable cards, dead/wrong-side targets, switching active actors, rapid repeated input and event playback from snapshots. Preserve the earlier energy-unit, world-modifier, attrition and save/upgrade repair work. A polished hand does not resolve those gameplay defects.

The next triad discussion can choose the interaction donor and approve this bounded proof alongside the mechanics repairs. No whole-game rebuild or extra asset purchase is needed to make that choice.

## Operator direction: production bundle as the base

December 8 follow-up: Don selected the owned **HTML5 Card Game Production Bundle** as the presentation base, with **Deck Manager's Alchemy card layout and dimensions replacing Battle Foundry's existing card presentation**. Preserve the cream text area, teal/gold artwork, clear cost and title hierarchy; adapt collection-only controls into combat information. The existing Foundry ratio, current Holdfast tall frame and separate FX reference rectangle do not dictate the chosen card shape.

Rechecked the local bundle and standalone source: these are editable HTML/CSS interfaces, with 24 standalone SVG card illustrations in each of Manager and Battle Foundry. Card and hand dimensions are stylesheet rules, not a fixed engine requirement. Adapting layout, responsive sizing and hit areas is normal integration work. Extend the supplied SVG visual vocabulary with additional Holdfast subjects, consistent colors, line weights and ornament; vector format makes the art editable but still requires visual review.

Use Foundry's useful combat presentation and Manager's card composition together, with Card Forge for production/review and the reviewed Benny/Recard behaviors for hand interaction and targeting. Keep Holdfast's authoritative mechanics and frozen card API. Adapt FX to the selected composition; do not reshape preferred cards solely to fit an overlay. Demonstrate upgraded-card readability at actual hand/hover sizes during assembly. This supersedes treating Dark Fantasy Frames or its purple/pink FX palette as the mandatory base. It records direction, not implementation dispatch or final visual acceptance.

Source checked locally: `template-foundry/art-and-ui/HTML5-Card-Game-Production-Bundle-v1.0.0.zip`, plus the Manager and Foundry archives listed above. The product page could not be retrieved through the web tool in this follow-up; these observations come from the owned source. No vendor code was run or asset originals changed.

## Review verification

Documentation-only repository changes; `pytest simulation/tests/ -v` passed **367 tests** with the existing Pydantic serialization warning. No frontend code, mechanics, asset-library metadata or hosted site was changed. Captured browser evidence and a receipt are retained privately under `/opt/agents/repos/holdfast-roguelite-deckbuilder/local/asset-review-2026-12-08/`; that directory is ignored by Git. Existing November reports remain historical records.
