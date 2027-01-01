/** A person's or a session's own archive on another computer (`archive`). Builder D. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const archive: Handler<"archive"> = notBuilt;
