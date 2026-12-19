"""One preparation per living entrant. Forecast assumes all later heroes pass."""

from engine.actions import start, expire, play_card, grant, hp_event
from engine.plans import detached
from engine.tempo import stream, CONFIG
from engine.turn_order import get_current_stat as stat
from models.enums import Stat, Operation, Target
from models.modifier import Modifier

RULE = CONFIG["hazard"]


def setup(key, level, clock, entities):
    pattern = "focused" if clock.remaining % 2 else "spread"
    ids = [a.id for a in entities if a.is_alive]
    clock.terms = []
    clock.remaining = 1
    return dict(
        pattern=pattern,
        hit=(RULE[pattern] + RULE["perLevel"] * level) * 1000,
        target=stream(key, "hazard").choice(ids)
        if pattern == "focused" and ids
        else None,
        queue=ids,
        played=False,
    )


def brace(caster, target, events):
    m = Modifier(
        stat=Stat.Defense,
        operation=Operation.FLAT_ADD,
        value=RULE["brace"] * 1000,
        duration=-1,
        target=Target.ALLY_SINGLE,
    )
    term = grant(target, target.active_modifiers, m, "hazard", "brace", 0, caster.id)
    events.append(dict(type="grant", id=target.id, term=term.model_dump()))


def forecast(b, cmd=None):
    h = b.hazard
    actors = [detached(a) for a in b.entities]
    find = lambda id: next(e for e in actors if e.id == id)
    if b.active:
        e = find(b.active.id)
        if cmd and cmd["kind"] == "brace":
            brace(e, find(cmd["target"]), [])
        if cmd and cmd["kind"] == "play":
            play_card(
                b.card(cmd["copy"]),
                e,
                [a for a in actors if a.id == cmd["target"]],
                actors,
            )
        expire(e, b.cutoff, [])
    for id in h["queue"]:
        e = find(id)
        if e.is_alive:
            expire(e, start(e, [], b.profile), [])
    rows = []
    for a in actors:
        hp = stat(a, Stat.HP)
        defense = stat(a, Stat.Defense)
        hit = (
            h["hit"]
            if a.is_alive and b.environment.remaining and h["target"] in (None, a.id)
            else 0
        )
        loss = max(0, hit - defense)
        rows.append(
            dict(
                id=a.id,
                hp=hp,
                hit=hit,
                defense=defense,
                loss=loss,
                after=max(0, hp - loss),
            )
        )
    return rows


def impact(b, events):
    for row, e in zip(forecast(b), b.entities):
        if row["hit"]:
            hp_event(e, -row["loss"], events, "pulse", "environment")
    b.environment.remaining = 0


def options(b, legal):
    for cmd in [legal[-1], *legal[:-1]]:
        rows = forecast(b, cmd)
        cost = b.card(cmd["copy"]).energy_cost if cmd["kind"] == "play" else 0
        yield dict(
            cmd=cmd,
            score=[
                sum(r["after"] > 0 for r in rows),
                sum(r["after"] for r in rows),
                -cost,
            ],
            rows=rows,
        )
