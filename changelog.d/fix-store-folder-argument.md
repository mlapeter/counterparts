- **A blank `dataDir` in the configuration now means none.** The hooks used to start a memory in whatever folder they
  ran in; they open your own store now, as the memory server does. If memories seem to be missing, look for a
  `counterparts.sqlite` in the folders you ran your AI in; `counterparts import <that file> --dir ~/.counterparts/store` puts that
  memory in use, in place of the one you have now (which is set aside, not deleted): it doesn't merge the two.
- **For code that opens a store itself:** a mistake in the argument (a path where the options go, `dir` with no value,
  `dataDir` for `dir`) is refused in words. It used to open your own store, or the folder you were in. Leaving `dir` out still means the default.
