/** What another computer found still saying a deleted memory on another computer (`delete.found`). Builder E. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const deleteFound: Handler<"delete.found"> = notBuilt;
