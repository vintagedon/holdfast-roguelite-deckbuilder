"""Produce independent, command-granularity records with the Python simulator."""

import argparse
import hashlib
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "simulation"))
from agents.heuristics import AggressiveAI, BalancedAI, DefensiveAI
from campaign.loader import load_game_data
from campaign.runner import LIVE_WORLD, run_campaign


def compact(x):
    return json.dumps(x, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def audit(data, out):
    for strategy in (AggressiveAI, DefensiveAI, BalancedAI):
        for seed in range(1, 51):
            trace = []
            run_campaign(
                seed, data, strategy(), trace=trace, limit=1, audit_policy=True
            )
            out.write(
                compact(
                    dict(policy=strategy.__name__.lower()[:-2], seed=seed, trace=trace)
                )
                + "\n"
            )


class Review(AggressiveAI):
    """Choose the first legal upgrade in catalogue order, skip pending pairs when funded."""

    accept_pending = False

    def select_card_upgrade(self, cards, trees, prior, state):
        for cid in cards:
            have = prior.get(cid, [])
            for key, node in trees[cid].items():
                if (
                    node.tier == len(have) + 1
                    and (not node.prerequisite or node.prerequisite in have)
                    and not set(node.exclusions) & set(have)
                ):
                    return cid, key


class Attrition(Review):
    def select_region(self, state, data):
        return state.region_states[-1]


class Pass(Attrition):
    def select_party(self, state, data, region):
        return state.roster[:1]

    def select_card(self, *args):
        return None


def routes():
    for name, seed, policy in [
        ("crossing", 1, Review),
        ("default", 12345, Review),
        ("casualty", 88, Review),
        ("attrition", 557, Attrition),
        ("loss", 88, Pass),
        ("controlled", 1, Review),
        ("balanced15", 15, BalancedAI),
        ("balanced42", 42, BalancedAI),
    ]:
        root = Path(__file__).resolve().parents[1]
        data = load_game_data(root / "data", root / "mods/default/flavor")
        if name == "controlled":
            data.world_deck = [w for w in data.world_deck if w.id in LIVE_WORLD]
        trace = []
        player = policy()
        if name.startswith("balanced"):
            # These two historical fixtures recorded the old support fallback.
            # Replay the explicit recipient, while audit() checks live suggestions.
            original = json.loads((root/"game/src/sim/__fixtures__/routes.json").read_text())
            commands = next(r["commands"] for r in original if r["name"] == name)
            choose = player.select_card
            def historical(caster, cards, allies, foes):
                proposal = choose(caster, cards, allies, foes)
                if proposal and len(trace) < len(commands):
                    cmd = commands[len(trace)]
                    if cmd.get("target"):
                        return proposal[0], [e for e in allies+foes if e.id == cmd["target"]]
                return proposal
            player.select_card = historical
        run_campaign(
            seed,
            data,
            player,
            limit=1 if name == "attrition" or name.startswith("balanced") else 2,
            trace=trace,
        )
        # Stop after the first resolved region-two fight with a live upgraded play.
        used = False
        for i, r in enumerate(trace):
            if r["conquered"] == 1 and any(
                e.get("tier", 0) > 0 for e in r.get("events", [])
            ):
                used = True
            if used and r.get("outcome"):
                trace = trace[: i + 1]
                break
        yield dict(name=name, seed=seed, trace=trace)


def fixtures(out):
    small = []
    for route in routes():
        if out:
            out.write(compact(route) + "\n")
        trace = route.pop("trace")
        small.append(
            dict(
                **route,
                commands=[r["cmd"] for r in trace],
                frames=[hashlib.sha256(compact(r).encode()).hexdigest() for r in trace],
            )
        )
    path = Path(__file__).resolve().parents[1] / "game/src/sim/__fixtures__/routes.json"
    path.write_text("[\n" + ",\n".join(compact(r) for r in small) + "\n]\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--routes", action="store_true")
    args = parser.parse_args()
    if args.routes:
        fixtures(sys.stdout)
    else:
        audit(load_game_data(), sys.stdout)
