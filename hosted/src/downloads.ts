/**
 * THE READABLE DOWNLOAD'S PLACES (OWN1). Its zip is MADE one at a time: the render and the zip hold the process. Once
 * made, sending it takes as long as the reader takes, so that holds no one up; but each waits on the disk, in plain
 * text, until it is sent. So: one per account, a few in all, and not too much together.
 */
export const DOWNLOADS_AT_ONCE = 8;
export const DOWNLOADS_BYTES = 256 * 1024 * 1024;

export class ReadableDownloads {
  private making = false;
  private readonly sending = new Map<string, { readonly bytes: number; readonly letGo: () => void }>();

  private readonly limits: { readonly count: number; readonly bytes: number };

  constructor(limits = { count: DOWNLOADS_AT_ONCE, bytes: DOWNLOADS_BYTES }) {
    this.limits = limits;
  }

  /** The place to make one, or false: another is being made, or enough are still being read (this account's own aside). */
  begin(personId: string): boolean {
    const others = [...this.sending].filter(([id]) => id !== personId).map(([, s]) => s.bytes);
    if (this.making || others.length >= this.limits.count || others.reduce((a, b) => a + b, 0) >= this.limits.bytes) return false;
    this.making = true;
    return true;
  }

  /** Made, or failed: the next may begin. */
  made(): void {
    this.making = false;
  }

  /** It is being sent. One this account asked for before, and is still being sent, is let go: the newer is wanted. */
  send(personId: string, bytes: number, letGo: () => void): () => void {
    this.sending.get(personId)?.letGo();
    const mine = { bytes, letGo };
    this.sending.set(personId, mine);
    return () => {
      if (this.sending.get(personId) === mine) this.sending.delete(personId);
    };
  }

  /** How many are being sent now. */
  get underWay(): number {
    return this.sending.size;
  }
}
