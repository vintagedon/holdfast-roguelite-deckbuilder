"""Report matched boards, always retaining unreached starts and losses."""

import pandas as pd
from pathlib import Path
import sys


def score(r, f):
    battles = f[f.kind.isin(["stronghold", "settlement"])]
    s = battles[battles.kind == "stronghold"]
    normal = battles[battles.kind == "settlement"]
    first = s[s.ordinal == 1]
    result = dict(
        starts=len(r),
        reached=len(f),
        fights=len(battles),
        wins=int(r.win.sum()),
        losses=len(r) - r.win.sum(),
        caps=r.cap.sum(),
        silent_wins=((r.win == 1) & (r.no_foe_turn == r.fights)).sum(),
        no_play_losses=r.loss_no_hero_play.sum(),
        no_opportunity=(battles.legal_hands == 0).sum(),
        voluntary=battles.voluntary.sum(),
        first=len(first),
        exchange=first.exchange.sum(),
        both=r.first_stronghold_both_play.sum(),
        strong=len(s),
        silent_strong=(s.enemy == 0).sum(),
        normal=len(normal),
        silent_normal=(normal.enemy == 0).sum(),
        hero_zero=(battles.hero == 0).sum(),
        no_hero_plays=(battles.hero_cards == 0).sum(),
        no_enemy_plays=(battles.enemy_cards == 0).sum(),
    )
    for band, subset in [("early", s[s.ordinal < 6]), ("final", s[s.ordinal == 6])]:
        for group, x in [("all", subset), ("won", subset[subset.outcome == "victory"])]:
            prefix = f"{band}_{group}_"
            result[prefix + "n"] = len(x)
            result[prefix + "twice"] = (x.elite_actions >= 2).sum()
            for col in ["enemy", "elite"]:
                for p in [10, 50, 90]:
                    result[prefix + col + str(p)] = x[col].quantile(p / 100)
            low, high = (6, 12) if band == "early" else (8, 15)
            result[prefix + "below"] = (x.enemy < low).sum()
            result[prefix + "band"] = x.enemy.between(low, high).sum()
            result[prefix + "above"] = (x.enemy > high).sum()
    return result


def report(path, profiles):
    summary = []
    for p in profiles:
        r = pd.read_csv(path / (p + ".csv"))
        f = pd.read_csv(path / (p + "-encounters.csv"))
        assert not r.duplicated(["policy", "seed"]).any()
        for name in ["all", *r.policy.unique()]:
            a, b = (
                (r, f) if name == "all" else (r[r.policy == name], f[f.policy == name])
            )
            summary.append(dict(profile=p, policy=name, **score(a, b)))
    frame = pd.DataFrame(summary)
    frame.to_csv(path / "scorecard.csv", index=False)
    print(
        frame[frame.policy == "all"][
            [
                "profile",
                "wins",
                "caps",
                "fights",
                "silent_wins",
                "exchange",
                "no_opportunity",
                "early_won_enemy50",
                "final_won_enemy50",
            ]
        ].to_string(index=False)
    )


if __name__ == "__main__":
    report(Path(sys.argv[1]), sys.argv[2:])
