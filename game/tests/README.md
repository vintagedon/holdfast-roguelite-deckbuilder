<!--
---
title: "Screen Capture Harness"
description: "Playwright regression harness for the Holdfast GameUI dark-fantasy frontend"
author: "VintageDon (https://github.com/vintagedon/)"
date: "2026-06-22"
version: "1.0"
status: "Active"
tags:
  - type: directory-readme
  - domain: [testing, regression, ui]
  - tech: [playwright, python, chromium]
related_documents:
  - "[capture.py](capture.py)"
  - "[07a engine handoff](../../docs/07a-engine-handoff.md)"
---
-->

# Screen Capture Harness

The [07b walkthrough](../../docs/07b-tempo-handoff.md) adds DEV captures for earlier and later forecasts, reloaded selection, hazard confirmation, the earned crossing, an upgraded attack and both terminal outcomes. `tempo.ts` checks independent Python frames against batch and interactive TypeScript. See [commands](../../scripts/README.md).

A Playwright (Chromium headless) regression harness that boots the game, walks every placeholder screen off the real `CampaignStepper`, captures a disposable diagnostic screenshot per screen, and asserts zero console errors and zero non-origin network requests (the vendored framework is self-contained).

## Running

```bash
# from the game/ directory
npm run prepare:public
/opt/agents/venv/bin/python tests/capture.py          # DEV, including save/reload
/opt/agents/venv/bin/python tests/capture.py --build  # Vite preview
npm run test:screens:check   # regression check against committed .sha1 sidecars
```

The harness starts the Vite dev server itself on an isolated port, so no manual `npm run dev` is required. Playwright must be installed (`pip3 install playwright`) with the Chromium browser available.

## Baselines

Baselines live in `baseline/`: one PNG per screen plus a `.sha1` sidecar. New shots and digests go to `HOLDFAST_CAPTURE_DIR` or `dist/diagnostics`. Keep those paths separate from the originals. The optional `--check` compares against the historical sidecars and will report changes to the review controls. Visual approval is separate.

## Walk model

Each `data-screen` mount changes `data-render`. The harness verifies Python frames against the committed [routes](../src/sim/__fixtures__/routes.json) before clicking. It selects parties, event payers, exact slots and targets, ends turns and uses single-command suggestions. Both seed 1 and 12345 reach the six main screens, then resolve a second region with a live upgrade. Each reuses an old region button to check rejection. Seed 88 deploys a single hero against region six and passes to a real loss. The DEV walk also saves and reloads via the browser service. A mismatch in the visible receipt fails the route.

The DEV-only `card-gallery` route is reached via the `window.__holdfast.showCardGallery()` dev hook. It is captured on a **fresh page** in the same browser context (`capture_card_gallery`), not off the walked page: the gallery is a standalone showcase with no campaign dependency, and isolating its render from the walk's pending timers/promises is what makes its dark-fantasy baseline deterministic. Before capture, the harness asserts all 21 unique JSON cards, exact five-layer scenes, mixed SVG/PNG art motifs, loaded SVG effect glyphs, tall-card and near-square-art geometry, foreground contrast, selection interaction, the upgraded exemplar, and a vector-only card back whose loaded `arcane_burst.svg` emblem comes from the active Runic vocabulary. It then removes only the gallery's internal scroll constraint and commits one deterministic 1440-wide full-height contact sheet containing the complete catalog, exemplar pair, and back; the other seven baselines remain normal viewport captures. The route is `import.meta.env.DEV`-gated and tree-shaken from production builds.

## Extension points (specs 02–04)

| Hook | What to change |
|------|----------------|
| `SCREENS` | Append `(step, filename)` for each new screen (combat, flow screens). Spec 02 added `card-gallery`. |
| `VERIFY` | Add a GameUI selector per new screen to assert the framework component rendered. |
| `walk` / `capture_card_gallery` | Drivers and semantic assertions for screens reached outside the linear advance path. |

## Known limitation

The theme file probe serves WebP. The panel’s relative texture request still resolves to the HTML fallback on Vite preview. The build log records both paths. The visual repair remains with 08a. See the [handoff](../../docs/07a-engine-handoff.md) for replay commands and world limitations.
