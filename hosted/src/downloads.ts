/**
 * THE DOWNLOADS' PLACES (OWN1). A download is a copy of somebody's memory, in plain text, on the same disk the stores are
 * on, for as long as its reader takes. So: one of a kind per account, and not too much together; and when the account is
 * deleted, its copies go at once. Never by how many accounts: a few small ones that don't read would keep everybody out.
 *
 * The readable one's zip is also MADE one at a time: the render and the zip hold the process. Sending it holds no one up.
 */
export type DownloadKind = "readable" | "sqlite";
const MB = 1024 * 1024;
/** No new one while other accounts' take as many bytes. The SQLite file has more room: it is the whole memory, to take elsewhere. */
export const DOWNLOAD_BYTES: Readonly<Record<DownloadKind, number>> = { readable: 256 * MB, sqlite: 1024 * MB };

/** One download, from the press of the button until its file is gone. */
export interface DownloadPlace {
  /** The account was deleted meanwhile: nothing more is sent. */
  readonly ended: boolean;
  /** Made, or failed: the next may be made. */
  made(): void;
  /** It is being sent. One of the kind this account asked for before, and is still being sent, is let go: the newer is wanted. */
  send(bytes: number, letGo: () => void, remove: () => void): void;
  /** Sent, or not: its place is free. */
  done(): void;
}

interface Open {
  readonly personId: string;
  readonly kind: DownloadKind;
  making: boolean;
  ended: boolean;
  /** Its store's size until it is made, then its own. */
  bytes: number;
  letGo: () => void;
  remove: () => void;
}

export class Downloads {
  private readonly open = new Set<Open>();
  private readonly limits: Readonly<Record<DownloadKind, number>>;

  constructor(limits = DOWNLOAD_BYTES) {
    this.limits = limits;
  }

  /** A place to make one of a store of `size` bytes; or why not: another is being made, or other accounts' take the room. */
  begin(personId: string, kind: DownloadKind, size: number): DownloadPlace | "making" | "waiting" {
    const all = [...this.open].filter((o) => o.kind === kind);
    if (kind === "readable" && all.some((o) => o.making)) return "making";
    // An account's largest, not all it has asked for at once: only the last of those stays.
    const others = new Map<string, number>();
    for (const o of all) if (o.personId !== personId) others.set(o.personId, Math.max(o.bytes, others.get(o.personId) ?? 0));
    if ([...others.values()].reduce((a, b) => a + b, 0) >= this.limits[kind]) return "waiting";
    const nothing = (): void => undefined;
    const mine: Open = { personId, kind, making: true, ended: false, bytes: size, letGo: nothing, remove: nothing };
    this.open.add(mine);
    return {
      get ended() {
        return mine.ended;
      },
      made: () => void (mine.making = false),
      send: (bytes, letGo, remove) => {
        for (const o of this.open) if (o !== mine && o.personId === personId && o.kind === kind) o.letGo();
        Object.assign(mine, { making: false, bytes, letGo, remove });
      },
      done: () => void this.open.delete(mine),
    };
  }

  /** The account is being deleted: its downloads stop, and their files are gone when this returns (one still being made goes as soon as it is). */
  end(personId: string): void {
    for (const o of this.open) {
      if (o.personId !== personId) continue;
      o.ended = true;
      o.letGo();
      o.remove();
    }
  }

  /** How many are being sent now. */
  get underWay(): number {
    return [...this.open].filter((o) => !o.making).length;
  }
}
