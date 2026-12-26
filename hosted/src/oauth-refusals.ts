/**
 * WHY A CONNECT WAS REFUSED, AS A LOG LINE SAYS IT (2026-12-26). The counts (`errors.ts`) say how many
 * `oauth.authorize.invalid_request` a day had, not which of a dozen causes, and our own pages (the Allow page, the
 * sign-in link) refused without a count or a line. Now each refusal of a connect is one line:
 *
 *   [hosted] oauth.refused step=return client=claude reason=already-finished n=1
 *
 * Every word is from a fixed list here (`STEPS`, `CLIENT_TYPES`, `REASONS`). The library's description is only COMPARED
 * with its own constants, never passed on: it can echo a request. So no email, id, IP, parameter, client name, redirect
 * URL, state, code or token can be in a line. A refused refresh keeps its own line (`oauth.refresh.refused`).
 *
 * `oauth.recovered` is the same line for the other half of `link-elsewhere`: that connect was signed in by the code and finished.
 *
 * THINNED by step, client and reason together, by the hour (`RefusalLines`): the first five are each said, then the
 * 10th, 100th, 1,000th and every 1,000th. Not `saidAt` over the process's life, as the 401s are: this is for the two
 * refusals in a day, and that would leave out the second. The keys come from the lists, so a flood is a bounded number of lines.
 */
import { saidAt } from "./server.js";

/** Where in a connect: the app registers, asks (`authorize`), the person signs in, allows, goes back (`return`), and the app trades its code (`token`). */
export const STEPS = ["register", "authorize", "sign-in", "allow", "return", "token"] as const;
export type Step = (typeof STEPS)[number];

/** `local`: an app that returns only to this computer. `unknown`: no app could be told from the request. */
export const CLIENT_TYPES = ["claude", "claude-code", "chatgpt", "gemini", "cursor", "vscode", "local", "other", "unknown"] as const;
export type ClientType = (typeof CLIENT_TYPES)[number];

export const REASONS = [
  // the sign-in itself
  "already-finished", // its answer was read already (Back, a reload, "continue" pressed late): often connected
  "cookie-missing", // still waiting here, but this browser doesn't have its cookie: another browser, or cookies lost
  "expired-or-finished", // gone, and this process didn't see it finish
  "session-changed",
  "another-sign-in",
  "form-expired",
  "link-elsewhere", // the emailed link was opened in another browser: told to go back; `oauth.recovered` if the code then finishes the connect
  "link-used",
  "link-expired",
  "link-unknown",
  "code-wrong",
  "account-suspended",
  // the person's answer, or ours for them
  "person-declined",
  "stuck-after-allow",
  // what the app sent
  "client-id-missing",
  "client-unknown",
  "client-document-unreachable",
  "client-metadata",
  "redirect-uri-missing",
  "redirect-uri",
  "response-type",
  "response-mode",
  "pkce-missing",
  "pkce-method",
  "pkce-format",
  "pkce-mismatch",
  "prompt",
  "prompt-none",
  "max-age",
  "scope",
  "resource",
  "request-object",
  "parameter-twice",
  "parameter-missing",
  "code-unknown",
  "code-expired",
  "code-reused",
  "client-mismatch",
  "grant-gone",
  "client-auth",
  "body",
  "rate-limit",
  "other",
] as const;
export type Reason = (typeof REASONS)[number];

/** What Allow tells an app whose sign-in couldn't finish (the loop guard, CG2), or that asked for no `memory`: matched below. */
export const STUCK_DESCRIPTION = "the sign-in could not finish after Allow; start connecting again from the app";
export const DECLINED_DESCRIPTION = "the person declined";
export const ONLY_SCOPE_DESCRIPTION = "this server offers only";

/** The reason for an error the OAuth library raised (9.13.0, pinned), `other` when its words aren't ones we know. */
export function reasonOf(err: unknown): Reason {
  const e = (err !== null && typeof err === "object" ? err : {}) as Record<string, unknown>;
  const code = typeof e["error"] === "string" ? e["error"] : "";
  const said = typeof e["error_description"] === "string" ? e["error_description"] : "";
  const detail = typeof e["error_detail"] === "string" ? e["error_detail"] : "";
  switch (code) {
    case "invalid_request":
      if (said.startsWith("missing required parameter")) {
        if (said.includes("'client_id'")) return "client-id-missing";
        if (said.includes("'redirect_uri'")) return "redirect-uri-missing";
        return said.includes("'response_type'") ? "response-type" : "parameter-missing";
      }
      if (said.endsWith("must not be provided twice")) return "parameter-twice";
      if (said.startsWith("Authorization Server policy requires PKCE")) return "pkce-missing";
      if (said.includes("code_challenge_method")) return "pkce-method";
      if (said.startsWith("code_challenge ") || said.startsWith("code_verifier ")) return "pkce-format";
      if (said.includes("max_age")) return "max-age";
      if (said.startsWith("requested response_mode")) return "response-mode";
      if (said.startsWith("unsupported prompt") || said.startsWith("prompt none")) return "prompt";
      if (said === "interaction session and authentication session mismatch" || said === "session not found" || said === "session principal changed") return "session-changed";
      if (said.startsWith("failed to parse the request body") || said.includes("content-type bodies are supported")) return "body";
      return said.includes("client authentication") || said.includes("authorization header") || said === "client_id mismatch" ? "client-auth" : "other";
    case "invalid_client":
      if (said.startsWith("client_id metadata document fetch")) return "client-document-unreachable";
      return said === "client is invalid" || detail === "client not found" ? "client-unknown" : "client-auth";
    case "invalid_client_metadata":
      return "client-metadata";
    case "invalid_redirect_uri":
      return "redirect-uri";
    case "invalid_target":
      return "resource";
    case "invalid_scope":
      return "scope";
    case "unsupported_response_type":
      return "response-type";
    case "unsupported_response_mode":
      return "response-mode";
    case "login_required":
    case "consent_required":
    case "interaction_required":
      return "prompt-none";
    case "request_not_supported":
    case "request_uri_not_supported":
      return "request-object";
    case "access_denied":
      if (said === STUCK_DESCRIPTION) return "stuck-after-allow";
      if (said.startsWith(ONLY_SCOPE_DESCRIPTION)) return "scope";
      return said === DECLINED_DESCRIPTION ? "person-declined" : "other";
    case "invalid_grant":
      if (detail.endsWith("code not found")) return "code-unknown";
      if (detail.endsWith("code is expired")) return "code-expired";
      if (detail.endsWith("already consumed")) return "code-reused";
      if (detail.endsWith("redirect_uri mismatch")) return "redirect-uri";
      if (detail.startsWith("code_verifier")) return "pkce-mismatch";
      if (detail === "client mismatch") return "client-mismatch";
      return detail.startsWith("grant ") ? "grant-gone" : "other";
    default:
      return "other";
  }
}

const SAID_EACH = 5;
const HOUR_MS = 60 * 60 * 1000;

/** The lines, thinned (above). `say` is told the detail only: `step=… client=… reason=… n=…`. */
export class RefusalLines {
  private readonly seen = new Map<string, { since: number; n: number }>();
  private readonly say: (detail: string) => void;
  private readonly now: () => number;
  constructor(say: (detail: string) => void, now: () => number = Date.now) {
    this.say = say;
    this.now = now;
  }

  /** One refusal. Never throws: a log, not a gate. */
  refused(step: Step, client: ClientType, reason: Reason): void {
    try {
      const key = `step=${step} client=${client} reason=${reason}`;
      const at = this.now();
      let w = this.seen.get(key);
      if (w === undefined || at - w.since >= HOUR_MS) this.seen.set(key, (w = { since: at, n: 0 }));
      w.n += 1;
      if (w.n <= SAID_EACH || saidAt(w.n)) this.say(`${key} n=${String(w.n)}`);
    } catch {
      /* a log, not a gate */
    }
  }
}
