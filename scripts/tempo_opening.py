"""Compare starter rush and blocked terrain with identical opening policy."""

from tempo import measure, AggressiveAI, compact, json
from engine.tempo import CONFIG

for seed in [1, 557]:
    for p in ["control", "speed", "floor", "energy"]:
        c, rows, t = measure((seed, AggressiveAI, p))
        fights = [x for x in rows if x["ordinal"] == 1 and x["kind"] != "event"]
        for row, b in zip(fights, json.loads(t)["battles"]):
            print(
                compact(
                    dict(
                        seed=seed,
                        profile=p,
                        slot=row["kind"],
                        actors=b["actors"],
                        hands=[
                            [
                                s["events"][0]["id"],
                                s.get("energy"),
                                s.get("shortfall"),
                                s.get("legal"),
                            ]
                            for s in b["steps"]
                            if "ticks" in s
                        ],
                    )
                )
            )
