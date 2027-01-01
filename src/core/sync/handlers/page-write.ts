/** The self page written on another computer (`page.write`): `../page.ts`. Builder E. */
import { takePage } from "../page.js";
import type { Handler } from "../apply.js";

export const pageWrite: Handler<"page.write"> = takePage;
