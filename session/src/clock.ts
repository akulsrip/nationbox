/**
 * Wall clock and timers, injected so the session stays free of browser and Node APIs and tests can
 * drive time by hand (see `ManualClock`).
 */
export interface Clock {
  /** Milliseconds, only differences matter. */
  now(): number;
  /** Wall-clock time as ISO text (save headers). */
  iso(): string;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

interface Timer {
  id: number;
  at: number;
  every: number | null;
  fn: () => void;
}

/** A clock that only moves when `advance` is called. Timers fire in time order. */
export class ManualClock implements Clock {
  private t = 0;
  private nextId = 1;
  private timers: Timer[] = [];
  /** Extra milliseconds each `now()` call adds, to simulate slow ticks. */
  drift = 0;

  now(): number {
    this.t += this.drift;
    return this.t;
  }
  iso(): string {
    return `manual-clock+${this.t}ms`;
  }
  setInterval(fn: () => void, ms: number): unknown {
    const id = this.nextId++;
    this.timers.push({ id, at: this.t + ms, every: ms, fn });
    return id;
  }
  setTimeout(fn: () => void, ms: number): unknown {
    const id = this.nextId++;
    this.timers.push({ id, at: this.t + ms, every: null, fn });
    return id;
  }
  clearInterval(handle: unknown): void {
    this.timers = this.timers.filter((x) => x.id !== handle);
  }
  clearTimeout(handle: unknown): void {
    this.clearInterval(handle);
  }
  /** Move time forward, firing every timer that comes due on the way. */
  advance(ms: number): void {
    const end = this.t + ms;
    for (;;) {
      const due = this.timers
        .filter((x) => x.at <= end)
        .sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (!due) break;
      this.t = Math.max(this.t, due.at);
      if (due.every !== null) due.at += due.every;
      else this.timers = this.timers.filter((x) => x !== due);
      due.fn();
    }
    this.t = Math.max(this.t, end);
  }
  get pending(): number {
    return this.timers.length;
  }
}
