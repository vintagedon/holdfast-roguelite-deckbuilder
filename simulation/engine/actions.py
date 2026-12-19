"""Recipient selection and resource transactions shared by both sides."""

from engine.tempo import refresh
from engine.stats import apply_stacking, calculate_stat
from engine.turn_order import (
    CombatEntity,
    change_hp,
    cost_raw,
    get_current_stat,
    replace_modifiers,
)
from models.card import Card
from models.enums import Operation as Op
from models.enums import Stat, Target
from models.modifier import STAT_SCALE, Modifier


class Grant(Modifier):
    family: str
    scope: str
    sequence: int
    periodic: bool


def grant(e, mods, term, scope, origin, slot, source):
    family = f"{scope}/{origin}/{slot}/{source}/{e.id}"
    e.application += 1
    periodic = (
        scope in ("combat", "region", "event")
        and term.stat == Stat.HP
        and term.operation in (Op.FLAT_ADD, Op.FLAT_SUB)
    )
    m = Grant(
        **term.model_dump(),
        family=family,
        scope=scope,
        sequence=e.application,
        periodic=periodic,
    )
    if term.stacking == "replace" or scope == "hazard":
        mods[:] = [x for x in mods if getattr(x, "family", None) != family]
    mods.append(m)
    return m


def scoped(entities, terms, scope, origin, source="environment"):
    for e in entities:
        mods = list(e.active_modifiers)
        for i, term in enumerate(terms):
            if (
                term.target == Target.GLOBAL
                or (term.target not in (Target.ENEMY_ALL, Target.ENEMY_SINGLE))
                == e.is_player
            ):
                grant(e, mods, term, scope, origin, i, source)
        replace_modifiers(e, mods)


def targets(card: Card, caster: CombatEntity, entities) -> list:
    """Legal explicit picks. [None] is a legal automatic card, [] is illegal."""
    if (
        not caster.is_alive
        or cost_raw(card) > caster.current_energy
        or not card.effects
    ):
        return []
    kinds = {m.target for m in card.effects}
    singles = kinds & {Target.ALLY_SINGLE, Target.ENEMY_SINGLE}
    if len(singles) > 1 or not any(e is caster for e in entities):
        return []
    if any(
        m.duration == 0
        and not (
            m.stat == Stat.HP
            and m.operation in (Op.FLAT_SUB, Op.FLAT_ADD)
            or m.stat == Stat.Energy
            and m.operation == Op.FLAT_ADD
        )
        for m in card.effects
    ):
        return []
    if Target.ENEMY_ALL in kinds and not any(
        e.is_alive and e.is_player != caster.is_player for e in entities
    ):
        return []
    if not singles:
        return [None]
    return [
        e
        for e in entities
        if e.is_alive
        and (e.is_player == caster.is_player) == (Target.ALLY_SINGLE in singles)
    ]


def hp_event(e, amount, events, kind, source):
    delta = change_hp(e, amount)
    damage, heal = max(0, -delta), max(0, delta)
    events.append(
        dict(
            type=kind,
            id=e.id,
            source=source,
            damageRaw=damage,
            healingRaw=heal,
            damageDisplay=damage // STAT_SCALE,
            healingDisplay=heal // STAT_SCALE,
            hpRaw=e.current_hp,
            hpDisplay=e.current_hp // STAT_SCALE,
        )
    )
    if not e.is_alive:
        events.append(dict(type="death", id=e.id))


def play_card(card, caster, picks, all_entities):
    pick = picks[0] if picks else None
    if len(picks) != int(pick is not None) or not any(
        pick is p for p in targets(card, caster, all_entities)
    ):
        raise ValueError("illegal play")
    caster.current_energy -= cost_raw(card)
    events = [
        dict(
            type="payment",
            id=caster.id,
            card=card.id,
            tier=card.upgrade_tier,
            target=pick.id if pick else None,
            costDisplay=card.energy_cost,
            paidRaw=cost_raw(card),
            paidDisplay=card.energy_cost,
        )
    ]
    power = get_current_stat(caster, Stat.Power)
    pending = {}
    for i, m in enumerate(card.effects):
        if m.target == Target.SELF:
            recipients = [caster]
        elif m.target in (Target.ALLY_SINGLE, Target.ENEMY_SINGLE):
            recipients = [pick]
        else:
            recipients = [
                e
                for e in all_entities
                if m.target == Target.GLOBAL
                or (e.is_player == caster.is_player) == (m.target == Target.ALLY_ALL)
            ]
        for e in recipients:
            if not e.is_alive:
                continue
            mods = pending.setdefault(e.id, list(e.active_modifiers))
            if m.duration:
                term = grant(e, mods, m, "combat", card.id, i, caster.id)
                events.append(dict(type="grant", id=e.id, term=term.model_dump()))
            elif m.stat == Stat.Energy:
                e.current_energy += m.value
                events.append(dict(type="energy", id=e.id, raw=m.value))
            else:
                amount = (
                    m.value
                    if m.operation == Op.FLAT_ADD
                    else -max(
                        0,
                        m.value
                        + power
                        - calculate_stat(
                            e.base_stats[Stat.Defense], mods, Stat.Defense
                        ),
                    )
                )
                hp_event(e, amount, events, "hp", card.id)
                if "cleanse" in m.tags:
                    for x in list(mods):
                        if (
                            getattr(x, "scope", None) == "combat"
                            and x.duration > 0
                            and x.operation in (Op.FLAT_SUB, Op.PCT_SUB)
                        ):
                            events.append(
                                dict(type="cleanse", id=e.id, sequence=x.sequence)
                            )
                            mods.remove(x)
    for e in all_entities:
        if e.id in pending:
            replace_modifiers(e, pending[e.id])
    return events


def start(e, events, profile="control"):
    eligible = apply_stacking(e.active_modifiers)
    for m in e.active_modifiers:
        if getattr(m, "periodic", False) and m in eligible and e.is_alive:
            hp_event(
                e,
                m.value if m.operation == Op.FLAT_ADD else -m.value,
                events,
                "tick",
                m.family,
            )
    if e.is_alive:
        e.current_energy = refresh(e, profile)[0]
    return e.application


def expire(e, cutoff, events):
    kept = []
    for m in e.active_modifiers:
        if m.duration > 0 and getattr(m, "sequence", 0) <= cutoff:
            if m.duration == 1:
                events.append(
                    dict(type="expire", id=e.id, sequence=getattr(m, "sequence", 0))
                )
                continue
            m = m.model_copy(update={"duration": m.duration - 1})
        kept.append(m)
    replace_modifiers(e, kept)
