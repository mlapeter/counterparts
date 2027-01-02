/**
 * THE DOWNLOADS' PLACES (OWN1). A download is a copy of somebody's memory, in plain text, on the same disk the stores are
 * on, for as long as its reader takes. So: one of a kind per account, a few in all, and not too much together; and when
 * the account is deleted, its copies go at once.
 *
 * The readable one's zip is also MADE one at a time: the render and the zip hold the process. Sending it holds no one up.
 */
export type DownloadKind = "readable" | "sqlite";
export interface DownloadLimits {
  /** Accounts that may have one under way. */
  readonly count: number;
  /** No new one while as much waits for its readers. */
  readonly bytes: number;
}
const MB = 1024 * 1024;
/** The SQLite file has more room: it is the whole memory, to take elsewhere. */
export const DOWNLOAD_LIMITS: Readonly<Record<DownloadKind, DownloadLimits>> = { readable: { count: 8, bytes: 256 * MB }, sqlite: { count: 10, bytes: 1024 * MB } };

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
  bytes: number;
  letGo: () => void;
  remove: () => void;
}

export class Downloads {
  private readonly open = new Set<Open>();
  private readonly limits: Readonly<Record<DownloadKind, DownloadLimits>>;

  constructor(limits = DOWNLOAD_LIMITS) {
    this.limits = limits;
  }

  /** A place to make one; or why not: another is being made, or enough wait for their readers (this account's own aside). */
  begin(personId: string, kind: DownloadKind): DownloadPlace | "making" | "waiting" {
    const all = [...this.open].filter((o) => o.kind === kind);
    if (kind === "readable" && all.some((o) => o.making)) return "making";
    const others = all.filter((o) => o.personId !== personId);
    const { count, bytes } = this.limits[kind];
    if (new Set(others.map((o) => o.personId)).size >= count || others.reduce((a, o) => a + o.bytes, 0) >= bytes) return "waiting";
    const nothing = (): void => undefined;
    const mine: Open = { personId, kind, making: true, ended: false, bytes: 0, letGo: nothing, remove: nothing };
    this.open.add(mine);
    return {
      get ended() {
        return mine.ended;
      },
      made: () => void (mine.making = false),
      send: (size, letGo, remove) => {
        for (const o of this.open) if (o !== mine && o.personId === personId && o.kind === kind) o.letGo();
        Object.assign(mine, { making: false, bytes: size, letGo, remove });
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
