"""Deterministic activation loop. An explicit decision advances one boundary."""

from dataclasses import dataclass

from agents.enemy_ai_v2 import pick_enemy_action_v2
from engine import hazard
from engine.tempo import enabled
from engine.plans import reserve, deal, reason, project, detached
from engine.actions import expire, grant, hp_event, play_card, start, targets
from engine.turn_order import (
    HAND_SIZE,
    Stat,
    discard_hand,
    draw_cards,
    get_current_stat,
    initialize_deck,
    maximum_hp,
    replace_modifiers,
    tick_until_next_turn,
)
from models.enums import Operation

COMBAT_TURN_CAP = 200


def actor_record(e):
    return [
        e.id,
        get_current_stat(e, Stat.HP),
        maximum_hp(e),
        e.current_energy,
        e.ct,
        e.hand_slots[:],
        e.hand[:],
        e.draw_pile[:],
        e.discard_pile[:],
        [m.model_dump() for m in e.active_modifiers],
        e.application,
    ]


@dataclass
class Environment:
    terms: list
    remaining: int
    ct: int = 0
    id: str = "environment"


def pulse(clock, entities, events):
    clock.remaining -= 1
    for e in entities:
        if not e.is_alive:
            continue
        mods = list(e.active_modifiers)
        for i, m in enumerate(clock.terms):
            if m.stat == Stat.HP and m.operation == Operation.FLAT_SUB:
                hp_event(
                    e,
                    -max(0, m.value - get_current_stat(e, Stat.Defense)),
                    events,
                    "pulse",
                    "environment",
                )
                if not e.is_alive:
                    break
            else:
                term = grant(e, mods, m, "hazard", "pulse", i, "environment")
                events.append(dict(type="grant", id=e.id, term=term.model_dump()))
        replace_modifiers(e, mods)


class Battle:
    def __init__(
        self,
        party,
        enemies,
        cards,
        rng,
        enemy_cards=None,
        environment=None,
        profile="control",
        key="",
        difficulty=1,
    ):
        self.profile = profile
        self.key = key
        self.environment = environment
        self.entities = party + enemies
        if len({e.id for e in self.entities}) != len(self.entities):
            raise ValueError("duplicate actor")
        self.cards = cards
        self.enemy_cards = cards if enemy_cards is None else enemy_cards
        self.rng = rng
        self.active = None
        self.cutoff = self.turn = self.revision = self.invalid = 0
        self.outcome = None
        for e in self.entities:
            e.ct = e.current_energy = 0
            e.hand_slots = []
            initialize_deck(
                e,
                (cards if e.is_player else self.enemy_cards) if e.is_alive else {},
                rng,
                True,
            )

        self.hazard = (
            hazard.setup(key, difficulty, environment, self.entities)
            if environment and enabled(profile, "tempo")
            else None
        )
        self.plans = {}
        self.forced = None
        self.check([])
        if enabled(profile, "plans") and not self.outcome:
            self.plans = {e.id: reserve(self, e) for e in enemies if e.is_alive}

    def forecasts(self, detail=False):
        return [project(self, id, detail) for id in self.plans]

    def reveal(self, id, revision):
        if (
            revision != self.revision
            or id not in self.plans
            or any(p["shown"] for p in self.plans.values())
        ):
            raise ValueError("stale reveal")
        self.plans[id]["shown"] = True
        self.revision += 1
        return self.forecasts()

    def card(self, copy):
        return (self.cards if self.active.is_player else self.enemy_cards)[
            copy.rsplit("#", 1)[0]
        ]

    def legal(self):
        if self.outcome:
            return []
        e = self.active
        if not e:
            return [
                dict(
                    kind="impact"
                    if self.hazard and not self.hazard["queue"]
                    else "advance"
                )
            ]
        return (
            [
                dict(kind="play", slot=slot, copy=copy, target=t.id if t else None)
                for slot, copy in zip(e.hand_slots, e.hand)
                for t in targets(self.card(copy), e, self.entities)
            ]
            + (
                [dict(kind="brace", target=t.id) for t in self.entities if t.is_alive]
                if self.hazard and not self.hazard["played"]
                else []
            )
            + [dict(kind="end")]
        )

    def recommend(self, strategy=None):
        if self.forced:
            return self.forced
        legal = self.legal()
        if not legal:
            return None
        if len(legal) == 1:
            return legal[0]
        e = self.active
        if self.hazard:
            return max(hazard.options(self, legal), key=lambda o: o["score"])["cmd"]
        plays = legal[:-1]
        cards = [self.card(c) for c in e.hand if any(p["copy"] == c for p in plays)]
        allies = [a for a in self.entities if a.is_alive and a.is_player == e.is_player]
        foes = [a for a in self.entities if a.is_alive and a.is_player != e.is_player]
        if not foes:
            return plays[0]
        if not e.is_player:
            proposal = pick_enemy_action_v2(
                e, cards, foes, [a for a in allies if a is not e], self.turn
            )
        elif strategy:
            visible = []
            for foe in foes:
                a = detached(foe)
                a.hand, a.hand_slots, a.draw_pile, a.discard_pile, a.card_pool = (
                    [],
                    [],
                    [],
                    [],
                    [],
                )
                visible.append(a)
            team = [detached(a) for a in allies]
            for a in team:
                a.draw_pile, a.discard_pile = [], []
            proposal = strategy.select_card(
                next(a for a in team if a.id == e.id), cards, team, visible
            )
        else:
            proposal = (
                min(cards, key=lambda c: c.energy_cost),
                [min(foes, key=lambda a: get_current_stat(a, Stat.HP))],
            )
        if not proposal:
            return legal[-1]
        card, preferences = proposal
        choices = [p for p in plays if self.card(p["copy"]) is card]
        if not choices:
            self.invalid += 1
            return legal[-1]
        for preferred in [*preferences, e]:
            for p in choices:
                if p["target"] == preferred.id:
                    return p
        return choices[0]

    def check(self, events):
        if not any(e.is_player and e.is_alive for e in self.entities):
            self.outcome = "defeat"
        elif self.environment:
            if not self.environment.remaining:
                self.outcome = "victory"
        elif not any(not e.is_player and e.is_alive for e in self.entities):
            self.outcome = "victory"
        elif not self.active and self.turn >= COMBAT_TURN_CAP:
            self.outcome = "timeout"
        if self.outcome and self.active:
            self.finish(events)
        if self.outcome:
            events.append(dict(type="outcome", value=self.outcome))

    def finish(self, events):
        e = self.active
        events.append(dict(type="discard", id=e.id, copies=e.hand[:]))
        discard_hand(e)
        e.hand_slots = []
        expire(e, self.cutoff, events)
        self.active = None

    def commit(self, cmd):
        if cmd not in self.legal() or (self.forced and cmd != self.forced):
            raise ValueError("illegal command")
        events = []
        e = self.active
        self.forced = None
        if cmd["kind"] == "impact":
            hazard.impact(self, events)
        elif cmd["kind"] == "brace":
            target = next(a for a in self.entities if a.id == cmd["target"])
            hazard.brace(e, target, events)
            self.finish(events)
        elif cmd["kind"] == "advance":
            if self.hazard:
                id = self.hazard["queue"].pop(0)
                e = next(a for a in self.entities if a.id == id)
                self.hazard["played"] = False
            else:
                e = tick_until_next_turn(self.entities, self.environment)
            self.turn += 1
            events.append(dict(type="turn", id=e.id))
            if self.environment is e:
                pulse(e, self.entities, events)
            else:
                self.cutoff = start(e, events, self.profile)
            if e is not self.environment and e.is_alive:
                self.active = e
                if e.id in self.plans:
                    p = self.plans.pop(e.id)
                    deal(e, p)
                    why = p["broken"] or reason(
                        e, p["play"], self.entities, self.enemy_cards
                    )
                    if not why and not p["play"] and len(self.legal()) > 1:
                        why = "new options"
                    self.forced = None if why else p["play"]
                    events.append(
                        dict(
                            type="intent",
                            id=e.id,
                            value=why or ("committed" if self.forced else "pass"),
                        )
                    )
                else:
                    draw_cards(e, HAND_SIZE, self.rng)
                e.hand_slots = list(range(len(e.hand)))
                events.append(dict(type="draw", id=e.id, copies=e.hand[:]))
        elif cmd["kind"] == "play":
            if self.hazard:
                self.hazard["played"] = True
            idx = e.hand_slots.index(cmd["slot"])
            picks = [a for a in self.entities if a.id == cmd["target"]]
            events += play_card(self.card(cmd["copy"]), e, picks, self.entities)
            e.discard_pile.append(e.hand.pop(idx))
            e.hand_slots.pop(idx)
            events.append(dict(type="discard", id=e.id, copies=[cmd["copy"]]))
            if not e.is_alive:
                self.finish(events)
        else:
            self.finish(events)
        if self.hazard:
            self.hazard["queue"] = [
                a.id
                for a in self.entities
                if a.is_alive and a.id in self.hazard["queue"]
            ]
        self.check(events)
        if self.plans:
            living = {a.id for a in self.entities if a.is_alive}
            for id, p in list(self.plans.items()):
                if id not in living or self.outcome:
                    events.append(
                        dict(
                            type="intent",
                            id=id,
                            value="caster" if id not in living else "battle ended",
                        )
                    )
                    del self.plans[id]
                elif (
                    not p["broken"]
                    and p["play"]
                    and p["play"]["target"]
                    and p["play"]["target"] not in living
                ):
                    p["broken"] = "target"
                    events.append(dict(type="intent", id=id, value="target"))
        if (
            not self.outcome
            and e
            and e is not self.environment
            and not e.is_player
            and e.is_alive
            and not self.active
            and enabled(self.profile, "plans")
        ):
            self.plans[e.id] = reserve(self, e)
        self.revision += 1
        events.append(
            dict(
                type="phase",
                value=self.outcome or (self.active.id if self.active else "ready"),
            )
        )
        return events
