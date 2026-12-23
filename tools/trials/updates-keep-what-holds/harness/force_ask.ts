// Prints the product's own Stop ask (hooks.ts#stopAsk) for a session and chapter, word for word, from the arm's package.
const pkg = process.argv[4];
if (!pkg) throw new Error("force_ask: name the package");
const { stopAsk } = await import(`${pkg}/src/adapters/claude-code/hooks.ts`);
process.stdout.write(stopAsk(process.argv[2], Number(process.argv[3] ?? "1")));
