#!/usr/bin/env python3
"""
Script Name  : capture.py
Description  : Playwright regression harness for the Holdfast full-DOM GameUI
               frontend. Boots the Vite dev server, walks every placeholder
               screen off the real CampaignStepper, captures a dark-fantasy
               baseline screenshot per screen, and asserts zero console errors
               and zero non-origin network requests (the framework is
               self-contained).
Repository   : holdfast-roguelite-deckbuilder
Author       : VintageDon (https://github.com/vintagedon/)
Created      : 2026-06-22

Usage
-----
    python3 game/tests/capture.py            # capture diagnostics (dev server)
    python3 game/tests/capture.py --check    # regression check against .sha1
    python3 game/tests/capture.py --build    # build + vite preview acceptance gate

The harness starts the Vite dev server itself on an isolated port, so no manual
`npm run dev` is required. The `--build` mode runs `npm run build`, serves
`dist/` via `vite preview`, and asserts the dark-fantasy skin renders from the
build with zero failed asset requests — the proof that `vite build` (not just
dev) serves the skin. Playwright runs under Chromium headless only.

Walk model
----------
Drive real commands from the main menu. Compare each visible action receipt
with the Python trace, check stale clicks and play through two regions.
A separate one-hero route reaches game-over. Only DEV opens the gallery.
Development images go to HOLDFAST_CAPTURE_DIR or dist/diagnostics.

Step structure
--------------
SCREENS is the ordered list of (step, filename) pairs. Spec 02 (card renderer)
and beyond extend the router/screen graph; new screens append here and gain
their driver in the walk loop. VERIFY maps each step to a GameUI selector the
harness asserts is present in the DOM, proving the framework rendered.
"""

from __future__ import annotations

import hashlib
import json
import os
import socket
import subprocess
import sys
import time
from pathlib import Path
from typing import Callable
from urllib.parse import urlparse

from playwright.sync_api import Page, sync_playwright

# =============================================================================
# Configuration
# =============================================================================

REPO_ROOT = Path(__file__).resolve().parent.parent
ORIGINALS = Path(__file__).resolve().parent / "baseline"
BASELINE_DIR = Path(os.environ.get("HOLDFAST_CAPTURE_DIR", REPO_ROOT / "dist" / "diagnostics"))
CHECK_MODE = "--check" in sys.argv
BUILD_MODE = "--build" in sys.argv

# Vite and the production subdomain both serve the app from their origin root
# (see game/vite.config.ts `base`). Keeping the acceptance harness on the same
# path makes its asset probes exercise the real deployment shape.
BASE_PATH = "/"

# The dark-fantasy preset overrides the --gui-bg token to this value (the token
# default in tokens.css is #020617). Seeing it proves dark-fantasy.css loaded.
DARK_FANTASY_BG = "#0c0a08"

# One representative of each asset family the dark-fantasy skin and card
# renderer depend on, probed explicitly from the preview (see run_build_mode).
# Fonts and card SVG symbols are not requested by any production screen during the
# walk (the card gallery is DEV-only; combat lands in spec 04) and @font-face
# files load lazily, so the walk's response stream alone cannot prove they are
# served. Each maps asset path -> acceptable content-type prefix; a masked 404
# (vite preview serves index.html, HTTP 200 text/html, for any missing path)
# fails the expected-type check.
BUILD_ASSET_PROBES: dict[str, str] = {
    "vendor/gameui/themes/dark-fantasy.css": "text/css",
    "vendor/gameui/themes/fonts/Cinzel.ttf": "font/",
    "vendor/gameui/themes/dark-fantasy-assets/panel-bg.webp": "image/",
    "assets/card-icons/crescent_blade.svg": "image/svg+xml",
}

# Each placeholder screen, in capture order. (step name, baseline filename).
# New screens (spec 02+) append here.
SCREENS: list[tuple[str, str]] = [
    ("main-menu", "01-main-menu.png"),
    ("campaign-map", "02-campaign-map.png"),
    ("party-select", "03-party-select.png"),
    ("encounter", "04-encounter.png"),
    ("reward", "05-reward.png"),
    ("world", "06-world.png"),
    ("game-over", "07-game-over.png"),
    ("card-gallery", "08-card-gallery.png"),
]
SCREEN_MAP: dict[str, str] = dict(SCREENS)

VIEWPORT = {"width": 1440, "height": 900}
SETTLE_MS = 200              # pause after a screen transition before capture


# Both successful routes must reach these screens. A separate real loss reaches game-over.
WALK_SCREENS: set[str] = {
    "main-menu", "campaign-map", "party-select", "encounter", "reward", "world",
}

# Each screen must show its framework component. The shell frame is asserted
# globally; VERIFY asserts the per-screen GameUI panel is present.
VERIFY: dict[str, str] = {
    "main-menu": "[data-screen='main-menu'] .gui-panel .gui-btn[data-advance]",
    "campaign-map": "[data-screen='campaign-map'] .gui-panel .gui-btn[data-advance]",
    "party-select": "[data-screen='party-select'] .gui-panel .gui-btn[data-advance]",
    "encounter": "[data-screen='encounter'] .gui-panel .gui-btn[data-advance]",
    "reward": "[data-screen='reward'] .gui-panel .gui-btn[data-advance]",
    "world": "[data-screen='world'] .gui-panel .gui-btn[data-advance]",
    "game-over": "[data-screen='game-over'] .gui-panel .gui-panel__chip",
    # DEV-only showcase: every card renders as a Holdfast card off shared JSON.
    "card-gallery": "[data-screen='card-gallery'] .hf-card",
}


# =============================================================================
# Dev-server lifecycle
# =============================================================================


def free_port() -> int:
    """Return an OS-allocated free TCP port for the dev server."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def start_dev_server(port: int) -> subprocess.Popen:
    """Start the Vite dev server (via node; the .bin/vite lacks the exec bit on
    this host) and block until it serves index.html."""
    env = os.environ.copy()
    proc = subprocess.Popen(
        ["node", "node_modules/vite/bin/vite.js", "--port", str(port), "--strictPort"],
        cwd=str(REPO_ROOT),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        env=env,
    )
    import urllib.request

    base = f"http://127.0.0.1:{port}/"
    for _ in range(60):
        if proc.poll() is not None:
            raise RuntimeError("Dev server exited early")
        try:
            with urllib.request.urlopen(base, timeout=1):
                return proc
        except Exception:
            time.sleep(0.25)
    raise RuntimeError("Dev server did not become ready")


# =============================================================================
# Build + preview-server lifecycle (built-output acceptance gate)
# =============================================================================


def run_build() -> None:
    """Run `npm run build` (prebuild -> check:public -> tsc -> vite build) and
    fail loudly with the tool output if it does not succeed. The build is the
    thing under test in --build mode, so a build failure must abort the gate."""
    print("BUILD: npm run build")
    result = subprocess.run(
        ["npm", "run", "build"],
        cwd=str(REPO_ROOT),
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        print("BUILD FAILED:")
        sys.stdout.write(result.stdout)
        sys.stderr.write(result.stderr)
        raise RuntimeError("npm run build failed")


def start_preview_server(port: int) -> subprocess.Popen:
    """Start `vite preview` serving dist/ under BASE_PATH and block until the
    app responds. Binds 127.0.0.1 like the dev server."""
    env = os.environ.copy()
    proc = subprocess.Popen(
        ["node", "node_modules/vite/bin/vite.js", "preview", "--port", str(port), "--strictPort"],
        cwd=str(REPO_ROOT),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        env=env,
    )
    import urllib.request

    base = f"http://127.0.0.1:{port}{BASE_PATH}"
    for _ in range(60):
        if proc.poll() is not None:
            raise RuntimeError("Preview server exited early")
        try:
            with urllib.request.urlopen(base, timeout=1):
                return proc
        except Exception:
            time.sleep(0.25)
    raise RuntimeError("Preview server did not become ready")


# =============================================================================
# Capture + verify helpers
# =============================================================================


def current_screen(page: Page) -> str | None:
    """Read the active screen name from the shell main's data-screen attr."""
    el = page.query_selector("[data-screen]")
    if el is None:
        return None
    return el.get_attribute("data-screen")


def current_nonce(page: Page) -> str | None:
    """Read the render nonce — it changes on every router tear-down + mount."""
    el = page.query_selector("[data-render]")
    if el is None:
        return None
    return el.get_attribute("data-render")


def assert_framework(page: Page, step: str, errors: list[str]) -> None:
    """Verify the GameUI component for a screen is present in the DOM."""
    # Global: the shell frame must always be present.
    if page.locator(".gui-shell").count() == 0:
        errors.append(f"framework check failed: {step} missing .gui-shell")
        print(f"    FRAMEWORK-FAIL {step}: .gui-shell")
        return
    selector = VERIFY.get(step)
    if not selector:
        return
    if page.locator(selector).count() == 0:
        errors.append(f"framework check failed: {step} missing {selector}")
        print(f"    FRAMEWORK-FAIL {step}: {selector}")


def assert_dark_fantasy_skin(page: Page, errors: list[str]) -> None:
    """Prove the dark-fantasy preset actually loaded from the build. dark-fantasy
    .css overrides --gui-bg to #0c0a08 (tokens.css default is #020617), so the
    computed token resolves to the dark-fantasy value only when the stylesheet
    loaded. An empty or token-default value means the skin 404'd in the build."""
    bg = page.evaluate(
        "() => getComputedStyle(document.documentElement).getPropertyValue('--gui-bg').trim()"
    )
    if bg.lower() != DARK_FANTASY_BG:
        errors.append(
            f"dark-fantasy skin not applied: --gui-bg={bg!r} (expected {DARK_FANTASY_BG})"
        )
        print(f"    SKIN-FAIL     --gui-bg={bg!r}")
    else:
        print(f"    SKIN-OK       --gui-bg={bg}")


def sha1_of(path: Path) -> str:
    h = hashlib.sha1()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def capture(page: Page, filename: str, errors: list[str], *, full_page: bool = False) -> None:
    """Screenshot the current viewport (or explicit full page) and record its sha1."""
    BASELINE_DIR.mkdir(parents=True, exist_ok=True)
    shot = BASELINE_DIR / filename
    page.screenshot(path=str(shot), animations="disabled", full_page=full_page)
    digest = sha1_of(shot)
    sidecar = BASELINE_DIR / f"{filename}.sha1"
    if CHECK_MODE:
        sidecar = ORIGINALS / f"{filename}.sha1"
        if not sidecar.exists():
            errors.append(f"{filename}: no baseline .sha1")
            print(f"    NO BASELINE  {filename}")
        elif sidecar.read_text().strip() != digest:
            errors.append(f"{filename}: regression")
            print(f"    REGRESSION   {filename}")
        else:
            print(f"    ok           {filename}")
    else:
        sidecar.write_text(f"{digest}\n")
        print(f"    captured     {filename}")


def capture_screen(page: Page, step: str, captured: set[str], errors: list[str]) -> None:
    """Assert + capture a screen if it has not been captured yet."""
    if step in captured:
        return
    page.wait_for_timeout(SETTLE_MS)
    assert_framework(page, step, errors)
    capture(page, SCREEN_MAP[step], errors)
    captured.add(step)


# =============================================================================
# Walk
# =============================================================================


def walk(page: Page, captured: set[str], errors: list[str], base_url: str) -> None:
    """Compare user-visible receipts to Python, using ordinary button input."""
    sys.path.insert(0, str(REPO_ROOT.parent / "scripts"))
    from replay import routes, compact

    expected = json.loads((REPO_ROOT / "src/sim/__fixtures__/routes.json").read_text())
    fixtures = {r["name"]: r["frames"] for r in expected}

    def check_screen():
        name = current_screen(page)
        if name not in SCREEN_MAP:
            raise AssertionError(f"Missing screen {name}")
        if name not in captured:
            if BUILD_MODE:
                assert_framework(page, name, errors)
                print("    screen ok   ", name)
                captured.add(name)
            else:
                capture_screen(page, name, captured, errors)

    for route in routes():
        name = route["name"]
        if name not in ("crossing", "default", "loss"):
            continue
        trace = route["trace"]
        assert [
            hashlib.sha256(compact(r).encode()).hexdigest() for r in trace
        ] == fixtures[name]
        page.goto(
            base_url + ("" if name == "default" else "?seed=" + str(route["seed"])),
            wait_until="networkidle",
        )
        page.wait_for_selector("[data-screen=main-menu]")
        assert current_screen(page)=="main-menu"
        page.evaluate("document.fonts.ready")
        assert_dark_fantasy_skin(page, errors)
        check_screen()
        page.locator("[data-advance]").click()
        visited = set()
        upgraded = False
        for i, r in enumerate(trace):
            if i:
                cmd = r["cmd"]
                kind = cmd["kind"]
                before = current_nonce(page)
                body = page.locator("[data-screen] .gui-panel__body")
                advance = page.locator("[data-advance]")
                if kind == "region":
                    stale = body.get_by_role(
                        "button", name="Assault " + cmd["region"], exact=True
                    ).element_handle()
                    stale.click()
                    after = current_nonce(page)
                    stale.evaluate("(button)=>button.click()")
                    assert (
                        "stale" in page.locator("[role=status]").inner_text()
                        and current_nonce(page) == after
                    )
                elif kind == "party":
                    for checkbox in body.locator("input").all():
                        checkbox.set_checked(
                            checkbox.get_attribute("value") in cmd["ids"]
                        )
                    advance.click()
                elif kind == "event" and cmd["payer"]:
                    body.get_by_role(
                        "button", name=f"Pay {cmd['choice'] + 1} · {cmd['payer']}"
                    ).click()
                elif kind == "play" and body.locator("[data-slot]").count():
                    body.locator(f"[data-slot='{cmd['slot']}']").click()
                    target = cmd["target"] or "automatic"
                    body.locator(f"[data-target='{target}']").click()
                elif kind == "end" and body.locator("[data-slot]").count():
                    body.get_by_role("button", name="End turn", exact=True).click()
                else:
                    advance.click()
                assert current_nonce(page) != before
            check_screen()
            visited.add(current_screen(page))
            shown = json.loads(page.locator("[data-screen] details pre").first.text_content())
            wanted = {
                k: r[k]
                for k in (
                    "cmd",
                    "events",
                    "outcome",
                    "pending",
                    "resources",
                    "skips",
                    "conquered",
                )
                if k in r
            }
            if wanted["cmd"]["kind"] == "play":
                wanted["cmd"] = dict(kind="play", target=wanted["cmd"]["target"])
            if "events" in wanted:
                wanted["events"] = [e.copy() for e in wanted["events"] if e["type"] not in ("draw","discard")]
                for e in wanted["events"]:
                    if "hpRaw" in e:
                        for k in ("hp","healing","damage"):
                            e[k+"Display"] = e[k+"Raw"]/1000
            if shown != wanted:
                raise AssertionError(
                    f"{name} decision {i} expected {wanted}, observed {shown}"
                )
            if any(ev.get("tier") == 2 for ev in r.get("events", [])):
                upgraded = True
            if r["cmd"]["kind"] == "route" and not BUILD_MODE:
                with page.expect_navigation(wait_until="networkidle"):
                    page.get_by_role("button", name="Save and reload (DEV)").click()
                page.wait_for_selector("[data-screen=campaign-map]")
        if name == "loss":
            assert (
                current_screen(page) == "game-over" and trace[-1]["outcome"] == "defeat"
            )
        else:
            assert (
                upgraded
                and trace[-1]["outcome"] == "victory"
                and (WALK_SCREENS - {"main-menu"}).issubset(visited)
            )
        print(
            f"    {name} seed {route['seed']} · {len(trace)} receipts · stale rejected · {trace[-1]['outcome']} · upgraded play {upgraded}",
            flush=True,
        )


def tempo_walk(page: Page, base_url: str) -> None:
    """Use visible controls only. Click once per real decision including passes."""
    def button(name):
        return page.get_by_role("button", name=name, exact=True)

    def shot(name):
        page.screenshot(path=str(BASELINE_DIR / ("tempo-"+name+".png")),full_page=True)

    def go(seed,profile="tempo"):
        page.goto(f"{base_url}?seed={seed}&profile={profile}&replay=1",wait_until="networkidle")
        page.locator("[data-advance]").click()

    def primary():
        page.locator("[data-advance]").evaluate("b=>{if(b.disabled) throw Error('disabled'); b.click()}")
        details=page.locator("details pre").first.text_content()
        assert '"copies"' not in details and '"copy"' not in details and '"refill"' not in details

    def reload():
        with page.expect_navigation(wait_until="networkidle"):
            button("Save and reload (DEV)").click()
        page.wait_for_selector("[data-screen]")
        assert "replay" in page.locator("[data-screen]").inner_text()

    go(12345)
    primary();primary()
    assert "assuming later passes" in page.locator("[data-screen]").inner_text()
    shot("hazard");reload()
    primary()
    assert "Brace" in page.locator("[data-advance]").inner_text()
    primary();reload()
    primary();primary()
    assert "Confirm impact" in page.locator("[data-advance]").inner_text()
    shot("impact");reload();primary()
    assert "Continue" in page.locator("[data-advance]").inner_text()
    go(1)
    upgraded=False
    for i in range(1,300):
        primary()
        if i==5:
            text=page.locator("[data-screen]").inner_text()
            assert "attack" in text and "support" in text
            shot("hidden")
            reveal=button("Reveal · enemy-1:vanguard_shore_1565")
            reveal.click()
            assert not reveal.count()
            shot("reveal")
            reload()
            assert not reveal.count()
            page.locator('[data-slot="1"]').click()
            reload()
            button("Cancel").click()
        if i==35:
            assert current_screen(page)=="campaign-map"
            reload();shot("crossing")
        if i==49:
            receipt=json.loads(page.locator("details pre").first.text_content())
            upgraded=any(e.get("tier")==2 for e in receipt["events"])
            assert upgraded
            shot("upgrade")
        if current_screen(page)=="game-over":break
    assert upgraded and page.locator("[data-screen] .gui-panel__title").first.text_content()=="Victory", (i,page.locator("[data-screen]").inner_text()[:300])
    shot("victory")
    print("    tempo earned victory, saved crossing, tier two, reveal, hazard and selection restored",i)
    go(88)
    button("Assault region-6").click()
    for box in page.locator("[data-screen] input").all():
        box.set_checked(box.get_attribute("value")=="starter-1")
    primary()
    page.get_by_role("button", name="Pay 3 · starter-1").click()
    for _ in range(100):
        if current_screen(page)=="game-over":break
        if button("End turn").count():button("End turn").click()
        else:primary()
    assert page.locator("[data-screen] .gui-panel__title").first.text_content()=="Defeat"
    shot("defeat")
    print("    tempo solo passes through genuine defeat")
    go(1,"tough")
    for _ in range(5):primary()
    assert "Reveal" in page.locator("[data-screen]").inner_text()
    shot("tough")


def capture_card_gallery(
    context,
    base_url: str,
    origin: str,
    captured: set[str],
    errors: list[str],
    off_origin: list[str],
) -> None:
    """Reach the DEV-only card-gallery route on a FRESH page.

    The gallery is a standalone showcase with no dependency on the campaign
    walk, but capturing it off the walked page is non-deterministic: the walk
    leaves pending timers/promises in the page that perturb the gallery's
    async JSON fetch + render. A fresh page in the same browser context
    isolates the gallery's render from that residue and produces a deterministic
    baseline (the same one a standalone render produces). The dev hook only
    exists in a DEV build, which is what the harness serves.

    The gallery renders asynchronously (it fetches the shared card JSON), so
    after triggering the hook we wait for the Holdfast cards to mount, assert
    the complete JSON-backed mixed-source composition, exercise selection, then capture the dark-fantasy
    baseline."""
    if "card-gallery" in captured:
        return
    page = context.new_page()
    try:
        page.on(
            "console",
            lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type == "error" else None,
        )
        page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        page.on("requestfinished", lambda r: off_origin.append(r.url) if is_off_origin(r.url, origin) else None)
        page.on("requestfailed", lambda r: off_origin.append(f"FAILED {r.url}"))

        page.goto(base_url, wait_until="networkidle")
        page.wait_for_selector("[data-screen='main-menu']", timeout=15000)
        page.evaluate("document.fonts.ready")
        page.wait_for_timeout(400)
        page.evaluate(
            "window.__holdfast && window.__holdfast.showCardGallery "
            "&& window.__holdfast.showCardGallery()"
        )
        page.wait_for_selector("[data-screen='card-gallery'] .hf-card", timeout=10000)
        page.wait_for_function(
            "() => Array.from(document.querySelectorAll('.hf-gallery__catalog .hf-card__effect-icon'))"
            ".every((image) => image.complete && image.naturalWidth > 0)",
            timeout=10000,
        )
        page.wait_for_function(
            "() => {"
            " const image = document.querySelector('.hf-card-back__emblem image');"
            " const href = image && image.getAttribute('href');"
            " return Boolean(href) && performance.getEntriesByName(new URL(href, document.baseURI).href).length > 0;"
            "}",
            timeout=10000,
        )
        assert_card_gallery(page, errors)
        assert_gallery_interaction(page, errors)
        prepare_gallery_contact_sheet(page, errors)
        page.wait_for_timeout(SETTLE_MS)
        assert_framework(page, "card-gallery", errors)
        capture(page, SCREEN_MAP["card-gallery"], errors, full_page=True)
        captured.add("card-gallery")
    finally:
        page.close()


def assert_card_gallery(page: Page, errors: list[str]) -> None:
    """Assert the complete v2 gallery's semantic, art-source, and geometry contract."""
    state = page.evaluate(
        r"""() => {
            const catalog = document.querySelector('.hf-gallery__catalog');
            const gallery = document.querySelector('.hf-gallery');
            const cards = Array.from(catalog?.querySelectorAll('.hf-card[data-card-id]') || []);
            const ids = cards.map((card) => card.getAttribute('data-card-id'));
            const art = cards.map((card) => card.querySelector('.hf-card-art'));
            const artImages = art.map((scene) => scene?.querySelector('.hf-card-art__motif')?.getAttribute('href') || '');
            const effects = Array.from(catalog?.querySelectorAll('.hf-card__effect') || []);
            const effectImages = effects.map((row) => row.querySelector('img')?.getAttribute('src') || '');
            const resolveColorToken = (owner, token) => {
                const probe = document.createElement('span');
                probe.style.color = `var(${token})`;
                owner.appendChild(probe);
                const color = getComputedStyle(probe).color;
                probe.remove();
                return color;
            };
            const paintLayerClasses = [
                'hf-card-art__sky',
                'hf-card-art__glow',
                'hf-card-art__ground',
                'hf-card-art__motif',
                'hf-card-art__vignette',
            ];
            const within = (inner, outer) => {
                const a = inner.getBoundingClientRect();
                const b = outer.getBoundingClientRect();
                return a.left >= b.left - 1 && a.top >= b.top - 1
                    && a.right <= b.right + 1 && a.bottom <= b.bottom + 1;
            };
            const semanticSelectors = [
                '.gui-card__header', '.hf-card__art', '.hf-card__type',
                '.hf-card__rules', '.gui-card__footer', '.hf-card__stat-value',
            ];
            const clippedCards = cards.filter((card) => {
                if (card.scrollWidth > card.clientWidth + 1 || card.scrollHeight > card.clientHeight + 1) return true;
                const cardBox = card.getBoundingClientRect();
                const galleryBox = gallery?.getBoundingClientRect();
                if (!galleryBox || cardBox.left < galleryBox.left - 1 || cardBox.right > galleryBox.right + 1) return true;
                return semanticSelectors.some((selector) =>
                    Array.from(card.querySelectorAll(selector)).some((node) =>
                        node.scrollWidth > node.clientWidth + 1
                        || node.scrollHeight > node.clientHeight + 1
                        || !within(node, card)
                    )
                );
            }).map((card) => card.getAttribute('data-card-id'));
            const foregroundMismatches = cards.flatMap((card) => {
                const guiText = resolveColorToken(card, '--gui-text');
                const accent = resolveColorToken(card, '--card-accent');
                return ['.hf-card__type', '.hf-card__rules', '.hf-card__stat-value']
                    .flatMap((selector) => Array.from(card.querySelectorAll(selector)))
                    .filter((node) => {
                        const color = getComputedStyle(node).color;
                        return color !== guiText || color === accent;
                    }).map((node) => `${card.getAttribute('data-card-id')}:${node.className}`);
            });
            const ratioFailures = cards.filter((card) => {
                const box = card.getBoundingClientRect();
                const ratio = box.width / box.height;
                return ratio < 0.60 || ratio > 0.64;
            }).map((card) => card.getAttribute('data-card-id'));
            const artRatioFailures = cards.filter((card) => {
                const box = card.querySelector('.hf-card__art')?.getBoundingClientRect();
                if (!box || box.height === 0) return true;
                const ratio = box.width / box.height;
                return ratio < 0.88 || ratio > 1.12;
            }).map((card) => card.getAttribute('data-card-id'));
            const layerFailures = art.filter((scene) => {
                const painted = Array.from(scene?.children || [])
                    .filter((node) => node.tagName.toLowerCase() !== 'defs');
                return painted.length !== paintLayerClasses.length
                    || painted.some((node, index) => !node.classList.contains(paintLayerClasses[index]));
            }).length;
            const compositionFailures = art.filter((scene) => {
                const motif = scene?.querySelector('.hf-card-art__motif');
                const ground = scene?.querySelector('.hf-card-art__ground');
                if (!motif || !ground) return true;
                const motifY = Number(motif.getAttribute('y'));
                const motifHeight = Number(motif.getAttribute('height'));
                const coordinates = Array.from(
                    (ground.getAttribute('d') || '').matchAll(/-?\d+(?:\.\d+)?/g),
                    ([value]) => Number(value),
                );
                const groundYs = coordinates.filter((_, index) => index % 2 === 1 && coordinates[index] < 400);
                const groundPeak = Math.min(...groundYs);
                return groundYs.length === 0
                    || groundYs.some((value) => !Number.isFinite(value))
                    || groundPeak < 320
                    || Math.abs((motifY + motifHeight / 2) - 172) > 1
                    || motifHeight < 304;
            }).length;
            const axes = (cardId) => {
                const scene = catalog?.querySelector(`[data-card-id='${cardId}'] .hf-card-art`);
                const ground = Array.from(scene?.querySelector('.hf-card-art__ground')?.classList || [])
                    .find((name) => name.startsWith('hf-card-art__ground--')) || '';
                return [scene?.getAttribute('data-palette') || '', ground, scene?.getAttribute('data-motif') || ''];
            };
            const attackA = axes('arcane_strike_01');
            const attackB = axes('immolate_01');
            const cardBack = document.querySelector('.hf-gallery__card-back .hf-card-back');
            const backEmblem = cardBack?.querySelector('.hf-card-back__emblem image');
            const frontAccent = cards[0] ? resolveColorToken(cards[0], '--card-accent') : '';
            const backBorder = cardBack ? getComputedStyle(cardBack).borderColor : '';
            const backField = cardBack?.querySelector('.hf-card-back__pattern')
                ? getComputedStyle(cardBack.querySelector('.hf-card-back__pattern')).color : '';
            const backEmblemColor = cardBack?.querySelector('.hf-card-back__emblem')
                ? getComputedStyle(cardBack.querySelector('.hf-card-back__emblem')).color : '';
            return {
                declaredCount: catalog?.getAttribute('data-gallery-card-count') || '',
                cardCount: cards.length,
                uniqueCount: new Set(ids).size,
                svgArtCount: artImages.filter((href) => href.match(/\/assets\/card-icons\/.+\.svg$/)).length,
                pngArtCount: artImages.filter((href) => href.match(/\/assets\/card-icons\/.+\.png$/)).length,
                effectCount: effects.length,
                missingEffectSymbols: effectImages.filter((href) => !href.match(/\/assets\/card-icons\/.+\.svg$/)).length,
                unloadedEffectSymbols: effects.filter((row) => {
                    const image = row.querySelector('img');
                    return !image || !image.complete || image.naturalWidth <= 0;
                }).length,
                layerFailures,
                compositionFailures,
                foregroundMismatches,
                ratioFailures,
                artRatioFailures,
                clippedCards,
                galleryHorizontalOverflow: !gallery || gallery.scrollWidth > gallery.clientWidth + 1,
                attackAxesDistinct: attackA.every((value, index) => value !== attackB[index]),
                costThree: catalog?.querySelector("[data-card-id='sweeping_blade_01'] .hf-card-badge--cost text")?.textContent || '',
                catalogShine: catalog?.querySelectorAll('.hf-card--shine').length || 0,
                exemplarShine: document.querySelectorAll('.hf-gallery__pair .hf-card--shine').length,
                exemplarTier: document.querySelector('.hf-gallery__pair .hf-card--shine')?.getAttribute('data-upgrade-tier') || '',
                cardBackCount: document.querySelectorAll('.hf-gallery__card-back .hf-card-back').length,
                cardBackRasterCount: cardBack?.querySelectorAll("img[src$='.png'], image[href$='.png']").length ?? -1,
                cardBackPattern: cardBack?.querySelectorAll('.hf-card-back__pattern').length ?? 0,
                cardBackEmblem: cardBack?.querySelectorAll('.hf-card-back__emblem').length ?? 0,
                cardBackEmblemUrl: backEmblem?.getAttribute('href') || '',
                cardBackEmblemMode: backEmblem?.getAttribute('data-runic-mode') || '',
                cardBackPaletteDistinct: [
                    frontAccent, backBorder, backField, backEmblemColor,
                ].every(Boolean) && new Set([
                    frontAccent, backBorder, backField, backEmblemColor,
                ]).size === 4,
            };
        }"""
    )
    expected = {
        "declaredCount": "21",
        "cardCount": 21,
        "uniqueCount": 21,
        "svgArtCount": 20,
        "pngArtCount": 1,
        "missingEffectSymbols": 0,
        "unloadedEffectSymbols": 0,
        "layerFailures": 0,
        "compositionFailures": 0,
        "foregroundMismatches": [],
        "ratioFailures": [],
        "artRatioFailures": [],
        "clippedCards": [],
        "galleryHorizontalOverflow": False,
        "attackAxesDistinct": True,
        "costThree": "3",
        "catalogShine": 0,
        "exemplarShine": 1,
        "exemplarTier": "2",
        "cardBackCount": 1,
        "cardBackRasterCount": 0,
        "cardBackPattern": 1,
        "cardBackEmblem": 1,
        "cardBackEmblemUrl": "/assets/card-icons/arcane_burst.svg",
        "cardBackEmblemMode": "rune",
        "cardBackPaletteDistinct": True,
    }
    for key, value in expected.items():
        if state[key] != value:
            errors.append(f"card-gallery check failed: {key}={state[key]!r} (expected {value!r})")
            print(f"    GALLERY-FAIL  {key}={state[key]!r}")
    if state["effectCount"] <= 0:
        errors.append("card-gallery check failed: no effect rows")
        print("    GALLERY-FAIL  no effect rows")
    if not any(error.startswith("card-gallery check failed") for error in errors):
        print("    GALLERY-OK    catalog, five layers, mixed art, geometry, text, back, cost, and shine verified")


def prepare_gallery_contact_sheet(page: Page, errors: list[str]) -> None:
    """Expand only the gallery capture into one deterministic 1440-wide sheet."""
    state = page.evaluate(
        r"""() => {
            const gallery = document.querySelector('.hf-gallery');
            const shell = gallery?.closest('.gui-shell');
            const main = gallery?.closest('.gui-shell__main');
            if (!gallery || !shell || !main) return null;

            document.documentElement.style.height = 'auto';
            document.documentElement.style.overflow = 'visible';
            document.body.style.height = 'auto';
            document.body.style.overflow = 'visible';
            shell.style.minHeight = '0';
            shell.style.height = 'auto';
            main.style.overflow = 'visible';
            main.style.height = 'auto';
            gallery.setAttribute('data-capture-full', 'true');
            gallery.style.setProperty('height', 'auto', 'important');
            gallery.style.setProperty('overflow', 'visible', 'important');

            const bottom = Math.ceil(gallery.getBoundingClientRect().bottom + 24);
            return { width: document.documentElement.clientWidth, height: Math.max(900, bottom) };
        }"""
    )
    if not state:
        errors.append("card-gallery contact sheet failed: gallery shell not found")
        return
    page.set_viewport_size({"width": 1440, "height": state["height"]})
    coverage = page.evaluate(
        r"""() => {
            const gallery = document.querySelector('.hf-gallery');
            const catalogCards = Array.from(document.querySelectorAll('.hf-gallery__catalog .hf-card'));
            const upgraded = document.querySelector('.hf-gallery__pair .hf-card--shine');
            const back = document.querySelector('.hf-gallery__card-back .hf-card-back');
            const required = [...catalogCards, upgraded, back].filter(Boolean);
            const pageBottom = Math.ceil(document.documentElement.scrollHeight);
            return {
                width: document.documentElement.clientWidth,
                pageHeight: pageBottom,
                catalogCards: catalogCards.length,
                covered: required.every((node) => node.getBoundingClientRect().bottom <= pageBottom + 1),
                upgraded: Boolean(upgraded),
                back: Boolean(back),
            };
        }"""
    )
    expected = {"width": 1440, "catalogCards": 21, "covered": True, "upgraded": True, "back": True}
    for key, value in expected.items():
        if coverage[key] != value:
            errors.append(
                f"card-gallery contact sheet failed: {key}={coverage[key]!r} (expected {value!r})"
            )
    if coverage["pageHeight"] <= 900:
        errors.append(
            f"card-gallery contact sheet failed: pageHeight={coverage['pageHeight']!r} is not full-height"
        )
    if not any(error.startswith("card-gallery contact sheet failed") for error in errors):
        print(
            "    CONTACT-OK    1440-wide full-height sheet covers 21 cards, upgraded exemplar, and back"
        )


def assert_gallery_interaction(page: Page, errors: list[str]) -> None:
    """Exercise a real selectable card and restore it before the baseline capture."""
    card = page.locator(".hf-gallery__catalog .hf-card[role='button']").first
    before = card.get_attribute("aria-pressed")
    card.click()
    selected = card.get_attribute("aria-pressed")
    card.click()
    restored = card.get_attribute("aria-pressed")
    # Clicking leaves Chromium's pointer over the first card. Clear that real
    # hover state and let the card transition settle before hashing pixels.
    page.mouse.move(0, 0)
    page.wait_for_timeout(SETTLE_MS)
    if (before, selected, restored) != ("false", "true", "false"):
        errors.append(
            "card-gallery interaction failed: "
            f"aria-pressed sequence={(before, selected, restored)!r}"
        )
        print(f"    GALLERY-FAIL  interaction={(before, selected, restored)!r}")
    else:
        print("    INTERACT-OK   card selection toggles and restores")


# =============================================================================
# Network guards
# =============================================================================


def is_off_origin(url: str, origin: str) -> bool:
    """True if a request URL is off-origin (relative to the dev server)."""
    try:
        parsed = urlparse(url)
        if parsed.scheme not in ("http", "https", "ws", "wss"):
            return False
        return parsed.netloc != origin
    except Exception:
        return False


# =============================================================================
# Built-output acceptance gate
# =============================================================================


def run_build_mode() -> int:
    """Built-output acceptance gate: build, serve dist/ via vite preview, walk
    the stepper screens, and assert (1) the dark-fantasy skin is applied, (2)
    zero asset requests return 4xx/5xx, (3) zero non-origin requests, and (4)
    zero console/page errors. The dev-mode capture stays separate; this mode
    captures no screenshots — it is a pass/fail gate proving the build, not just
    the dev server, serves the skin."""
    errors: list[str] = []
    failed_responses: list[tuple[int, str]] = []
    off_origin: list[str] = []

    try:
        run_build()
    except RuntimeError as exc:
        print(f"\nFAIL: {exc}")
        return 1

    port = free_port()
    base_url = f"http://127.0.0.1:{port}{BASE_PATH}"
    origin = f"127.0.0.1:{port}"
    server = start_preview_server(port)
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True)
            context = browser.new_context(viewport=VIEWPORT)
            page = context.new_page()

            page.on(
                "console",
                lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type == "error" else None,
            )
            page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
            # Asset gate (spec literal): fail on any 4xx/5xx response. Under
            # vite preview a missing asset is masked as HTTP 200 text/html (SPA
            # fallback), so presence is proven separately by the content-type
            # probes below; this listener backstops real 4xx/5xx (e.g. under a
            # strict static server in the later publish step).
            def texture(response):
                if response.url.endswith("/panel-bg.webp"):
                    print("    TEXTURE", response.status, response.headers.get("content-type"), response.url)
            page.on("response", texture)
            page.on(
                "response",
                lambda r: failed_responses.append((r.status, r.url)) if r.status >= 400 else None,
            )
            page.on("requestfinished", lambda r: off_origin.append(r.url) if is_off_origin(r.url, origin) else None)
            page.on("requestfailed", lambda r: off_origin.append(f"FAILED {r.url}"))

            page.goto(base_url, wait_until="networkidle")
            page.wait_for_selector("[data-screen='main-menu']", timeout=15000)
            page.evaluate("document.fonts.ready")
            page.wait_for_timeout(400)

            assert_dark_fantasy_skin(page, errors)
            captured = set()
            walk(page, captured, errors, base_url)
            for script in (REPO_ROOT / "dist").rglob("*.js"):
                source=script.read_text()
                for term in ("showGameOver", "playerWon", "__holdfast", "showCardGallery"):
                    if term in source:
                        errors.append(f"unexpected production hook {term} in {script}")

            # Explicitly fetch a representative of every asset family (skin CSS,
            # font, theme webp, card icon) from the preview and assert each
            # returns its expected media type — not text/html, which is what
            # vite preview's SPA fallback serves for a missing file. These are
            # not otherwise exercised by the walk (no production screen renders
            # cards yet, and fonts load lazily), so this is the deterministic
            # proof that the build serves the full asset set.
            probe_results = page.evaluate(
                """async (spec) => {
                    const out = {};
                    for (const p of Object.keys(spec.probes)) {
                        const r = await fetch(spec.base + p);
                        out[p] = [r.status, r.headers.get('content-type') || ''];
                    }
                    return out;
                }""",
                {"base": base_url, "probes": BUILD_ASSET_PROBES},
            )
            for asset_path, expected_prefix in BUILD_ASSET_PROBES.items():
                status, ctype = probe_results[asset_path]
                ok = status == 200 and expected_prefix in (ctype or "").lower() and "text/html" not in (ctype or "").lower()
                if ok:
                    print(f"    ASSET-OK      {asset_path} -> {status} {ctype}")
                else:
                    errors.append(f"asset probe failed: {asset_path} -> HTTP {status} {ctype} (expected {expected_prefix}*)")
                    print(f"    ASSET-FAIL    {asset_path} -> {status} {ctype}")
            browser.close()

        missing = WALK_SCREENS - captured
        if missing:
            errors.append(f"build walk did not reach: {sorted(missing)}")
            print(f"    MISSING      {sorted(missing)}")
    finally:
        server.terminate()
        try:
            server.wait(timeout=5)
        except subprocess.TimeoutExpired:
            server.kill()

    # Asset acceptance check — the core of the gate.
    if failed_responses:
        print(f"\nASSETS: {len(failed_responses)} failed request(s) — FAIL:")
        for status, url in failed_responses[:20]:
            print(f"  {status}  {url}")
        errors.append("failed asset requests (4xx/5xx)")
    else:
        print("\nASSETS: zero failed requests")

    # Network self-containment check.
    if off_origin:
        print(f"\nNETWORK: {len(off_origin)} non-origin request(s) — FAIL:")
        for url in off_origin[:20]:
            print(f"  {url}")
        errors.append("non-origin network requests")
    else:
        print("\nNETWORK: zero non-origin requests")

    if errors:
        print(f"\nFAIL: {len(errors)} failure(s)")
        for e in errors[:30]:
            print(f"  - {e}")
        return 1

    print("\nbuild gate green")
    return 0


# =============================================================================
# Main
# =============================================================================


def main() -> int:
    if BUILD_MODE:
        return run_build_mode()
    BASELINE_DIR.mkdir(parents=True, exist_ok=True)
    port = free_port()
    base_url = f"http://127.0.0.1:{port}/"
    origin = f"127.0.0.1:{port}"
    errors: list[str] = []
    off_origin: list[str] = []

    server = start_dev_server(port)
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True)
            context = browser.new_context(viewport=VIEWPORT)
            page = context.new_page()

            # Surface console/page errors and non-origin requests.
            page.on(
                "console",
                lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type == "error" else None,
            )
            page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
            page.on("requestfinished", lambda r: off_origin.append(r.url) if is_off_origin(r.url, origin) else None)
            page.on("requestfailed", lambda r: off_origin.append(f"FAILED {r.url}"))

            page.goto(base_url, wait_until="networkidle")
            page.wait_for_selector("[data-screen='main-menu']", timeout=15000)
            # Wait for self-hosted fonts (Cinzel/MedievalSharp) and the webp
            # panel texture to finish loading so the dark-fantasy baseline is
            # deterministic across runs.
            page.evaluate("document.fonts.ready")
            page.wait_for_timeout(400)

            captured: set[str] = set()
            walk(page, captured, errors, base_url)
            tempo_walk(page,base_url)
            capture_card_gallery(context, base_url, origin, captured, errors, off_origin)

            browser.close()

        # Report any screens that were never reached.
        for step, filename in SCREENS:
            if step not in captured and not CHECK_MODE:
                errors.append(f"screen not captured: {step}")
                print(f"    MISSING      {filename}")
    finally:
        server.terminate()
        try:
            server.wait(timeout=5)
        except subprocess.TimeoutExpired:
            server.kill()

    # Network acceptance check — the self-contained contract.
    if off_origin:
        print(f"\nNETWORK: {len(off_origin)} non-origin request(s) — FAIL:")
        for url in off_origin[:20]:
            print(f"  {url}")
        errors.append("non-origin network requests")
    else:
        print("\nNETWORK: zero non-origin requests")

    # Coverage check.
    expected = {step for step, _ in SCREENS}
    missing = expected - captured
    if missing and not CHECK_MODE:
        print(f"\nCOVERAGE: missing screens: {sorted(missing)}")

    if errors:
        print(f"\nFAIL: {len(errors)} failure(s)")
        for e in errors[:30]:
            print(f"  - {e}")
        return 1

    print("\nall green")
    return 0


if __name__ == "__main__":
    sys.exit(main())
