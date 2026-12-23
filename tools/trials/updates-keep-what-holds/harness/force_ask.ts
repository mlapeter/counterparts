// Prints the product's own Stop ask (hooks.ts#stopAsk) for a session and chapter, word for word.
// 12-21: the package comes from argv[4] (stop_wrap.py derives it from the hook command, i.e. the arm's STORY_CP_PKG).
// Before 12-21 this imported the GLOBAL install, so every arm's forced end-of-week ask used the global wording.
const GLOBAL = "/Users/mlapeter/.bun/install/global/node_modules/counterparts";
const pkg = process.argv[4] || GLOBAL;
if (!process.argv[4]) process.stderr.write("force_ask: no package given, using the global install\n");
const { stopAsk } = await import(`${pkg}/src/adapters/claude-code/hooks.ts`);
process.stdout.write(stopAsk(process.argv[2], Number(process.argv[3] ?? "1")));
