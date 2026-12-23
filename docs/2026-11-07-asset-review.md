---
title: "Holdfast purchased-asset assessment"
description: "Template Foundry archive inspection and prioritized Holdfast integration candidates"
author: "Codex"
date: "2026-11-07"
status: "Review"
tags:
  - type: report
  - domain: game-design
  - tech: typescript
---

# Holdfast purchased-asset review — 2026-11-07

Read-only asset inspection. No archive code was run and no purchased source/reference files were changed. Temporary catalog/readme extracts and static preview PNGs were written under `/tmp`. This is a specialist inspection, not a formal cross-model review or an integration test. Follow-up assessments incorporate Don's linked products and preferred card screenshot.

## Inventory and method

- `/opt/agents/repos/reference-files/game-assets/template-foundry/` contains **432 top-level ZIPs**, **1,468,996,273 compressed bytes** (~1.47 GB), and **60,901 non-directory ZIP entries** before nested bundles are expanded.
- Read every top-level central-directory listing. Traversed nested ZIP central directories to three nested levels: **432 nested ZIP occurrences**, many repeat products. These are occurrences, not 432 additional unique products.
- SHA-256 checked all top-level ZIPs: **8 duplicate pairs**, leaving 424 byte-distinct top-level archives. Bundles create considerably more content overlap than those exact duplicates imply.
- Inspected README, integration, license, manifest and selected source files for the shortlist. Visually inspected the party/target HUD, reward-choice contact sheet, and Explorer Map contact sheet. Browser/runtime claims remain untested by this review.
- Machine-readable working evidence: `/tmp/holdfast-asset-catalog.json`, `/tmp/holdfast-asset-readmes.json`, `/tmp/holdfast-asset-duplicates.json`.

## Holdfast constraints that determine fit

`game/README.md` establishes a full-DOM GameUI dark-fantasy frontend over the existing TypeScript simulation: no canvas game engine or UI-framework runtime. `game/src/ui/cards/README.md` and `contract.ts` freeze `createHoldfastCard(card, opts)` and its selection, affordability and inspection controls for specs 04/05. The existing 21-card renderer uses owned composition and attributed Runic Relic derivatives. The factory API is an integration boundary; it does not require retaining the current artwork, frame or internal layout. Evaluate production tooling and substantial UI reuse on their own merits; neither requires replacing the simulation.

**Operator clarification, November 7:** adopt and adapt. Purchased source can remain in the separate asset library; it need not be committed to Holdfast's public repository. Don notes that many Template Foundry products are intended for rebranding, recoding and resale as adapted products, with raw-source restrictions addressing repackaging of the original product. Assess each candidate's technical fit and adaptation cost separately from its source-distribution arrangements. A raw-source restriction does not make a product reference-only or require us to recreate useful code from scratch.

Select useful components, layouts, decorations and interaction code; adapt them to GameUI tokens and stepper events. Keep game math, RNG, state, upgrade rules and save schema owned by Holdfast. Document any external source inputs needed to reproduce the build without copying the purchased library into this repository.

## Primary adoption candidates

Don identified Card Forge, Card Battle Foundry and Card Actions UI as directly aligned with Holdfast, then supplied the Deck Manager's Alchemy screenshot as the card presentation he liked. Follow-ups checked the linked product pages and local README/source files. The shortlist now covers card presentation and browsing, production, the battle interface, audio and animation.

| Candidate | Verified capability | Proposed Holdfast use |
|---|---|---|
| [Fantasy Card Collection & Deck Manager](https://mtw1man2.itch.io/fantasy-card-collection-deck-manager) | Editable DOM card layout, 24 standalone SVG illustrations, Alchemy/dark-fantasy themes, browsing/filtering/inspection and deck-library interactions | Leading card visual reference; adopt card composition and useful browsing code, adapting text and actions to Holdfast |
| [Card Forge](https://mtw1man2.itch.io/card-forge-spreadsheet-to-card-batch-exporter) | Offline CSV/TSV import, field mapping, frame/layout controls, overflow/image/ID checks, PNG batches, atlases and printable sheets | Derive review batches from shared JSON; iterate card layouts/art and review base/upgrade variants together; produce visual catalogs and prototype decks |
| [Card Battle Foundry](https://mtw1man2.itch.io/card-battle-foundry-html5-combat-ai) | Dependency-free DOM battle interface, hand and piles, affordability states, status/health displays, log, keyboard/pointer controls and results | Adopt and adapt a substantial combat surface, connecting its presentation to Holdfast's combat/campaign state and card component |
| [Card Actions UI 90](https://undefined21.itch.io/card-actions-ui-90-sound-effects) | 30 card actions with three sound variants each, supplied in WAV and OGG | Bind a selected set to successful draw/play/select/discard/reshuffle events, with mute/volume and cosmetic variation |
| [Card Motion & Magic FX](https://mtw1man2.itch.io/card-motion-magic-fx-pack-fantasy-card-animations-vfx) | Nine motion tracks, two visual styles and 18 transparent sprite sheets for card actions and feedback | Adapt selected motion/FX to DOM cards after establishing the card layout; pair accepted events with the sound pack |

### Preferred card direction: Deck Manager's Alchemy collection

Don's supplied screenshot shows **The Card Archive**, Alchemy appearance and the Verdant collection. Names including Moonleaf Sprig, Amber Tonic, Copper Homunculus and Glasshouse Familiar match `src/catalog.js` and `assets/cards/*.svg` in `Fantasy-Card-Collection-Deck-Manager-v1.0.0.zip`. This is included editable artwork and interface code. The 24 illustrations use standalone 360×280 SVGs; the card surround, titles, descriptions and collection controls are separate HTML/CSS.

The useful visual qualities are the prominent illustrated subjects, restrained green/gold ornament, clear cost badge, serif titles, and a distinct light text area beneath the dark artwork. Holdfast's current gallery gives more space to repeated dark framing and isolated motifs. The supplied reference is a credible direction for revising that presentation. SVG remains a suitable format: these examples demonstrate a composition Don likes using the same medium.

**Recommendation:** make this the leading card reference for the next review. Adapt its layout, artwork where subjects fit, and illustration vocabulary for Holdfast's cards. Preserve the factory's selection, affordability and inspection behavior while allowing the visual implementation to change. A revised presentation should explicitly supersede the relevant spec-06 geometry/baselines when approved; past effort and passing screenshots do not establish visual acceptance.

The collection controls belong around the card in browsing screens. Combat needs a compact version with actual effect text, targeting and upgrade state. The samples mostly show short flavor text, so evaluate a damage card, a defense card and a complex upgraded card with real Holdfast text at hand size before choosing final proportions. Don's preference establishes a card reference; the whole-page palette and unrestricted deck-building rules remain design choices.

Manager's search, filters, inspection and collection grid can also support Holdfast's card archive, deck/pile inspection and upgrade browsing. Its editable deck-library code is a useful adoption candidate if that flow is wanted. Current Holdfast creates character decks from its shared card pool and `deck_copies`; the manager's owned quantities, 20-card limit and rarity-based copy limits must be adapted to the chosen campaign rules. This is adaptation work, not a reason to discard its interface.

### Production bundle: useful combined workflow

[HTML5 Card Game Production Bundle](https://mtw1man2.itch.io/html5-card-game-production-bundle-art-decks-combat) includes Forge, Deck Manager and Battle Foundry with a workflow guide. Local file comparison confirms its Battle and Manager packages repeat the standalone versions. The screenshot's SVG cards come from Manager; the bundle contains no exclusive new card renderer or premium frame collection.

Its relevance is concrete: Forge supports card production/review, Manager supplies the preferred presentation and collection tools, and Battle Foundry supplies combat interaction code. These are separate editable tools. Forge's flattened exports need an explicit handoff to the live interface; Holdfast should continue drawing changing costs and effects as live text. All three are already present in the purchased library.

### Motion & Magic FX: applicable after the card layout

Local package: `Card-Motion-Magic-FX-Pack-v1.0.1.zip`; inspected `README.md`, `data/pack.json` and `docs/WEB_INTEGRATION.md`. It covers draw, flip, play, discard, exhaust, hover, valid/invalid feedback and upgrade, with violet dark-fantasy and jade/gold alchemy styles. The alchemy effects are a plausible companion to the supplied reference.

The provided player renders to Canvas 2D, but the underlying assets are transparent PNG sheets plus position/scale/rotation/opacity/face keyframes; `CardFX.sampleMotion` samples those independently. **Feasibility assessment:** reuse the tracks and FX in a DOM animation adapter, keeping Holdfast's cards as HTML. This has not been implemented or tested. Scale/align the overlays to the chosen combat-card wrapper: their reference is 256×360, while the collection cards include additional controls. Shorten frequent actions where needed and provide reduced motion. Gameplay resolves through Holdfast; animation timing remains presentation.

Start with draw/play/discard and upgrade feedback, adding the rest when useful. Target feedback decorates a card; Holdfast still supplies selection and legal-target logic. The separate sound pack supplies audio. This is a medium adaptation task, with useful code/data to adopt rather than an engine migration.

### Card Forge: production workflow

Local package: `Card-Forge-v1.0.0.zip`; inspected `Card-Forge-v1.0.0/README.md`. Its value includes bulk content review and faster visual iteration, even when the live game retains DOM cards. Start with a one-way exporter from Holdfast's shared JSON to the tool's columns, keeping IDs, display-scale costs and generated rules text consistent. Review representative base and upgraded cards before expanding the batch. Supporting the existing SVG art and custom fonts needs an explicit adaptation: the stock tool accepts raster artwork and system fonts. Exported full-card images are useful review/prototype outputs; any live use should be chosen deliberately against dynamic selection, cost and effect presentation. No integration is implemented yet.

### Card Battle Foundry: substantial interface adoption

Local package: `Card-Battle-Foundry-v1.0.0.zip`; inspected `README.md`, `docs/INTEGRATION.md`, `src/app.js` and `src/engine.js`. The source already separates browser presentation from simulation. The app contains `makeCard`, `renderStatuses`, `renderHealth`, `renderLog`, pile/collection modals, play/end-turn handlers and result presentation. These are concrete adoption targets, not merely visual inspiration.

The adaptation work is a Holdfast state/action adapter, party and target selection, CT turn-order presentation, fixed-point display conversion, and GameUI/card-component composition. Foundry's standalone player-versus-opponent turn model does not supply those Holdfast-specific pieces. A focused prototype should establish how much of its interaction code can be retained and whether this shortens spec04. Different default rules do not disqualify its interface code. No assertion of plug-and-play compatibility or integration test is made.

### Card Actions UI: direct event mapping

Local source: `/opt/agents/repos/reference-files/game-assets/sfx_card_actions_ui_90/`. The action categories closely match Holdfast's deck operations. Map cues to accepted game events so a rejected play does not sound successful. Keep any variant selection outside gameplay RNG, preserving reproducible simulation. The package already supplies both compressed and PCM formats; this is the smallest of the three integrations.

## Supporting inventory and detailed package notes

All archive names below are under `/opt/agents/repos/reference-files/game-assets/template-foundry/` unless noted. Effort estimates concern adaptation, not a quoted implementation schedule.

### 1. Fantasy RPG Party & Target HUD — supporting party/target presentation

**Archive:** `Fantasy-RPG-Party-Target-HUD-v1.0.0.zip`

**Verified internal evidence:** `Fantasy-RPG-Party-Target-HUD-v1.0.0/README.md`, `js/fantasy-hud.js`, `css/fantasy-hud.css`, `metadata/assets.json`, `examples/layouts/trio-target.png`, `LICENSE.txt`.

- Real dependency-free DOM helpers, `FantasyHUD.createParty()` and `createTarget()`, rather than just a mockup. Source uses DOM creation, live text, ARIA progress bars and party selection events.
- Up to four party members, stack/grid/row layouts, selected/downed/unavailable states, HP/resource/shield bars, statuses with stack and duration labels, overflow details.
- 34 modular SVG designs; 136 PNG/WebP exports represent scale/format variants, not 136 designs. The visual reference is dark green/black with gold frames: close enough to dark-fantasy to adapt, though brighter and more ornate than Holdfast.
- **Use:** entity/target layout and status presentation in spec 04, retaining Holdfast data and GameUI chrome. Existing Runic symbols can replace the eight sample role glyphs.
- **Effort:** medium. Bind fixed-point values at display scale, turn-based status durations, target legality and teardown to Holdfast; map CSS to `--gui-*`; no automatic timer/gameplay behavior is supplied.
- **Packaging:** the included terms allow source/code inside end products and restrict redistribution of the reusable source product. Keep the purchased kit in the separate library and adapt its useful DOM helpers as appropriate; committing the raw kit to the public MIT repository is unnecessary. These terms are not a reason to prefer a fresh reimplementation.

### 2. Combat readability assets — targeted improvements, no alternate combat system

**Archives:** `runeblade-combat-feedback-pack.zip`, `Status-Effect-Clarity-Expansion-itch.zip`, `Accessible-Combat-Feedback-Pack-v1.0.0.zip`, `Enemy-Intent-Telegraph-UI-System-itch.zip`, `Target-Marker-Enemy-Priority-UI-Pack-itch.zip`.

**Verified evidence:** each archive's README/license and file tree. Runeblade has `assets/svg/{damage,popups,status,bursts}/` and `source/combat-feedback-demo.css`; Status Clarity has `data/clarity-rules.json`; Accessible has `data/pack-index.json`; Intent has `data/intent-index.json`; Target has `data/marker-index.json`.

- Runeblade provides 12 fantasy status symbols, eight combat popup labels, nine damage-number assets, three impact bursts and CSS pop/fade examples. This is a small, stylistically plausible source for selected feedback.
- Status Clarity covers timer/stack/refresh/expire/immune/resist states for 14 status channels. Accessible Feedback adds 12 event types with high-contrast, monochrome-pattern and large-label variants. Both are image/data packs with browser previews, not certified accessible combat implementations.
- Intent supplies 16 intent icons/badges; Target supplies corner brackets, rings, mono-high-contrast markers and role labels. Ground telegraphs/offscreen arrows are mostly irrelevant to this DOM card game.
- **Use:** event-driven damage/healing/status feedback and selected-target affordances. Prefer current Runic glyphs for consistency; use the new packs where the vocabulary is missing.
- **Effort:** low for a few SVG/CSS decorations, medium for an event adapter and accessible labels/reduced-motion support. Never import sample timing/priority JSON as game rules. Holdfast's universal modifiers do not imply all the packs' named statuses exist.
- **Important naming trap:** `Status-Effect-UI-System-Pack-itch.zip` is a **Godot 4** addon (`StatusEffectBar`, `StatusEffectSlot`), despite the generic name. Its timers/stack code is not directly usable in this browser frontend.

### 3. Card Actions UI sound pack — easiest useful addition outside Template Foundry

**Directory:** `/opt/agents/repos/reference-files/game-assets/sfx_card_actions_ui_90/`

**Evidence:** `README.md`, `LICENSE.txt`, `WAV/`, `OGG/`.

- 90 tactile cues (30 actions × three variations), each supplied as WAV and OGG: draw/deal, play/place, flip/reveal, hand management, shuffle/cut, deck/discard.
- **Use:** selected sounds on accepted UI/game actions, routed through existing audio/settings support. No art-style conflict or gameplay replacement.
- **Effort:** low. Choose a small set, respect mute/volume, unlock audio from interaction and avoid playing a cue for rejected actions.
- Included terms permit integration in finished projects, but not standalone redistribution. Do not commit the entire raw library.

### 4. Reward choice and alternative card frames — supporting presentation options

**Archives:** `Dark-Fantasy-Card-Toolkit-Customer-Bundle-2026-08-28.zip`, standalone `Dark-Fantasy-Card-Reward-Choice-UI-Pack-itch.zip`, `Card-Motion-Magic-FX-Pack-v1.0.1.zip`.

**Evidence:** bundle contains `Dark-Fantasy-Card-Frames-Pack-v2.1.0/`, `Dark-Fantasy-Card-Reward-Choice-UI-Pack/`, `obsidian-reliquary-card-pack/`; README/license per component. Motion pack's `README.md`, `data/pack.json`, `docs/WEB_INTEGRATION.md`.

- Reward pack includes choose-one-of-three compositions, normal/hover/selected/locked/cursed states, banners/buttons and overlays. The inspected contact sheet provides outlined shells and sample labels suitable for reward layouts; it does not contain the Deck Manager illustrations Don selected.
- Frames provide 30 variants (six themes × five layouts), six backs, six sigils and five masks. They remain optional frame/art inputs; compare them against the preferred Alchemy card reference if a missing visual need arises.
- Motion has been promoted to the primary shortlist above. Its 424 individual frames are alternate frame delivery, not 424 effects.
- **Use:** reward-screen spacing/state behavior in spec 05 and optional presentation assets, composed with the chosen card design.
- **Effort:** low for individual decorations, medium for integrated layouts and motion. Preserve the public card API while adapting its visual implementation as needed.

### 5. Explorer Map UI — good flow-screen reference, incomplete license evidence

**Archive:** `explorer-map-ui-pack.zip`

**Evidence:** `explorer-map-ui-pack\README.md`, `manifest.json`, `templates\world_map_layout.json`, `templates\minimap_hud_layout.json`, `svg/`, `png/`, `tokens/`.

- Engine-neutral SVG/PNG map panels, region drawer, route overlays, fog patches, discovered-region shapes and 15 marker types. The dark panel/brass/ink vocabulary is a better fit than the separate 8-bit map pack.
- It is artwork and layout metadata, not a procedural map/fog/travel implementation. Holdfast still supplies its six regions, research/reveal state and assault choices.
- **Use:** layout reference and selected region/unknown/danger visual vocabulary for spec 05.
- **Effort:** medium. Six-region information layout and interactive state binding are the substantial work, not the marker art.
- **License evidence gap:** this archive has no LICENSE file in its central directory and the README does not state usage rights. Its purchased status does not identify the exact applicable terms. Use as reference now; recover the purchase/listing license before copying files.
- `8bit-minimap-world-map-v1.1.0.zip` does include explicit commercial-project terms, 116 components and navigation/fog examples, but the README expressly calls it a visual asset pack with no runtime controller. Pixel-grid styling would diverge from current Holdfast.

### 6. Save/settings and practical QA tools — valuable after core flows

**Archives:** `HTML5-Save-Settings-2-itch.zip`, `Save-Settings-Persistence-Bridge-itch.zip`, `Save-Migration-Versioning-Test-Harness-itch.zip`, `Localization-Text-Overflow-Guard-itch.zip`, `Browser-Game-Mobile-Fit-Tester-itch.zip`, `HTML5-Game-QA-Doctor-itch.zip`.

- Save Settings 2 has a real `src/save-settings-2.js` module: six slots, settings/control preferences, localStorage/memory fallback, JSON backups, validation and migration examples. Bridge is smaller middleware with dirty state, autosave, shared settings, slots and migration hooks.
- Holdfast already has browser save/load helpers. These are patterns to extend the existing campaign schema, not reasons to introduce a second incompatible save model. **Effort:** medium, with migration/round-trip evidence required if integrated.
- Migration Harness is an offline tool for declarative rename/copy/add/remove/clamp migrations, required/type/range checks, diff and idempotency reports. It does not test the actual Holdfast save manager for you.
- Overflow Guard has actual DOM measurement code (`middleware/localization-overflow-guard.js`), pseudo-localization, fit modes and exportable reports. Good targeted development aid for long generated names/card text; avoid silent shrink-to-fit as a substitute for readable rules. **Effort:** low to use privately in QA; medium to integrate appropriately.
- Mobile Fit Tester is an iframe visual tester with device/safe-area/thumb/keyboard overlays and manual checklists. It explicitly cannot inspect another origin's DOM. Complements the existing Playwright screenshot gates.
- QA Doctor is a static ZIP scanner for missing/case-mismatched assets, root index, absolute paths, external dependencies and payload size. It does not run the game or measure FPS. Absolute-root-path warnings may be intentional for Holdfast's `/` deployment. Preserve the current real build/network acceptance gate.

### 7. Card Battle Foundry / deck manager — reusable DOM components and interaction code

**Archives:** `Card-Battle-Foundry-v1.0.0.zip`, `Fantasy-Card-Collection-Deck-Manager-v1.0.0.zip`, `HTML5-Card-Game-Production-Bundle-v1.0.0.zip`.

**Evidence:** each package's README, `docs/INTEGRATION.md`, `LICENSE.txt`; Card Battle `src/{engine,app,content,importer}.js`; Deck Manager `src/{core,app,catalog}.js`.

- These really are HTML/CSS/ordinary DOM, dependency-free sources. Battle has its own seeded single-player-versus-opponent turn system, damage/block/heal/statuses, draw/discard/reshuffle, energy and three AIs. Manager has search/filter, owned-copy/deck limits, saved libraries and opening-hand testing.
- Direct adoption candidates include pile inspection, keyboard play controls, combat journals, unsaved changes and deck-library interactions. Their default 20-card/ten-card-hand/combat/status/card-ID models require adaptation to Holdfast's universal modifiers, CT turns, multi-character party and finite campaign.
- **Effort:** low to study; assess individual UI components for direct adoption and adaptation. Replacing the entire combat/state model would be substantial work, but selective reuse does not require that replacement. Bind adopted pieces to Holdfast's existing simulation and card contract.
- **Packaging:** both licenses prohibit making the raw product available in a public source repository while permitting integrated browser end products. Keep purchased source outside the public repo and record how selected components enter the build. This distribution boundary does not disqualify either product from adoption.
- Production bundle repeats Battle **44/44 files byte-for-byte**, Manager **40/40 files byte-for-byte**, and adds Card Forge. Card Forge's batch authoring, preflight and export workflow is a primary adoption candidate described above; its static outputs complement the live DOM interface.

### 8. Upgrade UI — reference only, lower priority

**Archive:** `Neon-Upgrade-Shop-Skill-Tree-UI-itch.zip`; also inside `Neon-Roguelike-UI-Bundle-v1.0.0.zip`.

- Real HTML/JS preview with available/owned/locked nodes, dependency locks, selected detail, spend feedback and config export.
- Useful reference for upgrade branch visibility; do not import its buying/refunding/cost curves into Holdfast. Its neon skin and economy rules require considerable adaptation to the existing A/B card-upgrade model. **Effort:** medium for presentation; poor value as a direct dependency.
- The new Neon Roguelike bundle's own README confirms four independent demos and no shared state/integrated game. The name does not mean it is a replacement roguelite.

## Misnamed archives and duplicates

Verified from embedded HTML titles/file contents:

| Archive | Actual content |
|---|---|
| `aaa (2).zip` | Memory Match HTML5 puzzle |
| `eee (2).zip` | Dash Runner endless runner |
| `eee (6).zip` | Neon Pong |
| `eee (4)aaa.zip` and `eee (4)aaa (4).zip` | Neon Snake; exact duplicate ZIPs |
| `New Compressed (zipped) Folder (4)fdadfasfdafdsafda (3).zip` and its `(2)` copy | Neon Dodge; exact duplicate ZIPs |
| `New Compressed (zipped) Folder.zip` | Four nested idle/clicker packages, including Bit Miner |
| `eee (12) (2).zip` inside Complete Game UI Kit / Build Your First HTML5 Game / UI Controls / Idle Game Starter | Neon Menu States Pack, HTML/CSS |
| `assets.zip` | Ten rank-emblem WebPs, bronze through elite |
| `assets wof.zip` | 50 wolf-themed item/armor/accessory WebPs |

Other exact duplicate pairs: Dungeon Room Runner, NeonSlot2, Neon UI Panels & Windows, NeonCatchGame, NeonIdleGenerator, NeonPlatformer. The duplicate list is saved separately. Dark Fantasy Toolkit contains 207/209 files byte-identical to standalone Frames; two files differ, so it is not a perfectly identical repack.

Some ZIP entries use literal Windows backslashes. Normalize separators when building a future manifest/extractor; do not trust filenames or extract whole bundles blindly. An apparent launch kit such as `8bit-tactical-overlays-launch-kit-v1.0.1.zip` contains only five gallery PNGs and listing/upload notes, not a runtime UI system.

## Other parent-library contents

- `godot-engine/`: 9,680 files (~1.36 GB) across 17 product directories, primarily Godot/3D systems and assets; direct runtime integration would be a platform change. Useful ideas, not an adoption path for current Holdfast.
- `wildmon-80-monsters/`: 80 animated front-view 64×64 monsters, 240 matching drops, 3,328 PNG files, full battle UI and demo. Could fill a future enemy-portrait need, but pixel art/creature taxonomy and separate 10-stat battle data do not match current dark-fantasy modifier mechanics. Never import its battle data as Holdfast balance.
- `8x8-bit-minimal-retro-assets/`: 40 PNGs and four Aseprite sources; aesthetic mismatch and no license document found in this directory scan.
- `idle-formula-builder-itch/`: offline economy/upgrade designer; potentially useful alongside Holdfast's existing Monte Carlo balance pipeline.

## Documentation/license discrepancy worth carrying forward

Spec 06's older text labels Gilded Grove "reference-only" for licensing reasons. The purchased `gilded-grove-alchemy-card-pack.zip` contains `LICENSE.txt` expressly allowing use, modification and shipment in games while disallowing standalone/competing-pack redistribution. That is a concrete discrepancy with the old rationale. It does not change the current spec's chosen no-copy scope or make a raw library dump appropriate. Runic Relic's purchased license matches Holdfast's existing curated-derivative NOTICE.

## Recommended discussion order

1. Use Don's Deck Manager Alchemy screenshot as the leading card reference. Review three representative Holdfast cards with real effect/upgrade text at collection and combat sizes, adapting the purchased implementation.
2. Evaluate Forge for production, Manager for browsing and Battle Foundry for combat interaction together. Define a small adoption proof bound to shared Holdfast data/state. This is a proposed review scope, not a dispatch while the project is paused.
3. Add selected Motion & Magic FX and Card Actions UI audio after choosing card geometry; use the party/target HUD to fill Holdfast's multi-character presentation needs.
4. Review reward and map compositions for flow spec 05, then QA/save tools as those flows become testable.
5. Record external source/build inputs and keep the purchased source library separate from public repository distribution.

No new purchase or wholesale template rewrite is needed to gain the strongest benefits from this library.
