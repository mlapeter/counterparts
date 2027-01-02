/** For the seeded worlds (`sync-end-to-end-seeds`, `-pairs`): which seeds, and what a seed rolls. */

/** "40": one to forty; "17-20": those. */
export function range(s: string): readonly [number, number] {
  const two = /^(\d+)-(\d+)$/.exec(s);
  return two === null ? [1, Number(s)] : [Number(two[1]), Number(two[2])];
}

/** mulberry32: the same numbers for the same seed, on any machine. */
export function dice(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
