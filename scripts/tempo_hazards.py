"""Bound avoidable impact on discovery boards only. Holdout analysis uses saved forecasts."""

from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from copy import copy, deepcopy
from pathlib import Path
from unittest.mock import patch
import csv, sys, multiprocessing
from tempo import AggressiveAI, BalancedAI, DefensiveAI, runner, load_game_data, compact
from engine import encounters
from engine.plans import detached
from engine.hazard import forecast
from models.enums import Stat


def minimum(b):
    """Search all surviving lines, folding interchangeable copies. Stop only at zero."""
    if not b.active:
        if b.legal()[0]["kind"] == "impact":
            events = b.commit(dict(kind="impact"))
            return sum(e.get("damageRaw", 0) for e in events), [{"kind": "impact"}]
        b.commit(dict(kind="advance"))
        loss, cmds = minimum(b)
        return loss, [dict(kind="advance"), *cmds]
    best = None
    seen = set()
    for cmd in b.legal():
        # Each observed entrant survives a pass. No opponents, redraws or
        # combat debuffs exist here. Pure healing, Power and Speed cannot
        # lower impact or unlock a defensive play. Include upgraded grants.
        if cmd["kind"] == "play" and not any(
            term.stat in (Stat.Defense, Stat.Energy)
            for term in b.card(cmd["copy"]).effects
        ):
            continue
        key = (cmd["kind"], cmd.get("copy", "").split("#")[0], cmd.get("target"))
        if key in seen:
            continue
        seen.add(key)
        z = copy(b)
        z.entities = [detached(a) for a in b.entities]
        z.active = z.entities[b.entities.index(b.active)]
        z.hazard = deepcopy(b.hazard)
        z.environment = copy(b.environment)
        z.rng = copy(b.rng)
        z.commit(cmd)
        loss, cmds = minimum(z)
        if best is None or loss < best[0]:
            best = loss, [cmd, *cmds]
            if not loss:
                break
    return best


def audit(item):
    (profile, policy, seed), wanted = item
    assert 1 <= seed <= 100
    results = []
    ordinary = encounters.run_battle

    def check(b, *args, **kw):
        if not b.hazard or b.key not in wanted:
            return ordinary(b, *args, **kw)
        assert all(r["after"] > 0 for r in forecast(b))
        initial = deepcopy(b)
        result = ordinary(b, *args, **kw)
        actual = wanted.pop(b.key)
        loss, cmds = minimum(deepcopy(initial))
        events = [e for cmd in cmds for e in initial.commit(cmd)]
        assert 0 <= loss <= actual and initial.outcome == "victory"
        assert loss == sum(
            e.get("damageRaw", 0) for e in events if e["type"] == "pulse"
        )
        assert all(a.is_alive for a in initial.entities)
        results.append(
            dict(
                profile=profile,
                policy=policy,
                seed=seed,
                key=b.key,
                pattern=b.hazard["pattern"],
                actual=actual,
                minimum=loss,
                commands=cmds,
            )
        )
        return result

    policies = {c.__name__: c for c in [AggressiveAI, BalancedAI, DefensiveAI]}
    with patch.object(encounters, "run_battle", check):
        runner.run_campaign(seed, load_game_data(), policies[policy](), profile=profile)
    assert not wanted
    return results


if __name__ == "__main__":
    groups = defaultdict(dict)
    with (Path(sys.argv[1]) / "encounters.csv").open() as f:
        for row in csv.DictReader(f):
            if int(row.get("impact") or 0):
                key = row["profile"], row["policy"], int(row["seed"])
                groups[key]["/".join(row[k] for k in ["seed", "region", "slot"])] = int(
                    row["impact"]
                )
    with ProcessPoolExecutor(6, mp_context=multiprocessing.get_context("fork")) as pool:
        for lines in pool.map(audit, groups.items()):
            for line in lines:
                print(compact(line), flush=True)
