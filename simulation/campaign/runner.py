"""Campaign runner — executes a full campaign from seed to result."""

from __future__ import annotations

import random
from copy import deepcopy
from dataclasses import dataclass, field
from pathlib import Path
from typing import Union

from campaign.loader import GameData
from campaign.state import CampaignState, RegionState
from engine.actions import scoped
from engine.hazard import forecast
from engine.tempo import configure, enabled, offset
from engine.battle import actor_record
from engine.encounters import (
    CombatResult,
    EventResult,
    HazardResult,
    carry,
    event_options,
    preview_event,
    resolve_combat,
    resolve_event,
    resolve_hazard,
)
from engine.turn_order import CombatEntity
from generation.characters import generate_character
from generation.regions import _load_region_adjectives, generate_region
from models.campaign import (
    CombatEncounter,
    HazardEncounter,
)
from models.card import Card, UpgradeEntry
from models.entity import Character, Enemy
from models.enums import Operation, Stat
from models.modifier import Modifier

LIVE_WORLD = {"forced_march", "rations_cut", "reckless_assault", "heavy_armor"}


@dataclass
class CampaignResult:
    """Output of a complete campaign run."""

    seed: int
    victory: bool
    regions_cleared: int
    total_turns: int
    final_roster: list[Character]
    world_cards_drawn: int
    world_cards_skipped: int
    resources_spent_on_research: int
    campaign_log: list[str]
    encounter_results: list[Union[CombatResult, HazardResult, EventResult]]
    # New telemetry fields
    world_cards_accepted_ids: list[str] = field(default_factory=list)
    world_cards_skipped_ids: list[str] = field(default_factory=list)
    upgrade_branches_chosen: dict[str, str] = field(default_factory=dict)
    upgrade_history: list[tuple[str, str]] = field(default_factory=list)
    region_order: list[str] = field(default_factory=list)
    region_difficulties: dict[str, int] = field(default_factory=dict)
    starting_roster_ids: list[str] = field(default_factory=list)
    drafted_character_ids: list[str] = field(default_factory=list)
    card_pool_ids: list[str] = field(default_factory=list)


def character_to_combat_entity(
    character: Character,
    active_world_mods: list[Modifier],
    active_outpost_mods: list[Modifier],
) -> CombatEntity:
    """Convert a Character to a CombatEntity for combat resolution."""
    e = CombatEntity(
        id=character.id,
        name=character.name,
        base_stats=dict(character.base_stats),
        is_player=True,
        card_pool=[],
    )
    scoped([e], [character.innate_passive], "trait", character.id, character.id)
    scoped([e], active_outpost_mods, "outpost", "base")
    scoped([e], active_world_mods, "world", "deck")
    return e


def enemy_data_to_combat_entity(
    enemy: Enemy,
    region_difficulty: int,
) -> CombatEntity:
    """Convert an Enemy to a CombatEntity for combat resolution."""
    return CombatEntity(
        id=enemy.id,
        name=enemy.name,
        base_stats=dict(enemy.base_stats),
        is_player=False,
        card_pool=list(enemy.card_pool),
        ai_heuristic=enemy.ai_heuristic_tag,
    )


def apply_card_upgrade(
    card: Card,
    branch_key: str,
    upgrade_trees: dict[str, dict[str, UpgradeEntry]],
) -> Card:
    """Apply an upgrade branch to a card. Returns new Card instance."""
    tree = upgrade_trees.get(card.id, {})
    entry = tree.get(branch_key)
    if entry is None:
        return card
    new_effects = list(card.effects) + list(entry.added_effects)
    return card.model_copy(
        update={
            "effects": new_effects,
            "upgrade_tier": card.upgrade_tier + 1,
        }
    )


def pick_greedy_upgrade(
    roster_cards: list[str],
    upgrade_trees: dict[str, dict[str, UpgradeEntry]],
    applied_upgrades: dict[str, list[str]],
    rng: random.Random | None = None,
    prefer_stat: Stat | None = None,
) -> tuple[str, str] | None:
    """Greedy upgrade selection with optional stat preference and RNG tiebreaking.

    When multiple branches tie on score, randomly selects among them using
    the provided RNG (same seed = same result; None = deterministic first-pick).
    """
    candidates: list[tuple[int, str, str]] = []
    for card_id in roster_cards:
        tree = upgrade_trees.get(card_id, {})
        already = applied_upgrades.get(card_id, [])
        for branch_key, entry in tree.items():
            if branch_key in already:
                continue
            if entry.prerequisite and entry.prerequisite not in already:
                continue
            if any(ex in already for ex in entry.exclusions):
                continue
            score = entry.tier
            if prefer_stat and any(e.stat == prefer_stat for e in entry.added_effects):
                score += 10
            candidates.append((score, card_id, branch_key))
    if not candidates:
        return None
    max_score = max(s for s, _, _ in candidates)
    top = [(cid, bk) for (s, cid, bk) in candidates if s == max_score]
    if rng and len(top) > 1:
        return rng.choice(top)
    return top[0]


def _evaluate_world_card_net_impact(card_mods: list[Modifier]) -> int:
    """Placeholder: estimate net stat impact of modifiers. Positive = beneficial."""
    total = 0
    for mod in card_mods:
        if mod.operation in (Operation.FLAT_ADD, Operation.PCT_ADD):
            total += mod.value
        elif mod.operation in (Operation.FLAT_SUB, Operation.PCT_SUB):
            total -= mod.value
    return total


def run_campaign(
    seed: int,
    game_data: GameData,
    strategy=None,
    *,
    trace=None,
    limit=6,
    audit_policy=False,
    profile="control",
) -> CampaignResult:
    """
    Execute one full campaign.
    If strategy is None, use placeholder heuristics (backward compatible with M2c).
    """
    rng = random.Random(seed)
    state = CampaignState(seed=seed, rng=random.Random(seed))

    encounter_results: list[Union[CombatResult, HazardResult, EventResult]] = []
    total_turns = 0

    resources_spent = 0

    # Telemetry accumulators
    world_cards_accepted_ids: list[str] = []
    world_cards_skipped_ids: list[str] = []
    upgrade_branches_chosen: dict[str, str] = {}
    region_order: list[str] = []
    region_difficulties: dict[str, int] = {}
    starting_roster_ids: list[str] = []

    # Remaining world deck cards for this campaign
    remaining_world_deck = list(game_data.world_deck)

    # Region adjectives for generation
    _default_mods = (
        Path(__file__).resolve().parent.parent.parent / "mods" / "default" / "flavor"
    )
    region_adjectives = _load_region_adjectives(_default_mods)

    # Local copy of cards — avoids mutating game_data when upgrades are applied
    local_cards = dict(game_data.cards_by_id)

    # All base card IDs for player card pools — exclude hazard cards (debuff allies when played)
    all_card_ids = [
        cid for cid, card in local_cards.items() if "hazard" not in card.tags
    ]

    # Registry for generated enemies — populated during region generation
    enemy_registry: dict = {}

    # --- INIT ---
    # Generate 6 regions at difficulties 1-6
    for diff in range(1, 7):
        region = generate_region(
            rng,
            diff,
            all_card_ids,
            game_data.flavor,
            region_adjectives,
            enemy_registry,
            cards_by_id=local_cards,
        )
        region.id = f"region-{diff}"
        configure(region, enemy_registry, profile, seed)
        rs = RegionState(region=region, assigned_difficulty=diff)
        state.region_states.append(rs)
        region_difficulties[region.id] = diff

    # Start with 2 characters — generate 5 candidates, pick the best 2 by total stats
    candidates = [
        generate_character(rng, game_data.generation_bounds, game_data.flavor)
        for _ in range(5)
    ]
    for slot, candidate in enumerate(candidates):
        candidate.id = f"starter-{slot}"
    candidates.sort(key=lambda c: sum(c.base_stats.values()), reverse=True)
    for starter in candidates[:2]:
        state.roster.append(starter)
        state.campaign_log.append(f"Starting character: {starter.name}")
        starting_roster_ids.append(starter.id)

    # Reveal 1 random region at research level 1
    unrevealed = [rs for rs in state.region_states if rs.research_level == 0]
    if unrevealed:
        reveal = rng.choice(unrevealed)
        reveal.research_level = 1
        state.campaign_log.append(
            f"Free intel: {reveal.region.name} revealed to level 1"
        )

    energy = (
        {c.id: offset(c.base_stats[Stat.Energy]) for c in state.roster}
        if enabled(profile, "energy")
        else {}
    )
    history = []

    def record(cmd, **payload):
        if trace is not None:
            if audit_policy:
                policy = state.rng.getstate()[1]
                payload["policyRng"] = [policy[-1], policy[0], policy[623]]
            mt = rng.getstate()[1]
            trace.append(
                dict(
                    cmd=cmd,
                    rng=[mt[-1], mt[0], mt[623]],
                    resources=state.resources,
                    skips=state.skip_tokens,
                    conquered=state.turn_number,
                    **payload,
                )
            )

    def observe(b, cmd, events):
        env = b.environment
        record(
            cmd,
            events=events,
            actors=[actor_record(e) for e in b.entities],
            clock=[env.remaining, env.ct] if env else None,
            legal=b.legal(),
            turn=b.turn,
            revision=b.revision,
            invalid=b.invalid,
            **(dict(hazard=deepcopy(b.hazard), wounds=forecast(b)) if b.hazard else {}),
            **(
                dict(
                    plans={k: v.copy() for k, v in b.plans.items()},
                    forced=b.forced,
                    public=b.forecasts(),
                )
                if enabled(profile, "plans")
                else {}
            ),
        )

    record(
        dict(kind="begin", seed=seed),
        regions=[[r.region.id, r.region.name] for r in state.region_states],
        starters=starting_roster_ids,
        cards=all_card_ids,
        world=[w.id for w in remaining_world_deck],
        **(
            dict(
                board=dict(
                    profile=profile,
                    roster=[
                        [c.id, c.base_stats.copy(), c.innate_passive.model_dump()]
                        for c in state.roster
                    ],
                    enemies=[
                        [
                            e.id,
                            e.base_stats,
                            e.card_pool,
                            e.ai_heuristic_tag,
                            e.is_elite,
                        ]
                        for e in enemy_registry.values()
                    ],
                    regions=[
                        [
                            r.research_level,
                            [m.model_dump() for m in r.region.modifier_stack],
                            r.region.meta_reward.model_dump(),
                            [
                                [
                                    e.type,
                                    getattr(e, "hazard_duration", None),
                                    getattr(e, "enemies", None),
                                ]
                                for e in r.region.encounters
                            ],
                        ]
                        for r in state.region_states
                    ],
                )
            )
            if enabled(profile, "plans")
            else {}
        ),
    )
    while not state.game_over and state.turn_number < limit:
        while True:
            available = [
                r
                for r in state.unconquered_regions
                if r.research_level < len(r.region.research_layers)
                and r.region.research_layers[r.research_level].cost <= state.resources
            ]
            rs = (
                strategy.select_research(state, game_data)
                if strategy
                else min(
                    available,
                    key=lambda r: r.region.research_layers[r.research_level].cost,
                    default=None,
                )
            )
            if rs is None or not any(rs is r for r in available):
                break
            price = rs.region.research_layers[rs.research_level].cost
            state.resources -= price
            resources_spent += price
            rs.research_level += 1
            state.campaign_log.append(
                f"Researched {rs.region.name} to level {rs.research_level} (cost {price})"
            )
            record(dict(kind="research", region=rs.region.id))
        rs = (
            strategy.select_region(state, game_data)
            if strategy
            else state.unconquered_regions[0]
        )
        if rs not in state.unconquered_regions:
            raise ValueError("invalid region")
        region = rs.region
        region_order.append(region.id)
        state.campaign_log.append(
            f"Assaulting {region.name} (difficulty {rs.assigned_difficulty})"
        )
        record(dict(kind="region", region=region.id))
        deployed = list(
            strategy.select_party(state, game_data, rs)
            if strategy
            else state.roster[: state.party_size]
        )
        ids = [c.id for c in deployed]
        if (
            not 0 < len(ids) <= state.party_size
            or len(set(ids)) != len(ids)
            or any(c not in state.roster for c in deployed)
        ):
            raise ValueError("invalid party")
        outpost = [m for o in state.active_outpost_upgrades for m in o.effects]
        party = [
            character_to_combat_entity(c, state.active_world_modifiers, outpost)
            for c in deployed
        ]
        for e in party:
            e.card_pool = all_card_ids[:]
            e.base_stats[Stat.Energy] += energy.get(e.id, 0)
        scoped(party, region.modifier_stack, "region", region.id)
        record(dict(kind="party", ids=ids), actors=[actor_record(e) for e in party])
        for index, enc in enumerate(region.encounters):
            origin = f"{region.id}/{index}"
            outcome = "victory"
            watch = observe if trace is not None else None
            if isinstance(enc, CombatEncounter):
                enemies = [
                    enemy_data_to_combat_entity(
                        enemy_registry[k], rs.assigned_difficulty
                    )
                    for k in enc.enemies
                ]
                scoped(enemies, region.modifier_stack, "region", region.id)
                result = resolve_combat(
                    party,
                    enemies,
                    local_cards,
                    player_strategy=strategy,
                    rng=rng,
                    enemy_cards=game_data.cards_by_id,
                    observe=watch,
                    profile=profile,
                    key=f"{seed}/{origin}",
                    difficulty=rs.assigned_difficulty,
                )
                total_turns += result.turns_taken
                if not result.player_won:
                    outcome = "timeout" if result.hit_turn_cap else "defeat"
            elif isinstance(enc, HazardEncounter):
                result = resolve_hazard(
                    party,
                    enc.hazard_modifiers,
                    enc.hazard_duration,
                    cards_by_id=local_cards,
                    rng=rng,
                    strategy=strategy,
                    observe=watch,
                    profile=profile,
                    key=f"{seed}/{origin}",
                    difficulty=rs.assigned_difficulty,
                )
                if not result.survived:
                    outcome = "defeat"
            else:
                options = event_options(party, enc.choices)
                preferred = (
                    strategy.select_event_choice(enc.choices, state) if strategy else 0
                )
                choice, payer = next(
                    (o for o in options if o[0] == preferred), options[0]
                )
                events = (
                    preview_event(
                        next(e for e in party if e.id == payer),
                        enc.choices[choice],
                        origin,
                    )[1]
                    if payer
                    else []
                )
                result = resolve_event(party, enc.choices, choice, payer, origin)
                record(
                    dict(kind="event", choice=choice, payer=payer),
                    events=events,
                    actors=[actor_record(e) for e in party],
                )
            encounter_results.append(result)
            party = carry(result.final_state)
            if outcome != "victory":
                state.game_over = True
                state.campaign_log.append(f"Campaign lost at {enc.name}: {outcome}")
            elif index == 2:
                rs.conquered = True
                state.turn_number += 1
                state.victory = state.turn_number == 6
                state.campaign_log.append(f"Conquered {region.name}!")
                if not state.victory:
                    meta = region.meta_reward
                    for c in deployed:
                        base = c.base_stats[meta.stat]
                        c.base_stats[meta.stat] = (
                            base + meta.value
                            if meta.operation == Operation.FLAT_ADD
                            else base * (100 + meta.value) // 100
                        )
                    state.skip_tokens += 1
                    state.resources += 50
            record(
                dict(kind="complete"),
                origin=origin,
                outcome=outcome,
                actors=[actor_record(e) for e in party],
                roster=[
                    [c.id, list(c.base_stats[s] for s in Stat)] for c in state.roster
                ],
            )
            if state.game_over:
                break
        if state.victory or state.game_over:
            break
        for _ in ids:
            pick = (
                strategy.select_card_upgrade(
                    all_card_ids,
                    game_data.upgrade_trees,
                    state.card_upgrades_applied,
                    state,
                )
                if strategy
                else pick_greedy_upgrade(
                    all_card_ids,
                    game_data.upgrade_trees,
                    state.card_upgrades_applied,
                    state.rng,
                )
            )
            if not pick:
                raise ValueError("missing upgrade")
            cid, key = pick
            entry = game_data.upgrade_trees[cid][key]
            prior = state.card_upgrades_applied.get(cid, [])
            if (
                cid not in all_card_ids
                or key in prior
                or entry.tier != len(prior) + 1
                or entry.prerequisite
                and entry.prerequisite not in prior
                or set(entry.exclusions) & set(prior)
            ):
                raise ValueError("illegal upgrade")
            state.card_upgrades_applied[cid] = prior + [key]
            local_cards[cid] = apply_card_upgrade(
                local_cards[cid], key, game_data.upgrade_trees
            )
            upgrade_branches_chosen[cid] = key
            history.append((cid, key))
            record(
                dict(kind="upgrade", card=cid, branch=key),
                tier=local_cards[cid].upgrade_tier,
            )
        candidates = [
            generate_character(rng, game_data.generation_bounds, game_data.flavor)
            for _ in range(3)
        ]
        for slot, c in enumerate(candidates):
            c.id = f"draft-{state.turn_number}-{slot}"
        drafted = (
            strategy.select_drafted_character(candidates, state)
            if strategy
            else max(candidates, key=lambda c: sum(c.base_stats.values()))
        )
        if drafted not in candidates:
            raise ValueError("invalid draft")
        if enabled(profile, "energy"):
            energy[drafted.id] = offset(drafted.base_stats[Stat.Energy])
        state.roster.append(drafted)
        state.drafted_characters.append(drafted.id)
        rng.shuffle(remaining_world_deck)
        drawn = remaining_world_deck[:3]
        remaining_world_deck = remaining_world_deck[3:]
        record(
            dict(kind="draft", id=drafted.id),
            offers=[w.id for w in drawn],
            remaining=[w.id for w in remaining_world_deck],
        )
        for wc in drawn:
            pending = wc.id not in LIVE_WORLD
            accept = not state.skip_tokens or (
                getattr(strategy, "accept_pending", True)
                if pending
                else strategy.evaluate_world_card(wc, state, game_data)
                if strategy
                else _evaluate_world_card_net_impact(wc.upside + wc.downside) >= 0
            )
            if accept:
                if not pending:
                    state.active_world_modifiers.extend(wc.upside + wc.downside)
                world_cards_accepted_ids.append(wc.id)
            else:
                state.skip_tokens -= 1
                world_cards_skipped_ids.append(wc.id)
            state.campaign_log.append(
                f"{'Accepted' if accept else 'Skipped'} {wc.id}{' (pending, no effects)' if pending else ''}"
            )
            record(dict(kind="world", id=wc.id, accept=accept), pending=pending)
        record(dict(kind="route"))
    return CampaignResult(
        seed,
        state.victory,
        state.turn_number,
        total_turns,
        state.roster,
        len(world_cards_accepted_ids) + len(world_cards_skipped_ids),
        len(world_cards_skipped_ids),
        resources_spent,
        state.campaign_log,
        encounter_results,
        world_cards_accepted_ids,
        world_cards_skipped_ids,
        upgrade_branches_chosen,
        history,
        region_order,
        region_difficulties,
        starting_roster_ids,
        state.drafted_characters,
        all_card_ids,
    )
