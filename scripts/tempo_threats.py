"""Privileged observer. Never feed this information back to the policy."""

from copy import copy
from collections import Counter
from engine.plans import detached, project


def fork(b):
    other = copy(b)
    other.entities = [detached(e) for e in b.entities]
    other.active = other.entities[b.entities.index(b.active)]
    other.plans = {k: p.copy() for k, p in b.plans.items()}
    return other


def metric(b, id):
    if id not in b.plans:
        return dict(loss=0, doomed=[], ahead=[], next=None, gone=True)
    f = project(b, id, True)
    hits = [e for e in f.get("effects", []) if "hp" in e and e["delta"] <= 0]
    ahead = [a for a in f["order"] if not a.startswith("enemy-")]
    return dict(
        loss=-sum(e["delta"] for e in hits),
        doomed=[e["id"] for e in hits if e["hp"] == 0],
        ahead=ahead,
        next=f["order"][0] if f["order"] else None,
        gone=bool(f.get("reason")),
    )


def change(a, z):
    return dict(
        kill=not a["gone"] and z["gone"],
        guard=max(0, a["loss"] - z["loss"]),
        save=bool(set(a["doomed"]) - set(z["doomed"])),
        extra=bool(Counter(z["ahead"]) - Counter(a["ahead"])),
        prevent=a["loss"] > 0 and z["loss"] == 0,
    )


def observe(b, cmd, current, commit, step):
    records = current.setdefault("plans", {})

    def entry(i):
        return records[i + "@" + str(b.plans[i]["at"])]

    for i, p in b.plans.items():
        key = i + "@" + str(p["at"])
        if key not in records:
            records[key] = dict(
                actor=i,
                at=p["at"],
                play=p["play"],
                announced=project(b, i, True),
                refill=p["refill"],
                decision=False,
                option=None,
                changes=[],
                others=[],
                result="open",
                actual=None,
                reveal=p["shown"],
            )
    active = b.active
    hero = active and active.is_player
    before = {
        i: metric(b, i) for i, p in b.plans.items() if p["play"] and not p["broken"]
    }
    tracking = {i: entry(i) for i in b.plans}
    if hero:
        pending = set()
        for i, v in before.items():
            r = tracking[i]
            r["decision"] = True
            if not r["option"] and r["announced"]["category"] == "attack":
                pending.add(i)
        for c in b.legal():
            if not pending:
                break
            if c["kind"] != "play":
                continue
            test = fork(b)
            commit(test, c)
            for i in list(pending):
                z = metric(test, i)
                if (
                    any(change(before[i], z).values())
                    or before[i]["next"] != z["next"]
                    or before[i]["loss"] != z["loss"]
                ):
                    tracking[i]["option"] = dict(command=c, before=before[i], after=z)
                    pending.remove(i)
    forced = b.forced
    events = commit(b, cmd)
    if forced:
        r = next(
            x
            for x in reversed(records.values())
            if x["actor"] == active.id and x["result"] == "committed"
        )
        r["actual"] = sum(e.get("damageRaw", 0) for e in events)
        r["receipt"] = events
    for ev in events:
        if ev["type"] == "intent":
            r = tracking[ev["id"]]
            r["result"] = ev["value"]
            r["last"] = before.get(ev["id"])
    for i, a in before.items():
        if cmd["kind"] != "play":
            continue
        z = metric(b, i)
        delta = change(a, z)
        if a != z:
            tracking[i]["changes" if hero else "others"].append(
                dict(turn=b.turn, cmd=cmd, before=a, after=z, **delta)
            )
    return events


def count_plans(row, b):
    records = list(b["plans"].values())
    nonpass = [r for r in records if r["play"]]
    attacks = [r for r in nonpass if r["announced"]["category"] == "attack"]

    def altered(c):
        return c["kill"] or c["guard"] or c["extra"]

    direct = [
        r
        for r in attacks
        if any(e.get("delta", 0) < 0 for e in r["announced"].get("effects", []))
    ]
    row.update(
        damaging_windows=sum(r["decision"] for r in direct),
        damaging_options=sum(bool(r["option"]) for r in direct),
        damaging_answers=sum(any(altered(c) for c in r["changes"]) for r in direct),
        damaging_fulfilled=sum(r["actual"] is not None for r in direct),
        damaging_cancelled=sum(r["result"] != "committed" for r in direct),
        frost_attempts=sum(
            s["cmd"].get("copy", "").startswith("frost_bolt")
            and not s["actor"].startswith("enemy-")
            for s in b["steps"]
        ),
        plans=len(nonpass),
        plan_pass=len(records) - len(nonpass),
        attack_plans=len(attacks),
        damaging=sum(
            any(e.get("delta", 0) < 0 for e in r["announced"].get("effects", []))
            for r in attacks
        ),
        windows=sum(r["decision"] for r in attacks),
        options=sum(bool(r["option"]) for r in attacks),
        changed=sum(any(altered(c) for c in r["changes"]) for r in nonpass),
        answered=sum(any(altered(c) for c in r["changes"]) for r in attacks),
        extra=sum(any(c["extra"] for c in r["changes"]) for r in nonpass),
        frost=sum(
            any(
                c["extra"] and c["cmd"]["copy"].startswith("frost_bolt")
                for c in r["changes"]
            )
            for r in nonpass
        ),
        cancel=sum(r["result"] != "committed" for r in nonpass),
        fulfilled=sum(r["actual"] is not None for r in attacks),
        actual_harm=sum(r["actual"] or 0 for r in attacks),
        blocked=sum(
            r["actual"] == 0
            and any(
                e["type"] == "hp" and e["damageRaw"] == 0 and e["healingRaw"] == 0
                for e in r.get("receipt", [])
            )
            for r in attacks
        ),
        delayed_only=sum(
            r["actual"] == 0
            and not any(e["type"] == "hp" for e in r.get("receipt", []))
            for r in attacks
        ),
        saved=sum(any(c["save"] for c in r["changes"]) for r in nonpass),
        prevented=sum(any(c["prevent"] for c in r["changes"]) for r in nonpass),
        reduction=sum(max([c["guard"] for c in r["changes"]] + [0]) for r in nonpass),
        undone=sum(
            any(
                c["guard"] and c["after"]["loss"] < (r["actual"] or 0)
                for c in r["changes"]
            )
            for r in nonpass
        ),
        foe_changes=sum(bool(r["others"]) for r in nonpass),
        reveals=sum(r["reveal"] for r in records),
        refills=sum(r["refill"] is not None for r in records),
    )
