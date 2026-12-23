import { type ScreenDefinition, type ScreenContext, makePanel, readoutLine, choice, button } from "./shared";
import { getCurrentStat, maximumHp } from "../../sim/turnOrder";
import { previewEvent } from "../../sim/encounters";
import { Operation, Stat, STAT_SCALE, type Modifier } from "../../sim/types";
import { config } from "../../sim/tempo";
import { displayCard } from "../../sim/display";

const units = (n: number) => n / STAT_SCALE;
function term(m: Modifier) {
  const pct = m.operation === Operation.PCT_ADD || m.operation === Operation.PCT_SUB;
  const minus = m.operation === Operation.PCT_SUB || m.operation === Operation.FLAT_SUB;
  const immediate = m.stat === Stat.HP && m.operation === Operation.FLAT_SUB && m.target === "SELF";
  return (
    (minus ? "−" : "+") +
    (pct ? m.value + "%" : units(m.value)) +
    " " +
    m.stat +
    (immediate ? " now" : m.duration > 0 ? " × " + m.duration : "")
  );
}

function controls(ctx: ScreenContext, rows: HTMLElement[]) {
  const s = ctx.stepper,
    enc = s.encounter!,
    b = s.getCombatStepper(),
    picks = s.legal();
  if (picks[0]?.kind === "complete") {
    rows.push(readoutLine(b?.outcome ?? "Event resolved"));
  } else if (enc.type === "event") {
    for (const [i, c] of enc.choices.entries()) {
      rows.push(
        readoutLine(
          "Option " +
          (i + 1) +
          " · Pay " +
          c.cost.map(term).join(", ") +
          " · Gain " +
          c.effects.map(term).join(", "),
        ),
      );
      for (const e of s.party.filter((a) => a.is_alive)) {
        const pick = picks.find((p) => p.kind === "event" && p.choice === i && p.payer === e.id);
        const after = previewEvent(e, c)?.payer;
        rows.push(
          pick && after
            ? choice(
              ctx,
              "Pay " + (i + 1) + " · " + e.id + " → " + units(getCurrentStat(after, Stat.HP)) + " HP",
              pick,
            )
            : readoutLine(e.id + " cannot survive the cost"),
        );
      }
    }
  } else if (b) {
    const { actor, environment } = b.snapshot();
    const entities = s.party;
    const h = b.snapshot().hazard;
    if (h) {
      rows.push(readoutLine(h.pattern + " · " + units(h.hit) + " HP against " + (h.target ?? "all living heroes") + " · assuming later passes"));
      for (const r of b.wounds()) rows.push(readoutLine(r.id + " · Defense " + units(r.defense) + " · " + units(r.loss) + " damage → " + units(r.after) + " HP" + (r.after ? "" : " · falls")));
      if (!b.selection) for (const c of picks) if (c.kind === "brace")
        rows.push(choice(ctx, "Brace " + c.target + " · +" + config.hazard.brace + " Defense · ends preparation", c));
    } else if (environment)
      rows.push(
        readoutLine("Pulses left " + environment.remaining + " · " + environment.terms.map(term).join(", ")),
      );
    if (s.profile !== "control" && !environment) {
      rows.push(readoutLine("Next if all pass · " + b.previewTurnOrder(6).join(" → ")));
      for (const p of b.forecasts()) {
        const effects = p.effects?.map(e => "delta" in e ? e.id + " " + units(e.delta!) + " HP → " + units(e.hp!) :
          e.id + " " + e.stat + " " + (e.operation!.endsWith("SUB") ? "−" : "+") + (e.operation!.startsWith("FLAT") ? units(e.value!) : e.value + "%") + " × " + e.duration);
        rows.push(readoutLine(p.actor + " · next activation #" + p.order.length + " · " + p.category + " " + p.sides.join(" + ") +
          (p.reason ? " · canceled · " + p.reason : "") +
          (p.card ? " · " + s.gameData.cards_by_id[p.card].name + " → " + (p.target ?? "automatic") + " · hits " +
            p.effects!.filter(e => "delta" in e && e.delta! <= 0).length + " · " + effects!.join(", ") : "")));
        const reveal = picks.find(c => c.kind === "reveal" && c.id === p.actor);
        if (import.meta.env.DEV && reveal) rows.push(choice(ctx, "Reveal · " + p.actor, reveal));
      }
      rows.push(readoutLine("Conditional first play · later plays unknown"));
    }
    const active = entities.find((e) => e.id === actor);
    if (active?.is_player) {
      rows.push(readoutLine("Hand · select a card, then confirm its recipient"));
      const hand = document.createElement("div");
      for (const [i, copy] of active.hand.entries()) {
        const slot = active.hand_slots![i],
          ticket = s.capture(slot);
        const card = displayCard(s.effectiveCard(copy.split("#")[0]));
        const legal = b.getLegalTargets(ticket.battle!);
        const el = button(
          slot +
          1 +
          " · " +
          card.name +
          (card.upgrade_tier ? " +" + card.upgrade_tier : "") +
          " · " +
          card.energy_cost +
          " Energy",
          () => {
            if (b.selectCard(ticket.battle!).ok) ctx.refresh();
          },
          !legal.length,
        );
        el.dataset.slot = String(slot);
        el.title = card.effects
          .map((m) => m.stat + " " + m.operation + " " + m.value + " " + m.target)
          .join(", ");
        el.style.order = String(slot);
        hand.append(el);
      }
      hand.className = "hf-hand";
      for (const child of Array.from(hand.children))
        (child as HTMLElement).style.gridColumn = String(Number((child as HTMLElement).dataset.slot) + 1);
      rows.push(hand);
      if (b.selection) {
        const selected = b.selection;
        for (const p of picks)
          if (p.kind === "play" && p.copy === selected.copy) {
            const preview = b
              .previewPlay(selected, p.target)
              .events.flatMap((e) =>
                "damageRaw" in e
                  ? [e.id + " " + units(e.healingRaw - e.damageRaw) + " HP"]
                  : e.type === "grant"
                    ? [e.id + " " + e.term.stat]
                    : [],
              );
            if (h) preview.push("After hit · " + b.wounds(p).map(r => r.id + " " + units(r.after)).join(" · "));
            const el = choice(ctx, "Confirm · " + (p.target ?? "automatic") + " " + preview.join(", "), p);
            el.dataset.target = p.target ?? "automatic";
            rows.push(el);
          }
        rows.push(
          button("Cancel", () => {
            b.cancelSelection();
            ctx.refresh();
          }),
        );
      }
      rows.push(choice(ctx, "End turn", { kind: "end" }));
    } else if (h) rows.push(readoutLine(h.queue.length ? "Next · " + h.queue[0] : "Final forecast · confirm once"));
    else rows.push(readoutLine(active ? "Enemy acting" : "Next · " + (b.previewTurnOrder(1)[0] ?? "")));
  }
}
export const encounterScreen: ScreenDefinition = {
  name: "encounter",
  render(ctx) {
    const s = ctx.stepper,
      b = s.getCombatStepper();
    const rows = s.party.map((e) =>
      readoutLine(
        (e.id === b?.currentActor ? "▶ " : "") +
        (e.is_player ? "Ally " : "Foe ") +
        e.name +
        " · " +
        e.id +
        (e.is_alive
          ? " · HP " +
          units(getCurrentStat(e, Stat.HP)) +
          "/" +
          units(maximumHp(e)) +
          " · Energy " +
          units(e.current_energy) + " · Speed " + units(getCurrentStat(e, Stat.Speed)) + " (base " + units(e.base_stats.Speed) + ")"
          : " · fallen"),
      ),
    );
    controls(ctx, rows);
    const panel = makePanel({
      title: s.encounter!.name,
      readout: s.encounter!.narrative_position + " · " + s.encounter!.type,
      body: rows,
      advanceLabel: ctx.suggested,
      onAdvance: ctx.advance,
    });
    if (b?.selection) panel.querySelector<HTMLButtonElement>("[data-advance]")!.disabled = true;
    return panel;
  },
};
