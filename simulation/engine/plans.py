"""Committed first plays. Projections resolve on detached actor pools only."""

from copy import copy
from engine.actions import start, expire, play_card, targets
from engine.turn_order import cost_raw, HAND_SIZE, draw_cards, tick_until_next_turn
from engine.tempo import stream
from agents.enemy_ai_v2 import pick_enemy_action_v2
from models.enums import Stat, Operation, Target


def detached(e):
    a = copy(e)
    for name in ("draw_pile", "discard_pile", "hand", "hand_slots", "active_modifiers"):
        setattr(a, name, list(getattr(e, name)))
    return a


def future(b, id):
    actors = [detached(e) for e in b.entities]
    order = []
    if b.active:
        expire(next(a for a in actors if a.id == b.active.id), b.cutoff, [])
    while len(order) < 200 - b.turn and any(a.is_alive and a.id == id for a in actors):
        e = tick_until_next_turn(actors)
        cutoff = start(e, [], b.profile)
        order.append(e.id)
        if e.id == id:
            return actors, e, order
        expire(e, cutoff, [])
    return actors, None, order


def reserve(b, actor):
    """Only a refill needs randomness. Private plan contains its one-use permutation."""
    actors, e, order = future(b, actor.id)
    pile = None
    if len(actor.draw_pile) < HAND_SIZE and actor.discard_pile:
        pile = actor.discard_pile[:]
        stream(b.key, actor.id, b.turn, "refill").shuffle(pile)
    plan = dict(at=b.turn, refill=pile, play=None, shown=False, broken=None)
    if e and e.is_alive:
        deal(e, plan)
        legal = []
        for i, c in enumerate(e.hand):
            card = b.enemy_cards[c.split("#")[0]]
            for t in targets(card, e, actors):
                legal.append(dict(kind="play", slot=i, copy=c, target=t and t.id))
        if legal:
            cards = [
                b.enemy_cards[c.split("#")[0]]
                for c in e.hand
                if any(p["copy"] == c for p in legal)
            ]
            foes = [a for a in actors if a.is_alive and a.is_player]
            allies = [a for a in actors if a.is_alive and not a.is_player and a != e]
            proposal = pick_enemy_action_v2(e, cards, foes, allies, b.turn + len(order))
            if proposal:
                card, prefs = proposal
                choices = [p for p in legal if p["copy"].split("#")[0] == card.id]
                plan["play"] = next(
                    (p for a in [*prefs, e] for p in choices if p["target"] == a.id),
                    choices[0],
                )
    return plan


def deal(e, plan):
    if plan["refill"] is not None:
        e.draw_pile.extend(plan["refill"])
        e.discard_pile = []
    draw_cards(e, HAND_SIZE, None)
    e.hand_slots = list(range(len(e.hand)))


def reason(e, cmd, actors, cards):
    if not e or not e.is_alive:
        return "caster"
    if not cmd:
        return None
    if cmd["slot"] >= len(e.hand) or e.hand[cmd["slot"]] != cmd["copy"]:
        return "copy"
    card = cards[cmd["copy"].split("#")[0]]
    if e.current_energy < cost_raw(card):
        return "energy"
    if cmd["target"] not in [t and t.id for t in targets(card, e, actors)]:
        return "target"
    return None


def project(b, id, detail=False):
    p = b.plans[id]
    cmd = p["play"]
    actors, e, order = future(b, id)
    if e and e.is_alive:
        deal(e, p)
    problem = p["broken"] or reason(e, cmd, actors, b.enemy_cards)
    result = dict(
        actor=id, order=order, category="reactive" if problem else "pass", sides=[]
    )
    if problem:
        return dict(**result, reason=problem)
    if not cmd:
        return result
    card = b.enemy_cards[cmd["copy"].split("#")[0]]
    result["category"] = (
        "attack"
        if any(
            m.stat == Stat.HP and m.operation == Operation.FLAT_SUB
            for m in card.effects
        )
        else "support"
    )
    result["sides"] = sorted(
        {
            "heroes" if m.target in (Target.ENEMY_SINGLE, Target.ENEMY_ALL) else "foes"
            for m in card.effects
        }
        if all(m.target != Target.GLOBAL for m in card.effects)
        else {"heroes", "foes"}
    )
    if p["shown"] or detail:
        events = play_card(
            card, e, [a for a in actors if a.id == cmd["target"]], actors
        )
        result.update(
            card=card.id,
            target=cmd["target"],
            effects=[output(ev) for ev in events if ev["type"] in ("hp", "grant")],
        )
    return result


def output(ev):
    if ev["type"] == "grant":
        m = ev["term"]
        return dict(
            id=ev["id"],
            stat=m["stat"],
            operation=m["operation"],
            value=m["value"],
            duration=m["duration"],
        )
    return dict(id=ev["id"], delta=ev["healingRaw"] - ev["damageRaw"], hp=ev["hpRaw"])
