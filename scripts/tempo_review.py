"""Make readable tables from a frozen cohort. No game code is imported."""

from pathlib import Path
import sys
import pandas as pd


def render(path):
    s = pd.read_csv(path / "scorecard.csv").merge(
        pd.read_csv(path / "responses.csv")[["profile", "policy", "changed", "plans"]],
        on=["profile", "policy"],
        validate="1:1",
    )
    print("#", path.name.capitalize(), "results\n")
    print(
        "Each seed contributes three correlated campaigns per profile. Percentages use reached encounters except clears, which use starts. A cross marks a missed bar. A dash indicates unavailable information.\n"
    )
    print(
        "| Profile | Policy | Silent forts ≤5% | Silent settlements ≤35% | No legal hand ≤2% | First exchange ≥70% | Won 1–5 ≥4 | Won 6 ≥6 | Changed plans | Clears 40–70% |"
    )
    print("|---|---|---|---|---|---|---|---|---|---|")
    for r in s.itertuples():

        def frac(n, d, lo=0, hi=100):
            if pd.isna(d) or d == 0:
                return "—"
            return f"{n:g}/{d:g} ({n / d:.1%})" + (
                "" if lo * d <= 100 * n <= hi * d else " ×"
            )

        def med(k, bar):
            n = getattr(r, k + "_won_n")
            val = getattr(r, k + "_won_enemy50")
            return (f"{val:g} (n={n})" + (" ×" if val < bar else "")) if n else "—"

        print(
            "|",
            " | ".join(
                [
                    r.profile,
                    r.policy,
                    frac(r.silent_strong, r.strong, hi=5),
                    frac(r.silent_normal, r.normal, hi=35),
                    frac(r.no_opportunity, r.fights, hi=2),
                    frac(r.exchange, r.first, lo=70),
                    med("early", 4),
                    med("final", 6),
                    frac(r.changed, r.plans),
                    frac(r.wins, r.starts, 40, 70),
                ]
            ),
            "|",
        )
    print("\n## Enemy activations\n")
    print(
        "Counts include passes. Each cell with three values lists the whole side, the elite alone and the adds alone. Quantiles are computed separately. Twice counts an elite playing on two distinct activations. Bands are 2–5, 6–12 and 8–15 respectively.\n"
    )
    f = pd.read_csv(path / "encounters.csv", low_memory=False)
    f = f[f.kind.isin(["settlement", "stronghold"])].copy()
    f["adds"] = f.enemy - f.elite
    f["band"] = "settlement"
    f.loc[f.kind == "stronghold", "band"] = "early"
    f.loc[f.ordinal == 6, "band"] = f.loc[f.ordinal == 6, "band"].replace(
        "early", "final"
    )
    rows = []
    print(
        "| Profile | Fight | Sample | Count | p10 | Median | p90 | Below / in / above | Twice |"
    )
    print("|---|---|---|---|---|---|---|---|---|")
    f = pd.concat([f, f.assign(policy="all")])
    for (p, policy, k), group in f.groupby(["profile", "policy", "band"]):
        a, b = {"settlement": (2, 5), "early": (6, 12), "final": (8, 15)}[k]
        for name, g in [("all", group), ("won", group[group.outcome == "victory"])]:
            data = dict(
                profile=p,
                policy=policy,
                kind=k,
                sample=name,
                n=len(g),
                below=(g.enemy < a).sum(),
                within=g.enemy.between(a, b).sum(),
                above=(g.enemy > b).sum(),
                twice=(g.elite_actions >= 2).sum(),
            )
            values = []
            for q in [10, 50, 90]:
                line = []
                for key in ["enemy", "elite", "adds"]:
                    n = g[key].quantile(q / 100)
                    data[key + str(q)] = n
                    line.append(f"{n:g}")
                values.append(" / ".join(line) if k != "settlement" else line[0])
            rows.append(data)
            if policy == "all":
                print(
                    "|",
                    p,
                    "|",
                    k,
                    "|",
                    name,
                    "|",
                    len(g),
                    "|",
                    " | ".join(values),
                    "|",
                    data["below"],
                    "/",
                    data["within"],
                    "/",
                    data["above"],
                    "|",
                    data["twice"] if k != "settlement" else "—",
                    "|",
                )
    pd.DataFrame(rows).to_csv(path / "bands.csv", index=False)
    print("\n## Paired runs\n")
    print(
        "All comparisons retain both campaigns. A route difference includes an earlier stop. Command comparisons use zero-based positions including Begin. The same initial seed can lead to later differences in route, party, deck or stream.\n"
    )
    pairs = pd.read_csv(path / "paired.csv")
    pairs = pd.concat([pairs, pairs.assign(policy="all")])
    print(
        "| Baseline | Profile | Starts | Same opening | Different commands | Different routes | New wins | Lost wins |"
    )
    print("|---|---|---|---|---|---|---|---|")
    rows = []
    for (p, policy, base), g in pairs.groupby(["profile", "policy", "baseline"]):
        row = dict(
            baseline=base,
            profile=p,
            starts=len(g),
            matched=g.same_opening.sum(),
            changed=(g.unequal_positions > 0).sum(),
            diverged=(g.route != g.prior_route).sum(),
            gained=(g.delta_win > 0).sum(),
            lost=(g.delta_win < 0).sum(),
        )
        if policy == "all":
            print("|", " | ".join(map(str, row.values())), "|")
        rows.append(dict(policy=policy, **row))
    pd.DataFrame(rows).to_csv(path / "contrasts.csv", index=False)
    print(
        "\n[Per-policy bands](bands.csv) · [Paired changes](contrasts.csv) · [Every start](campaigns.csv) · [Every encounter](encounters.csv) · [First differing commands](paired.csv) · [Slot and region](strata.csv) · [Response details](responses.csv) · [Hazards](hazards.csv) · [Timing](times.csv) · [Exceptions](exceptions.csv)"
    )


if __name__ == "__main__":
    render(Path(sys.argv[1]))
