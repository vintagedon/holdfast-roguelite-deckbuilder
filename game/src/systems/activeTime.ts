/** Browser-only stopwatch. Never serialize wall time or a monotonic origin. */
export type Activity = "planning" | "hazard" | "event" | "settlement" | "stronghold" | "final";
export type Session = {
  totals: Record<Activity, number>;
  mode: "unassisted" | "assisted" | "replay";
  paused: boolean;
  intervals: { activity: Activity; ms: number }[];
};
export class ActiveTime {
  private since: number;
  private activity: Activity | null = null;
  private hidden = false;
  private session: Session;

  constructor(private now = () => performance.now(), saved?: Session) {
    this.since = now();
    this.session = saved ? structuredClone(saved) : {
      mode: "unassisted", paused: false, intervals: [],
      totals: { planning: 0, hazard: 0, event: 0, settlement: 0, stronghold: 0, final: 0 }
    };
  }
  private settle() {
    const now = this.now();
    if (this.activity && !this.hidden && !this.session.paused) {
      const ms = now - this.since;
      this.session.totals[this.activity] += ms;
      this.session.intervals.at(-1)!.ms += ms;
    }
    this.since = now;
  }
  enter(activity: Activity | null) {
    this.settle();
    if (activity && activity !== this.activity) this.session.intervals.push({ activity, ms: 0 });
    this.activity = activity;
  }
  hide(hidden: boolean) { this.settle(); this.hidden = hidden; }
  pause() { this.settle(); this.session.paused = !this.session.paused; }
  label(mode: Session["mode"]) { this.session.mode = mode; }
  read() { this.settle(); return structuredClone(this.session); }
}
