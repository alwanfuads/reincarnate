/** Fixed-timestep accumulator: the simulation runs at the same speed on every device. */
export class FixedStepper {
  private acc = 0;

  constructor(
    private readonly step: number,
    private readonly maxSteps: number,
    private readonly tick: () => void,
  ) {}

  /** Runs the due ticks and returns the interpolation factor (0..1) for rendering. */
  advance(dt: number): number {
    this.acc += Math.max(0, dt);
    let n = 0;
    while (this.acc >= this.step && n < this.maxSteps) {
      this.tick();
      this.acc -= this.step;
      n++;
    }
    // Too far behind (background tab, long stall): drop the debt, do not spiral.
    if (this.acc >= this.step) this.acc = 0;
    return this.acc / this.step;
  }

  reset(): void {
    this.acc = 0;
  }
}
