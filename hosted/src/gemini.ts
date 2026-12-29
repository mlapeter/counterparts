/**
 * THE GEMINI ADDRESS, `/mcp/gemini/v1` (2026-12-27): a second MCP address over the same memory, for a client whose
 * directory wants few tools and results that hold saved information alone. What it offers and answers is
 * `gemini-notes.ts`; here, only which address it is and whether it is on.
 *
 * Off unless `HOSTED_GEMINI` is exactly `on`: off, every path of it answers as any unknown one does. Its version is in
 * its path because a directory keeps the list it read, so a later shape gets a path of its own.
 *
 * A TOKEN IS FOR ONE ADDRESS: the one its sign-in named as `resource` (`oauth.ts`). A sign-in that names none is for
 * `/mcp`, as it always was, so its token is refused here and the person has to connect again: nothing says which
 * address they meant, and this file doesn't guess. IF A REAL GEMINI CONNECTION FAILS WITH A 401 RIGHT AFTER ALLOW, LOOK HERE FIRST: did its
 * `/oauth/authorize` carry `resource=<origin>/mcp/gemini/v1`?
 */
export const GEMINI_PATH = "/mcp/gemini/v1";
export const GEMINI_PATHS: ReadonlySet<string> = new Set([GEMINI_PATH, `${GEMINI_PATH}/`]);

/** `HOSTED_GEMINI`: on is the one word `on`; unset, blank or anything else is off. */
export const geminiOn = (env: Record<string, string | undefined>): boolean => (env["HOSTED_GEMINI"] ?? "").trim() === "on";
