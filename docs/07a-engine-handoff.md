<!--
---
title: "Holdfast 07a engine handoff"
description: "Live commands, replay evidence, v2 saves and limits for the combat UI"
author: "Codex"
date: "2026-12-18"
version: "1.0"
status: "Active"
tags:
  - type: reference
  - domain: [game-design, simulation, frontend]
  - tech: [python, typescript]
related_documents:
  - "[Adopted rules](game-design-document.md)"
  - "[Browser harness](../game/tests/README.md)"
---
-->

# Holdfast 07a engine handoff

**Delivery review.** Seed 1 earns two Arcane Strike upgrades, accepts three live offers, reloads and applies both shreds in the second stronghold. Use this route to review the command boundary. Sixteen world pairs remain pending. The controls, progression and balance have no release or visual sign-off.

## 1. One-minute replay

From `game/` with the matching installed dependencies, run `npm run prepare:public` then `./node_modules/.bin/vite --host 127.0.0.1`. Open the printed local URL with `?seed=1`. Preparation copies the current shared JSON, including Cleanse, into the generated public tree. It changes the tracked public mirror on this base. Only the shared source is maintained here.

1. Click **Begin Campaign**. Use the primary button once per suggestion throughout. Assault region 1, deploy `starter-0 → starter-4` and pay option 1 with `starter-0`. The primary button names the exact next action. To try a play manually, select the suggested card and confirm its target. Cancel returns to the same turn.
2. Finish the settlement and stronghold. Choose Arcane Strike `1A`, then `2A_from_1A`, then `draft-1-0`. Accept Forced March, Reckless Assault and Heavy Armor. This shipped draw costs zero skips.
3. Choose **Return to map**, then **Save and reload (DEV)**. Assault region 2, deploy `starter-0 → draft-1-0 → starter-4` and pay option 1 with `starter-0`. Continue through the settlement.
4. At the stronghold, select the second slot for `starter-4` and confirm `enemy-8:brawler_tangle_1502`, or use the matching primary action. Expand **Last action**. Frame 52 spends 2,000 raw Energy, deals 45,800 raw damage, leaves 6,200 HP and grants separate 15% and 10% Defense reductions for two activations. Continue to the second upgraded play at frame 72 and conquest at 73. Frame 0 is campaign creation.

Try the default URL for a three-pulse hazard. For a genuine defeat use `?seed=88`, assault region 6 with only `starter-1`, choose option 3 and end each player turn without playing. The production build supports the same live decisions. Save and reload is a DEV demonstration. The standalone gallery is the sole DEV window control.

## 2. Review answers

| Question | Finding and reproduction |
|---|---|
| R1 · Archived failures | The baseline energy probe spent six raw units on three cost-2 attacks. Vanguard now pays 2,000 of 3,000 and cannot repeat. All 40 world terms load, including 19 missing tag lists. The old seed-12345 walk fabricated victories and failed cloning a modifier at action 13. The new route resolves two regions in 144 frames. Python and TypeScript carry 1 HP and zero correctly. The v2 browser save rebuilds the earned player effects. See [resource tests](../simulation/tests/test_actions.py), [scope tests](../simulation/tests/test_scopes.py) and [persistence tests](../game/src/sim/__tests__/persistence.test.ts). |
| R2 · Consequential choices | Both approaches and battles use living payers or live hands. A controlled two-pulse hazard kills an unprotected hero and spares one using Phalanx. Seed 557 takes region 6 first. The stronghold starts with starter-1 dead and starter-3 at 118,440 of 153,440. Both earn credit. Seed 88 also demonstrates a loss without reward. [Browser driver](../game/tests/capture.py) |
| R3 · Upgrade ownership | The frame-52 receipt above matches Python, TypeScript batch, uninterrupted and rehydrated play. Another campaign starts with one base effect. Simultaneous enemy copies stay tier zero on both tier-three paths. [Crossing tests](../game/src/sim/__tests__/campaignStepper.test.ts) |
| R4 · UI contract | The stepper owns validation, previews, payment, discard and completion. The UI needs no duplicate target, timing or survivor rules. Use the typed calls below. |
| R5 · Remaining design | The table below lists all pending pairs. Two starters, a three-hero capacity, the base pool, deployment credit and current reward sequence are compatibility decisions. Defense-only hazards can have no lasting impact. Base Deep Focus is neutral. Future rewards, special world mechanics, tuning and visual acceptance remain open. |

## 3. Commands for 08b

Use [CampaignStepper, Command and Ticket](../game/src/sim/campaignStepper.ts) and [CombatStepper, Token, Receipt and StepEvent](../game/src/sim/combatStepper.ts). The screen reads `phase`, `state`, `encounter`, `party`, `candidates`, `offer` and `legal()`. `recommend()` proposes one command. Submit through the campaign for a campaign receipt. A successful command advances its revision. Enemy actions and scheduling use the legal `advance` command. A pending player blocks advance.

For example, run this helper in an encounter after choosing a slot and a recipient from the legal set. In a UI retain the same ticket between the selection click and confirmation.

```ts
import type { CampaignStepper } from "./sim/campaignStepper";

function play(run: CampaignStepper, slot: number, target: string | null) {
  const battle = run.getCombatStepper()!;
  const ticket = run.capture(slot);
  const token = ticket.battle!;
  const choices = battle.getLegalTargets(token);
  if (!choices.includes(target)) return;
  const selected = battle.selectCard(token);
  if (!selected.ok) return selected;
  const preview = battle.previewPlay(token, target);
  if (!preview.ok) return preview;
  const command = { kind: "play" as const, slot, copy: token.copy!, target };
  return run.submit(command, ticket);
}
```

- Capture at gesture start. The opaque issued token binds encounter, revision, actor, slot and exact copy. Use `battle.currentActor`, `encounterId`, `revision`, `selection` and detached `snapshot()`. Pair `hand[i]` with `hand_slots[i]`. Slots are zero-based and can have gaps. Never identify a duplicate by definition alone.
- `[]` means unavailable. `[null]` needs explicit confirmation without a pick. Other entries are living actor IDs. SELF, groups and GLOBAL resolve automatically relative to the caster. A kill removes that recipient from later effects. Opposing singles on one card are unsupported.
- `battle.cancelSelection()` clears selection without advancing. `previewTurnOrder(count)` projects passes, ticks and pulses without drawing. `previewPlay` returns the predicted receipt on a clone. Standalone battles accept `battle.playCard(token, target)` and `battle.endTurn(battle.capture())`. In a campaign submit `{kind:"end"}` with `run.capture()`.
- Render [events](../game/src/sim/actions.ts) in order. Payment exposes `costDisplay`, `paidRaw` and `paidDisplay`. HP events provide paired `damageRaw/Display`, `healingRaw/Display` and `hpRaw/Display` fields. Display integers floor fractional units. Use [displayCard and displayTree](../game/src/sim/display.ts) on loaded definitions or `run.effectiveCard(id)` before passing them to the frozen factory. A FLAT 15 loads as 15,000 and renders as 15.
- Event choices carry a zero-based choice and payer ID. [previewEvent](../game/src/sim/encounters.ts) simulates costs together before rewards. `choice: -1, payer: null` is legal only if all prices fail. The hazard clock has `remaining` and CT, no HP. Its flat damage uses Defense. Timed burns bypass it.
- Only submit `{kind:"complete"}` or `run.completeEncounter(run.capture())` once legal. The engine consumes its own terminal result. An early completion returns `phase`. A repeated ticket returns `stale`. A fabricated win or survivor field fails exact command matching. A missing combat token returns `missing`, another battle’s token returns `foreign`, and an extra pick on Deep Focus returns `target`. Other combat reasons include `range`, `dead`, `selection`, `unaffordable` and `terminal`. Rejection returns no events and preserves the previous receipt, state and RNG.
- [saveCampaign and loadCampaign](../game/src/systems/saveLoad.ts) use `holdfast_save_v2`. Hydrate with `CampaignStepper.fromJSON(snapshot, gameData)` before replacing the active session. Legacy, incompatible and corrupt inputs throw. Leave original bytes intact. V2 validates references, scopes, piles, CT, offers, participants and ordered branches, reconstructs the player catalogue and reissues the pending selection without dealing. Recapture a ticket after restore. The checksum detects accidental changes and supplies no authentication. The last presentation receipt is transient.

## 4. Reproduce the comparison

Run from the repository root with Python 3.14 and the existing Node installation. Use a private output directory. The producers rewrite the compact fixtures deterministically. The final Git diff checks for drift.

```bash
set -e
P=/opt/agents/venv/bin/python
out=$(mktemp -d)
"$P" scripts/generate_fixtures.py
"$P" scripts/replay.py --routes > "$out/routes.ndjson"
"$P" scripts/replay.py > "$out/audit.ndjson"
git diff --exit-code HEAD -- game/src/sim/__fixtures__
"$P" -m pytest simulation/tests/ -v
cd game
npm run prepare:public
./node_modules/.bin/vite-node tests/replay.ts "$out/audit.ndjson"
npm test
./node_modules/.bin/tsc --noEmit
npm run build
HOLDFAST_CAPTURE_DIR="$out/screens" "$P" tests/capture.py
"$P" tests/capture.py --build
```

[Python producer](../scripts/replay.py) emits sorted compact JSON. [Golden routes](../game/src/sim/__fixtures__/routes.json) store each explicit command and SHA-256 of its complete frame. Begin identifies seed, regions, starters, card IDs and world deck. Battle frames record ordered events, legal plays, turn, revision, clock and actors in party then enemy order. Actor arrays hold ID, current and maximum HP, Energy, CT, slots, hand, draw pile, discard pile, grants and application counter. The campaign records resources, skips, conquest count, offers and roster deltas. MT progress records index and words 0 and 623. Saves retain the full generator. Batch policy and shuffle streams both start independently at the campaign seed. The interactive review policy uses deterministic suggestions.

| Route | Seed | Frames | Evidence |
|---|---:|---:|---|
| crossing | 1 | 74 | Shipped deck, event first, mixed Drain Life at 14, two earned shreds and second conquest |
| default | 12345 | 144 | Hazard first, paid Tunnel Vision skip, Reckless Assault live, Temporal Shift pending, upgraded hit at 142 |
| casualty | 88 | 200 | Casualty at first stronghold, Rations Cut and Forced March, paid Scavenger’s Greed skip, return at full effective HP |
| attrition | 557 | 116 | Settlement death before stronghold, wounded survivor, two upgrades |
| loss | 88 | 18 | Region 6 first, solo passes to defeat |
| controlled | 1 | 54 | Explicit four-live-card subset only, without replacement, second-region fight |
| balanced15 / balanced42 | 15 / 42 | 48 / 90 | Explicit first-region Balanced decisions and rewards |

Each route compares the shared prefix through its last recorded command. The [paired audit](../game/tests/replay.ts) separately runs the three policies unaided on seeds 1–50. Across 150 pairs and 10,061 frames there were zero mismatches, invalid card proposals or illegal resolutions. Defensive 43 timed out at the combat cap. The other 149 completed the first region. These are parity observations only. [compareTrace](../game/src/sim/replay.ts) reports the first difference, for example `decision 0 $.play.target: expected "a", observed "b"`. Its tests change the target with equal HP, reorder events, advance RNG and omit a decision.

### Fixture changes and SHA-256

Python 3.14 replaces the prior producer pin. The RNG and stat fixtures stayed byte-identical. The small seed-42 combat still isolates Vanguard and Scavenger with restricted pools. Correct payment allows one strike per activation. Victory moves from turn 1 to 5 and Scavenger ends at zero instead of −6. The additional live-deck fixture records both piles through six Vanguard activations with real enemy AI. Frost Bolt #18 leads. On turns 1, 3, 5, 7, 9 and 11 the MT indices are 44, 44, 48, 54, 60 and 102. The sixth deal consumes the last three cards then draws two from the reshuffled discard.

The aggressive seed-42 campaign moves from one conquest and 212 combat activations to six and 61. Slot IDs replace name keys. Correct payment, the first deal, living HP, timed grants, enemy roles and live hazard turns change subsequent actions and RNG progression. This changes drafts, offers, upgrades and winners. The final conquest exits immediately. Ordered upgrade history supplements the last-branch summary. The regression target is the corrected Python transcript.

| Input or fixture | SHA-256 |
|---|---|
| `data/cards/base-cards.json` | `33553d01594ee806a66c53b63e4a5ea1df8614fac938350a44a8d42bfadc9d36` |
| `data/cards/hazard-cards.json` | `d17ac72baeb63c546304fdf5bdb9c3d2f0c1c032606f387bbbc87d9663390fbc` |
| `data/cards/upgrade-trees.json` | `ee5cb0669e1521e5c11ff1a8c8f1490dbf265af38e73494dca24f0e1e205819b` |
| `data/campaign/world-deck.json` | `ddca3e94e24b331d8f956725c23be23eb16088a79bbae64df14cbf4a530e1a79` |
| `scripts/generate_fixtures.py` | `b46fdcdcb536060023338903004c7e4c6b86e65257f6d6a71096d18c442966a8` |
| `scripts/replay.py` | `76d39f34977dccb39ddb6b3525377b589aab5253a626833239565391daae30f3` |
| `game/tests/replay.ts` | `0402db634219e6f437ab51b21126aee744207afdcc9e943a57487f5b9da10700` |
| `game/tests/capture.py` | `85088c7f7a85a3beb84c14dfa56201321299650fcef83fa2f600828a0be028f0` |
| `game/src/sim/__fixtures__/campaign_seed_42.json` | `036b0292e74cb2b042d560ffaa55bc2262806f9e520ae170e5f2933beedd07ca` |
| `game/src/sim/__fixtures__/combat_seed_42.json` | `f13609bf88afd0a6346b7d560a705a80e748d5a757e9e5a2908b1dbec61cfb86` |
| `game/src/sim/__fixtures__/deal_seed_42.json` | `dee628e93d230e8b32ec246c0384208484636937d9151d6f0a8115485f310783` |
| `game/src/sim/__fixtures__/rng_sequence.json` | `967efa6e0659e4135a626ab2624def91951d9e742929c8ca5850ca3d011ff09b` |
| `game/src/sim/__fixtures__/routes.json` | `3aa13be82eb20a60f418d163b9b2231da975f8fa0fcccedc8e1a489be635c0f2` |
| `game/src/sim/__fixtures__/stat_calculations.json` | `01c39d6ea1b4d8054f0368d80bb44ee8466bb2ce0842d7b6c502ca712a52eae6` |

## 5. World deck

The complete [authored pool](../data/campaign/world-deck.json) has 20 definitions and 40 terms. A live pair applies once to each deployed player in subsequent regions for the rest of the run. A pending offer shows a notice before selection and emits one on resolution. Accepting it records the ID and applies neither half. Skipping still spends one token. No sentinel enters combat math.

| ID | Authored trade | 07a result |
|---|---|---|
| forced_march | +30% Speed, −20% HP | Live. Vanguard reaches 104 Speed and 112 maximum HP |
| rations_cut | +2 Energy, −25% Power | Live. Vanguard reaches 5 Energy and 9 Power |
| reckless_assault | +40% Power, −40% Defense | Live. Vanguard reaches 16.8 Power and 15 Defense including its passive |
| heavy_armor | +30 Defense, −30% Speed | Live. Vanguard reaches 57.5 Defense and 56 Speed |
| blood_magic | −1 Energy price, lose 8 HP per play | Pending |
| fog_of_war | Enemy starting Power −50%, party blind on turn 1 | Pending |
| overclocked | +60% Speed turn 1, no turn-2 refresh | Pending |
| vampiric_contract | Heal 15 on kill, −30% maximum HP | Pending |
| scavengers_greed | +50% rewards and stronghold elite Power | Pending |
| hyper_metabolism | +50% HP, double status durations | Pending |
| glass_cannon | +100% Power, set HP to 1 | Pending |
| pacifism_protocol | +50 Defense, no attacks turn 1 | Pending |
| leyline_tap | Refresh above maximum by 5, lose 10% current HP per turn | Pending |
| tunnel_vision | Power +50% against elites, −50% against minions | Pending |
| unstable_mutagen | Random stat +50%, random stat −50% | Pending |
| barricaded | Start with +100 Defense, lose 20 each turn | Pending |
| cursed_relic | Extra early recruit, all enemy stats +15% | Pending |
| martyrdom | Lowest-HP ally Defense +200%, highest-HP ally HP −50% | Pending |
| temporal_shift | Speed +100% turn 1, −50% turns 2–4 | Pending |
| echo_chamber | Double triggers and Energy costs | Pending |

For 07b, resolve whole pairs including timing, target selection and reward interactions before interpreting any balance results. Preserve the distinction between hazard pulses and terrain ticks. Seed 12345’s first hazard only lowers Defense by 18% for the encounter. Its three pulses end with both heroes at full HP. Generated flat losses can also be fully absorbed. These observations leave hazard tuning open.

The development and production walks check receipts, skin and network behavior. Vite preview serves the actual panel request under `components/panels/dark-fantasy-assets/` as HTML. The explicit `themes/dark-fantasy-assets/panel-bg.webp` probe serves WebP. Texture repair belongs to 08a. The historical baselines remain unchanged. 08b still depends on its own prerequisites and dispatch.
