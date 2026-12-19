"""Print the four independent known answers through cleanup and next deployment."""

from tempo import Battle, runner, load_game_data, compact
from engine.encounters import carry
from engine.battle import Environment
from engine.hazard import forecast
from engine.turn_order import CombatEntity
import random


def worked():
    cards = load_game_data().cards_by_id
    for line in ["pass", "split", "stack", "card"]:
        heroes = [
            CombatEntity(
                id,
                id,
                dict(HP=12000, Power=0, Defense=5000, Speed=100000, Energy=2000),
                card_pool=["phalanx_01" if line == "card" else "arcane_strike_01"],
            )
            for id in "ab"
        ]
        b = Battle(
            heroes,
            [],
            cards,
            random.Random(4),
            environment=Environment([], 2),
            profile="tempo",
            difficulty=3,
        )
        steps = []

        def act(c):
            steps.append(dict(forecast=forecast(b), command=c, events=b.commit(c)))

        for id in "ab":
            act(dict(kind="advance"))
            if line == "card" and id == "a":
                act(b.legal()[0])
                act(dict(kind="end"))
            elif line == "pass":
                act(dict(kind="end"))
            else:
                act(dict(kind="brace", target="a" if line == "stack" else id))
        act(dict(kind="impact"))
        entry = None
        if b.outcome == "victory":
            foe = runner.enemy_data_to_combat_entity(
                load_game_data().enemies_by_id["scavenger_patrol"], 3
            )
            next_battle = Battle(
                carry(b.entities), [foe], cards, random.Random(1), profile="tempo"
            )
            entry = [a.current_hp for a in next_battle.entities[:2]]
            assert entry == [r["after"] for r in steps[-1]["forecast"]]
        yield dict(line=line, steps=steps, outcome=b.outcome, entry=entry)


if __name__ == "__main__":
    for result in worked():
        print(compact(result))
