<!--
---
title: "Documentation"
description: "Game design documentation and research references for Holdfast"
author: "CrainBramp"
date: "2026-03-03"
version: "1.1"
status: "Active"
tags:
  - type: directory-readme
  - domain: [documentation, game-design]
---
-->

# Documentation

Game design specifications and research references for Holdfast. The GDD is the source of truth for all mechanics, systems, and architecture decisions.

---

## 1. Contents

```
docs/
├── README.md                       # This file
├── 07b-tempo-handoff.md             # Opt-in review and 08b interface
├── 07a-engine-handoff.md            # Replay and command contract
├── game-design-document.md         # Complete GDD — the source of truth
├── documentation-standards/        # Templates and tagging strategy
└── superpowers/plans/              # Earlier implementation plans
```

---

## 2. Key Documents

| Document | Purpose | Status |
|----------|---------|--------|
| [07b-tempo-handoff.md](07b-tempo-handoff.md) | Local controls, provisional pacing results and 08b proposals | Delivery review |
| [07a-engine-handoff.md](07a-engine-handoff.md) | Local replay, commands, v2 saves and world behavior | Delivery review |
| [game-design-document.md](game-design-document.md) | Complete game design spec — mechanics, systems, architecture, pitfalls | Includes 07a rules |
| Historical research (outside this checkout) | Gemini Deep Research output — code samples, card examples, simulation framework | Reference material |
| [2026-11-07-pickup-review.md](2026-11-07-pickup-review.md) | ML01a hosting, fresh verification, confirmed gameplay defects and resume discussion | Review |
| [2026-11-07-asset-review.md](2026-11-07-asset-review.md) | Template Foundry inventory and verified integration shortlist | Review |
| [2026-12-08-deckbuilder-ui-review.md](2026-12-08-deckbuilder-ui-review.md) | Refreshed asset paths, targeting/hand demos, free kit and GitHub interaction donors | Review |
| [2026-12-12-app-and-spec-review.md](2026-12-12-app-and-spec-review.md) | Gameplay and browser reproductions, asset verification and proposed revisions to 07, 08a and 08b | Review |
| [2026-11-07-review-probes.ts](2026-11-07-review-probes.ts) | Read-only reproductions for the pickup findings | Review evidence |

---

## 3. Related

| Document | Relationship |
|----------|--------------|
| [Repository Root](../README.md) | Parent directory |
| [data/](../data/README.md) | JSON definitions derived from the GDD |
| [simulation/](../simulation/README.md) | Implements balance methodology from the GDD |
| [game/](../game/README.md) | Implements UI/architecture from the GDD |
