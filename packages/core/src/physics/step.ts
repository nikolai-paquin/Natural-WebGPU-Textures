// A fixed-rate clock for the simulations (cloth, the pool's ripples, fur, the poured fluid): shared by several
// families, so it lives in the base entry.

/**
 * A fixed-rate clock: banks the frame's seconds and spends them in whole steps of `step` seconds, at most `cap`
 * steps a frame. A slow frame drops the time it cannot spend instead of running long steps, so the cloth slows down
 * rather than blowing up, and a pause (a hidden tab) never comes back as a burst.
 */
export class FixedStep {
  private bank = 0;
  constructor(readonly step = 1 / 120, readonly cap = 4) {}

  /** Adds dt seconds and calls fn once per whole step due; returns how many steps were taken. */
  advance(dt: number, fn: (h: number) => void): number {
    this.bank += Math.max(0, dt);
    let n = 0;
    while (this.bank >= this.step && n < this.cap) { fn(this.step); this.bank -= this.step; n++; }
    if (n === this.cap) this.bank = Math.min(this.bank, this.step); // (behind: let the rest go)
    return n;
  }
}
