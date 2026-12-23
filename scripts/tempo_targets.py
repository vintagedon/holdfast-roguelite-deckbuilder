import csv, json, sys, gzip, collections
from pathlib import Path

directory = Path(sys.argv[1])


def traces(name):
    for line in gzip.open(directory / (name + ".jsonl.gz")):
        yield json.loads(line)


for name in sys.argv[2:]:
    count = collections.Counter()
    for t in traces(name):
        if t["seed"] > 50:
            continue
        n = [i for i, c in enumerate(t["commands"]) if c["kind"] == "complete"][2]
        count["commands"] += sum(
            c["kind"] in ("advance", "play", "end") for c in t["commands"][:n]
        )
        count[t["policy"]] += sum(x[0] < n for x in t["wrong"])
    print(name, count)
before, after = sys.argv[2:4]


def rows(n):
    return list(csv.DictReader((directory / (n + ".csv")).open()))


out = []
for a, b, x, y in zip(
    traces(before), traces(after), rows(before), rows(after), strict=True
):
    from itertools import zip_longest

    changes = [
        (i, p, q)
        for i, (p, q) in enumerate(zip_longest(a["commands"], b["commands"]))
        if p != q
    ]
    if changes:
        out.append(
            [x["seed"], x["policy"], x["win"], y["win"], len(changes), *changes[0]]
        )
with open(directory / (before + "-" + after + ".csv"), "w") as f:
    w = csv.writer(f)
    w.writerow(
        [
            "seed",
            "policy",
            "before",
            "after",
            "changed_positions",
            "first",
            "old",
            "new",
        ]
    )
    w.writerows(out)
print(len(out), "divergent", [(r[:5]) for r in out if r[2] != r[3]])
