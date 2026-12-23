"""Generate privileged, reproducible policy traces and compact route digests."""

from replay import (
    compact,
    run_campaign,
    load_game_data,
    AggressiveAI,
    BalancedAI,
    DefensiveAI,
    Review,
    Pass,
)
import json, sys, hashlib
from pathlib import Path


def routes(profiles):
    for profile in profiles:
        for seed, policy in [
            (1, AggressiveAI),
            (12345, BalancedAI),
            (557, DefensiveAI),
            (88, Pass),
            (1, Review),
            (12345, Review),
        ]:
            trace = []
            r = run_campaign(
                seed, load_game_data(), policy(), profile=profile, trace=trace
            )
            yield dict(
                profile=profile,
                seed=seed,
                policy=policy.__name__,
                win=r.victory,
                trace=trace,
            )


if __name__ == "__main__":
    for r in routes(sys.argv[1:]):
        print(compact(r))
