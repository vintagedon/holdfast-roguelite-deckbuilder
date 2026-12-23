<!--
---
title: "Holdfast 07b combat tempo handoff"
description: "Opt-in rules, local replays, 08b integration and playtest decision"
author: "Codex"
date: "2026-12-19"
version: "1.0"
status: "Proposed"
tags:
  - type: reference
  - domain: [game-design, simulation, frontend]
  - tech: [python, typescript]
related_documents:
  - "[07a control](07a-engine-handoff.md)"
  - "[Reproduction](../scripts/README.md)"
---
-->

# Holdfast 07b combat tempo

**Revise before adoption.** The candidate lets a player protect the right ally and buy another decision. Even with extra elite HP, the median enemy side gets one activation in a won stronghold. Keep corrected 07a as the default. The GDD, card values, encounter mix, rewards and pending world rules stay in place.

## Play locally

From the checkout with matching installed dependencies, run the following commands.

```bash
cd game
npm run prepare:public
./node_modules/.bin/vite --host 127.0.0.1 --port 5173 --strictPort
```

Use [control](http://127.0.0.1:5173/?seed=1), [tempo](http://127.0.0.1:5173/?seed=1&profile=tempo) or [extra elite HP](http://127.0.0.1:5173/?seed=1&profile=tough). Choose the profile before **Begin Campaign**. Preparation stages shared data, including the Cleanse tag missing from the tracked public mirror. Keep that generated change out of commits.

1. **Read the target.** In tempo seed 1, use five primary actions after Begin. Pay option 1 with starter-0. A Lancer supports while a Vanguard attacks. Reveal the Vanguard to see Frost Bolt aimed at starter-0. Inspect Phalanx, then cancel to stay on the assisted route. Save and reload on the map after action 35. Action 49 uses a tier-two card. Keep taking suggestions to win at 219. Count primary actions only. The control crossing uses its tier-two attack at 52.
2. **Choose a wound.** Open [tempo seed 12345](http://127.0.0.1:5173/?seed=12345&profile=tempo). Begin, assault, deploy and prepare. Compare the forecast with a Brace on starter-1. Prepare the next hero, end and save at **Confirm impact**. Reload and confirm once. Continue through the event into combat. Remove the profile parameter to play the original three pulses. For defeat, use seed 88, assault region 6 with only starter-1, pay option 3 and end every hero turn.

For a short controlled comparison, replay seed 8 in tempo to the region 2 stronghold after 108 suggestions. Save before playing. Pass or play the second card, Phalanx, on the first ally starter-3 and end. The Arcanist takes 26 HP from draft-1-2. Restore, reveal enemy-8 and protect draft-1-2 instead. The same attack takes 11, leaving 131.56 HP. Alternatively use slot 1, Frost Bolt, on the Arcanist. Starter-3 now acts before it. Passing that opportunity lets two other enemies intervene and the final 22.56 HP is lost. Slow retains earned CT. The saved comparison in the private evidence replays all four lines.

## Integration proposed for 08b

Keep 07a and 08a prerequisites. Review this interface before integrating. The 16 unresolved world pairs and broad balance study belong to 07c. No 08b dependency edit is included.

- **D1 and D2.** Keep initial shuffle, five slots, multi-play, explicit end and current pools. Enemy base Speed uses a separate seeded role roll. Map hero base Energy at deployment and show `deploymentEnergy(id)`. Cap each terrain subtraction at one. At refresh add only the persistent shortfall to two, preserving temporary effects. Deep Focus remains neutral.
- **D3 and D4.** Preserve recipient ticks, Cleanse, region carry and exit reset. Read HP from raw values divided by 1,000. A living 310 raw is 0.31. Settlement and stronghold timings include enemy passes and adds.
- **D5.** Retain event payment. Replace hazard pulses only in tempo and tough. Even duration spreads 14 + twice difficulty. Odd duration focuses 24 + twice difficulty on one stored entrant. Subtract current Defense once. In deployment order play eligible cards and end, pass, or use one +4 Brace before playing. Show the final confirmation and apply a single impact.
- **D6 and D7.** Keep participant credit, ordered upgrades, world draws and conquest six. Control uses `holdfast_save_v2`. Experiments use `holdfast_experiment_v3_<profile>` and rules version 1. Restore validates the whole state by replaying the input journal, so cost grows with the run. Keep original saves on errors and capture fresh tickets after restore.
- Read `CampaignStepper.party`, `receipt` and `legal()`. Use `getCombatStepper().forecasts()`, `previewTurnOrder(6)` and `wounds(command?)` at the appropriate boundary. Projections assume later passes. Submit `reveal` with an enemy id, `brace` with target, `impact`, `advance` or `end` through `submit(command, capture())`. Capture a slot for exact-copy plays. Keep selection, preview and cancel local to the gesture. Display the intent reason before a reactive action. Only the first legal play commits. Reveal expires at activation or death. Future refills use a reserved permutation. No reshuffle fallback was needed. Keep snapshots, journals, diagnostics and unrevealed targets out of presentation.

## What to retain

The frozen check used 100 new boards, each with three correlated policies. Tempo won 175/300 including one timeout among the 125 losses. No legal hero play was possible in 16/2,416 fights. Enemies never activated in 426/1,420 strongholds and 444/996 settlements. Won stronghold medians were 1 across 1,127 early wins and 1 across 175 finals. Only 69 and 3 respectively reached the longer 6–12 and 8–15 bands.

| Rule | Recommendation | Evidence |
|---|---|---|
| T1 | Keep the separate Speed stream for testing. Revisit the bands. Drop extra HP as a standalone fix. | First exchanges rose from 35/300 control to 211/298. Tough reached 252/298 but won only 149/300 and left both medians at one. |
| T2 | Keep refresh protection. Reconsider the hero compression separately. | Discovery fights without a legal hero hand fell from 50 to 6 after the floor and terrain limit. Compression moved exchanges from 180 to 211 and wins from 210 to 179. |
| T3 | Keep one conditional plan and a targeted reveal for review. | Heroes changed 5,423/8,871 commitments. Of 4,688 initially damaging plans, 4,101 offered a single-card response. Cancellation counts as change and does not prove deliberate defense. |
| T4 | Keep one preparation and confirmation. Revise the threats and Brace tradeoff. | 394/776 hits were safe without preparation, 723/776 dealt zero at impact and no hero died. |

**Human timing remains pending.** The count-based budget gives a 54.5-minute median clear and a 19-minute median loss. Run five familiar unassisted clears over at least three boards with `&manual=1`. Record losses, first-time play, quick clears and assisted or `&replay=1` sessions separately. Expand the active seconds for local intervals. Pause for breaks and use the DEV save button across reloads. Time away and hidden tabs are excluded. Check 50–60 minutes per clear and 30–60 seconds per hazard. Ask players to name a threat, identify what they changed, explain a sacrifice and flag cleanup turns.
