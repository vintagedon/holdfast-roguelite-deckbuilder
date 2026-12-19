<!--
---
title: "UI Layer"
description: "GameUI factory boundary and DOM screen router for the Holdfast full-DOM frontend"
author: "VintageDon (https://github.com/vintagedon/)"
date: "2026-06-22"
version: "1.0"
status: "Active"
tags:
  - type: directory-readme
  - domain: [ui, design-system, frontend]
  - tech: [typescript, dom, gameui]
related_documents:
  - "[Vendored GameUI Framework](../../vendor/gameui/VENDORED.md)"
  - "[07a handoff](../../../docs/07a-engine-handoff.md)"
---
-->

# UI Layer

The [07b experiment](../../../docs/07b-tempo-handoff.md) reads conditional plans, CT order and wound forecasts from the stepper. Render the redacted receipt. DEV adds reveal, timed review and profile selection before a new run.

The Holdfast frontend is a full-DOM consumer of the vendored GameUI framework (`vendor/gameui/`) on the dark-fantasy preset. This directory holds the typed factory boundary and the hand-rolled screen router.

| Path | Purpose |
|------|---------|
| `gameui.ts` | Single typed re-export of the vendored framework factories. All game code imports framework controls from here, never from the vendor path directly. |
| `router.ts` | Vanilla DOM screen router exposing `showScreen(name, stepper)` over one mount node. |
| `screens/` | Review controls for legal party, event, combat, reward and world choices. |

There is no canvas and no UI-framework runtime dependency. The screen router is hand-rolled. The simulation under `src/sim/` is renderer-agnostic and owns rules and mutation. Capture a ticket before a gesture, render a preview and submit it once. [07a contract](../../../docs/07a-engine-handoff.md) covers selection, cancellation and rejection. Only the gallery uses a DEV window hook.
