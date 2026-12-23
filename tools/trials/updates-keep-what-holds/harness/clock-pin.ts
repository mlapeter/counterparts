// Preloaded into Counterparts processes (hook, MCP server) so their clock reads the pinned time
// plus time elapsed. RVM_CLOCK_OFFSET_MS = pinned - real, in ms. (Copied from ~/random/knows-me-test/clock-pin.ts.)
const off = Number(process.env.RVM_CLOCK_OFFSET_MS ?? "0");
if (Number.isFinite(off) && off !== 0) {
  const RealDate = Date;
  class PinnedDate extends RealDate {
    constructor(...a: any[]) {
      if (a.length === 0) super(RealDate.now() + off);
      else super(...(a as [any]));
    }
    static now(): number {
      return RealDate.now() + off;
    }
  }
  (globalThis as any).Date = PinnedDate;
}
