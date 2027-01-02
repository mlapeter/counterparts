- **A blank `dataDir` in the configuration now means none.** The hooks used to start a memory in whatever folder they
  ran in; they open your own store now, as the memory server does.
- **For code that opens a store itself:** a mistake in the argument (a path where the options go, `dir` with no value,
  `dataDir` for `dir`) is refused in words. It used to open your own store. Leaving `dir` out still means the default.
