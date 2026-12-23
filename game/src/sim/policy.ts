import { damageScore, type PlayerStrategy } from "./strategies";
import { getCurrentStat, maximumHp } from "./turnOrder";
import { AiHeuristic, Operation as Op, Stat, Target, type Card, type CombatEntity as Entity } from "./types";

const hp = (e: Entity) => getCurrentStat(e, Stat.HP);
const low = (a: Entity, b: Entity) => (hp(b) < hp(a) ? b : a);
const highest = (cards: Card[]) => cards.reduce((a, b) => (damageScore(b) > damageScore(a) ? b : a));
const buff = (c: Card) =>
  c.effects.some(
    (m) =>
      [Op.FLAT_ADD, Op.PCT_ADD].includes(m.operation) &&
      [Target.SELF, Target.ALLY_SINGLE, Target.ALLY_ALL].includes(m.target),
  );
const guard = (c: Card) =>
  c.effects.some((m) => m.stat === Stat.Defense && [Op.FLAT_ADD, Op.PCT_ADD].includes(m.operation));
const debuff = (c: Card) =>
  c.effects.some(
    (m) =>
      m.target === Target.ENEMY_ALL && m.stat !== Stat.HP && [Op.FLAT_SUB, Op.PCT_SUB].includes(m.operation),
  );
const area = (c: Card) => c.effects.some((m) => m.target === Target.ENEMY_ALL);

export function propose(
  e: Entity,
  cards: Card[],
  allies: Entity[],
  foes: Entity[],
  turn: number,
  strategy?: PlayerStrategy,
): [Card, Entity[]] | null {
  if (e.is_player) {
    if (strategy) return strategy.selectCard(e, cards, allies, foes);
    return [cards.reduce((a, b) => (b.energy_cost < a.energy_cost ? b : a)), [foes.reduce(low)]];
  }
  const role = e.ai_heuristic ?? AiHeuristic.aggressive;
  if (role === AiHeuristic.aggressive && turn <= 1) {
    const setup = cards.find(buff);
    if (setup) return [setup, [e]];
  }
  if (role === AiHeuristic.defensive) {
    const save = cards.find(
      (c) => guard(c) || c.effects.some((m) => m.stat === Stat.HP && m.operation === Op.FLAT_ADD),
    );
    if (hp(e) * 100 < maximumHp(e) * 50 && save) return [save, [e]];
    const fortify = cards.find(guard);
    if (foes.length > allies.length && fortify) return [fortify, [e]];
  }
  if (role === AiHeuristic.balanced) {
    const setup = cards.find((c) => buff(c) || debuff(c));
    if (turn <= 1 && setup) return [setup, buff(setup) ? [e] : foes];
    if (foes.length >= 2) {
      const weaken = cards.find(debuff);
      if (weaken) return [weaken, foes];
      const sweeps = cards.filter(area);
      if (sweeps.length) return [highest(sweeps), foes];
    }
    const wounded = foes.filter((a) => hp(a) * 100 < maximumHp(a) * 60);
    if (wounded.length)
      return [
        highest(cards),
        [wounded.reduce((a, b) => (getCurrentStat(b, Stat.Power) > getCurrentStat(a, Stat.Power) ? b : a))],
      ];
  }
  const best = highest(cards);
  return [best, area(best) ? foes : [foes.reduce(low)]];
}
