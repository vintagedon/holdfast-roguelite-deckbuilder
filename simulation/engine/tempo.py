"""Opt-in rules. All changes target fresh generated objects or deployed copies."""

import json
import random
from pathlib import Path
from models.enums import Operation, Stat
from models.modifier import STAT_SCALE as SCALE
from engine.stats import calculate_stat

CONFIG = json.loads(
    (Path(__file__).resolve().parents[2] / "data/tempo.json").read_text()
)


def enabled(profile, step):
    return CONFIG["profiles"].index(profile) >= CONFIG["profiles"].index(step)


def stream(*parts):
    key = 2166136261
    for c in "/".join(map(str, parts)).encode("ascii"):
        key = ((key ^ c) * 16777619) & 0xFFFFFFFF
    return random.Random(key)


def configure(region, registry, profile, seed):
    if not enabled(profile, "speed"):
        return
    if enabled(profile, "floor"):
        for m in region.modifier_stack:
            if m.stat == Stat.Energy and m.operation == Operation.FLAT_SUB:
                m.value = min(m.value, CONFIG["terrain"] * SCALE)
    for i, enc in enumerate(region.encounters):
        for j, id in enumerate(getattr(enc, "enemies", [])):
            e = registry[id]
            rng = stream(seed, region.id, i, j, "speed")
            stats = e.base_stats
            stats[Stat.Speed] = (
                rng.randint(*CONFIG["bands"][e.ai_heuristic_tag]) * SCALE
            )
            if profile == "tough" and e.is_elite:
                n, d = CONFIG["elite"]
                stats[Stat.HP] = stats[Stat.HP] * n // d


def offset(raw):
    return CONFIG["energy"][raw // SCALE] * SCALE - raw


def refresh(e, profile):
    base = e.base_stats[Stat.Energy]
    all_terms = e.active_modifiers
    ordinary = calculate_stat(base, all_terms, Stat.Energy)
    if not enabled(profile, "floor"):
        return ordinary, 0
    stable = [
        m
        for m in all_terms
        if getattr(m, "scope", None) in ("trait", "world", "outpost", "region")
    ]
    gap = max(0, CONFIG["floor"] * SCALE - calculate_stat(base, stable, Stat.Energy))
    return max(0, ordinary + gap), gap
