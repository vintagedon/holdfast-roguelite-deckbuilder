import config from "../../../data/tempo.json";
import { calculateStat } from "./stats";
import { SeededRng } from "./rng";
import { Operation, Stat, STAT_SCALE as scale, type CombatEntity, type Enemy, type Region } from "./types";

export { config };
export type Profile = "control" | "speed" | "floor" | "energy" | "plans" | "tempo" | "tough";
export function enabled(profile: Profile, step: Profile) {
  if (!config.profiles.includes(profile)) throw new Error("Unsupported combat profile");
  return config.profiles.indexOf(profile) >= config.profiles.indexOf(step);
}

export function stream(...parts: (number | string)[]) {
  let key = 2166136261;
  for (const c of parts.join("/")) key = Math.imul(key ^ c.charCodeAt(0), 16777619) >>> 0;
  return new SeededRng(key);
}

export function configure(region: Region, registry: Map<string, Enemy>, profile: Profile, seed: number) {
  if (!enabled(profile, "speed")) return;
  if (enabled(profile, "floor")) for (const m of region.modifier_stack) {
    if (m.stat === Stat.Energy && m.operation === Operation.FLAT_SUB)
      m.value = Math.min(m.value, config.terrain * scale);
  }
  region.encounters.forEach((enc, i) => {
    if (enc.type !== "combat") return;
    enc.enemies.forEach((id, j) => {
      const e = registry.get(id)!;
      const [lo, hi] = config.bands[e.ai_heuristic_tag];
      e.base_stats.Speed = stream(seed, region.id, i, j, "speed").randint(lo, hi) * scale;
      if (profile === "tough" && e.is_elite)
        e.base_stats.HP = Math.floor(e.base_stats.HP * config.elite[0] / config.elite[1]);
    });
  });
}

export const offset = (raw: number) => config.energy[raw / scale] * scale - raw;

export function refresh(e: CombatEntity, profile: Profile) {
  const all = calculateStat(e.base_stats.Energy, e.active_modifiers, Stat.Energy);
  if (!enabled(profile, "floor")) return all;
  const stable = e.active_modifiers.filter(m => ["trait", "world", "outpost", "region"].includes(m.scope ?? ""));
  const persistent = calculateStat(e.base_stats.Energy, stable, Stat.Energy);
  return Math.max(0, all + Math.max(0, config.floor * scale - persistent));
}
