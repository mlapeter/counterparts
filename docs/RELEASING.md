# Releasing (2026-10-10)

How a release has been cut so far, in the order it happens. It is a working record, not a
rule: change it when a release teaches something new. The plugin's pin and the single
binary each have their own detail, linked below rather than repeated.

## 1. The release commit

Branch `release/<version>` from master at the commit being released. The release commit
sets the version in five places, moves one example, and sets the release date in one
(`RELEASE_DATE`, below):

- `package.json` `"version"`;
- `SERVER_VERSION` in `src/adapters/mcp/server-words.ts` (the version the memory server reports;
  an open session compares it to say "Counterparts was updated");
- `"version"` in `.claude-plugin/plugin.json`;
- both `"version"`s in `server.json` (the MCP Registry listing; `test/mcp.test.ts` holds them
  to package.json). Publishing the listing is the owner's step after npm (`mcp-publisher
  publish`), and section 5, step 5 checks it. Until the owner picks one, the listing has two
  variants: `server.json` (hosted included: it names `https://app.counterparts.ai/mcp` under
  `remotes`) and `server.local-only.json` (no `remotes`, its own description). The same test
  holds the second to the first in everything but `description` and `remotes`, so its two
  `"version"`s move here too. To publish the local-only one instead, before the release
  commit: `cp server.local-only.json server.json`. Once one is picked the second file can be
  deleted (the test then reads `server.json` alone). `mcp-publisher validate <file>` checks
  either against the registry's rules without publishing;
- the marketplace entry's `"ref"` in `.claude-plugin/marketplace.json`, as `v<version>`.
  Since 0.3.22 the entry's `url` is the bundle repository,
  `https://github.com/counterparts-ai/counterparts-plugin.git` (3b), so the ref names
  that repository's tag; only the ref moves.

The example of that entry in [plugin.md](plugin.md#releases-only-the-marketplace-pins-a-tag)
(`"ref": "v<version>"`) moves with it.

**A release that carries a store-format bump** also sets `SHIPPED_STORE_FORMAT` to
`SCHEMA_VERSION` (`src/core/store/operational.ts`). Until then a dev build won't upgrade the
default store, and the release job, `npm publish` from a folder, the plugin bundle and
`single-binary/build.ts --release` all refuse while the two differ.

**The split (two plugins, [plugin.md, "Two
plugins"](plugin.md#two-plugins-2026-10-20-our-own-marketplace-lightly-held)).** First
check whether this release is `FIRST_SPLIT_RELEASE` (`tools/plugin-bundle/build.ts`) or
later:

- **Not the split release, but the version reaches it?** Raise `FIRST_SPLIT_RELEASE` to the
  release the split will ship in, first. On purpose, `build.ts --flavor full` refuses at
  `FIRST_SPLIT_RELEASE` or later (a tripwire), and `test/plugin.test.ts` then wants the
  sidebar's entry in the marketplace.
- **The split release:** the release commit also adds the second marketplace entry,
  `counterparts-sidebar`, a `url` source at
  `https://github.com/counterparts-ai/counterparts-sidebar.git`, `"ref": "v<version>"`,
  with `"description": "A pane beside the chat that shows what your counterpart's memory is
  doing, with a fox. Installs counterparts with it."` and `"category": "memory"` (the words
  `tools/plugin-loop/split.sh`'s `market()` tests with).
  `test/plugin.test.ts` requires that entry exactly from `FIRST_SPLIT_RELEASE` on, with
  both pins at `v<version>`.

`test/mcp.test.ts` fails until `SERVER_VERSION` agrees with `package.json`, and
`test/plugin.test.ts` until the plugin's version and the pin do
([plugin.md, "Releasing: move the pin"](plugin.md#releasing-move-the-pin)).

In the same commit, or a second one:

- **CHANGELOG:** first run `bun tools/changelog/stitch.ts`, which appends every
  `changelog.d/` fragment to the end of `## Unreleased` (oldest first), and every
  `docs/decisions.d/` fragment to the end of "Decisions to review" in `docs/IMPROVEMENTS.md`
  (before its "Also noted", in merge order; [decisions.d/README.md](decisions.d/README.md)),
  and deletes them; commit all of it.
  Then fold `## Unreleased` into `## <version> — <YYYY-MM-DD>`, with a short plain
  paragraph on top: what changed for someone using it, and anything they have to do after
  upgrading. The empty Unreleased heading goes until the next change brings it back (the
  stitch puts it back when it is gone). A hotfix branched off a released tag can edit
  `CHANGELOG.md` directly; fragments are for pull requests against master
  ([changelog.d/README.md](../changelog.d/README.md)).
- **Store format:** check `SCHEMA_VERSION` (`src/core/store/operational.ts`) and
  `CACHE_SCHEMA_VERSION` (`src/core/store/cache.ts`) against the last release. When neither
  moved, the entry can say "no store-format change". When one did, the rollback below has
  to say what the older version does with the newer store. When one did, the CHANGELOG
  paragraph on top also says: after updating, run /reload-plugins in every open Claude Code
  window, or restart Claude Code.
- **Release date:** `RELEASE_DATE` in `src/adapters/update-check.ts` moves with
  `SERVER_VERSION`, to the date in the CHANGELOG heading (`test/update-check.test.ts` holds
  the two together). A copy that makes no update check says, 30 days after it, that a newer one may be out.
- **Who hears of this release** (U1b): `package.json` `"counterparts": { "updates": … }`,
  which npm's `/latest` returns to every install's daily check. Carry the floors forward;
  they only move up. Raise `tellBelow` to this version when everyone below it should hear
  once (a store-format change, a fix worth taking); raise `urgentBelow` for one they must
  take soon. `tellBehind` (3) is how many releases behind is worth a line on its own. Set
  `"plugin": false` when the plugin pin is not moving with this release, so plugin installs
  aren't sent to an update that isn't there. Then copy the floors into `PREVIOUS_FLOORS` in
  `test/update-check.test.ts`, which keeps the next release from lowering them.
- **The gate:** if this release ships or changes the update check, the live
  counterparts.ai/privacy page must already say so (check the page itself, not the site repo).
- **ROADMAP "Now":** the npm row names the new version, and "On master, not released" is
  emptied.

## 2. The checks

**What Claude Code sends our hooks, refreshed each release** (2026-12-22). The hooks answer
only Claude Code's own input, told by two field names it never sends
(`bin/hook.ts#fromClaudeCode`). `test/plugin-hook-command.test.ts` holds the top-level key
names of each event, with the versions they were captured from. Run
`node tools/door/hook-keys.mjs <dir outside home>`: it captures them from the installed
Claude Code (no login), and fails if a hook of ours would stay silent. Then update the list.

**In CI, on the exact release commit.** Pushing `release/<version>` runs
`.github/workflows/tests.yml` on that commit. A push is what gets the commit itself: the run
on the pull request tests a merge of the branch into master. Push once `binaries.json` is
committed (section 3). The push run is:

- the typecheck, the changelog check, the Node smokes on 22.15 and 24, and the hosted tests;
- the suite, on Linux in `America/Denver` and `Pacific/Kiritimati` and on macOS in Denver, each in
  four parts, and `all passed`, which is red unless every job before it succeeded and every test
  file ran once in each;
- then, once those pass, the `release` jobs, all on one tarball packed once in the run:
  - the package scan (`tools/audit/scan-personal.ts --tarball`), against the highest version
    below this one on npm. Its verdict is at the bottom of the step and in the summary. A new
    key, a new hit in a hard class (a mailbox, a home path, a session or run id, a scratchpad
    or transcript path) or a file that doesn't belong (`.claude-plugin/`, `.github/`,
    `hooks/`, `commands/`, `test/`, `hosted/`, `dist/`, `docs/harvest/`, tools other than the
    install loop, a scratch folder, a store, `.env`, `.npmrc`, an archive) fails the job,
    printing the class, the file and the line and never the text, then what to do about it.
    New and missing files, sizes, exports and new soft hits (the owner's name, `~/` paths) are
    listed, and reading them is the release agent's job: every new or missing file should
    have a reason;
  - the install loop on that file, on Linux and macOS (`INSTALL_LOOP_TARBALL`): a stranger's
    install in a throwaway HOME;
  - the live dashboard tests (`test/dashboard-*-live.test.ts`), with chromium installed. A
    skip here is a failure.

The same push runs `.github/workflows/windows.yml` (W1, 0.3.52), a workflow of its own: the
package packed on Linux, then installed from npm's side and connected on native Windows
(`windows (node 22.15.0)`, `windows (node 24)`) and inside WSL (`wsl (ubuntu 24.04)`).
`fetch-tarball.sh` wants that run green on the commit too. The single binary's
`windows-x64` (`single-binary.yml`) runs on the release pull request, not the push: read it
there.

The run's logs are public, so nothing in it reads a store or a secret. A red job gets a look
at its log (`gh api --allow-escape-sequences repos/<owner>/<repo>/actions/jobs/<id>/logs`: without the flag,
gh 2.103 prints nothing for a log holding colour codes, and `fetch-tarball.sh` read that as no hash, 0.3.54); a job that failed on a
timeout gets one rerun (`gh run rerun <id> --failed`), and a second failure gets a real look.
So does a test the release doesn't touch that has also failed on master: `test/plugin-binary.test.ts`'s
"download once" did, on the Kiritimati suite (0.3.44). A rerun of the failed job keeps the run's id and
runs the `release` jobs it skipped. Report both numbers.

**Before the push, on the laptop, the release job's quick steps.** Nothing runs them on a pull
request, and in CI they come after about 10 minutes of suites, so whatever master has gathered
since the last release turns up here. Pack the commit (`npm pack`; it has matched CI's hash),
then:

```sh
bun tools/audit/scan-personal.ts --tarball <the pack> --against <the last release's tarball>
INSTALL_LOOP_TARBALL=<the pack> tools/install-loop/run.sh
```

A stop costs a minute this way. In 0.3.42 two stops from one merged PR (session ids in a
comment, a heading the install loop still read by its old words) cost a full run each. Settle
the changelog's words here too: `CHANGELOG.md` and `tools/install-loop/run.sh` ship, so a change
to either is a new tarball and a new run. In 0.3.46 a merged change to what a new store's install
gives (the wake's shape on) left four install-loop steps reading the unshaped wake's words: caught
here, fixed on the release branch, and the loop now reads both. In 0.3.47 the scan stopped on three
examples merged code carried, none of them real: a sample `/Users/<name>/…` path in a comment, and
`x = y` lines whose left side ends in token or pass, in a comment and in a changelog fragment.
Reworded on the release branch (prose and comments only, then the binaries again, section 3);
the cheaper place is the pull request, so a fragment or comment that needs an example of a path or
an assignment says it in words (`pad_token` set to `eos_token`).

**On the laptop, on the commit CI passed.** `uptime` first; these run one at a time.

- the check against a copy of the owner's memories, which is private and can't go near a
  public log. The release brief says what to look at. A snapshot carries no cache, so run
  `counterparts verify --dir <the copy> --rebuild --keep-vectors` first (it refuses a store named only by the environment), or recall finds nothing.
  Run that with the last release, not this one, so this release's first open meets the index the owner's store has.
  A snapshot is the database alone: no `spans/` (the capture buffer the write-up ledger reads) and no `sessions/`
  (the registry). A check on what is owed needs `spans/` cloned beside it; a check on what a wake folds as already
  shown today (RF1, 0.3.47) needs the registry entry of the session that showed it, since a told latch whose
  session the registry doesn't hold doesn't count. Clone those read-only from the live store, delete them with the copy;
- the bundles (section 3b), then the plugin loop on the release head, which needs a real
  `claude` ([plugin.md, "The automated loop"](plugin.md#the-automated-loop)):
  `tools/plugin-loop/run.sh --bundle=core`, `--bundle=directory`, and `tools/plugin-loop/split.sh`.
  It installs the working tree under the pin's tag inside its own throwaway clone, so it passes
  before the tag is on GitHub; the one install in it that has to fail is the step naming a
  missing tag;
- the upgrade and the rollback, below, with the tarball from section 4, until they're
  automated;
- people's names other than the owner's: `grep` the tarball, against the last release's, with
  a list kept outside the repository. A list like that can't live in CI. None was kept before
  0.3.42, so that release made one from the person cards on the memory copy
  (`subject_kind = 'person'`) and kept it in the release folder. It's short, so also read the
  capitalized words new since the last release.

A brief asking for a wake byte-identical to the last release's can't be met literally by the
release commit: a handoff in the wake says "release X then, Y now", naming the running version.
Compare the pre-bump commit against the last release's tag for the raw `cmp`, then the extracted
tarball with that one version swapped. Don't use the release worktree for the second: a checkout on
an unmerged branch also adds doctor's Checkout line to the hook's `systemMessage` (0.3.44).
Two things that comparison needs (0.3.45). The same store path on both sides: the wake's tag carries a store id made from
the salt and the path, so two copies at two paths never `cmp` equal; put a fixed `sessions/expansions.salt` in the copy, and
run each side at one path in turn. And a frozen clock, which the code has no switch for: `BUN_OPTIONS=--preload=<a file that
replaces Date>` reaches the hook through its launcher and the detached worker as well. To wait for a worker on a copy, look
for the store's path with `ps -E`: it's in the worker's environment, not its arguments. The laptop's disk has run close to
full: `cp -c` clones a copy instead of writing it, and the Trash doesn't give the space back.

## 3. The single binaries

Before the branch is pushed, after the last change to `src/`, on macOS, in a clean clone of
the release branch, after `bun install --frozen-lockfile`:

```sh
bun tools/single-binary/build.ts --release
```

The branch isn't on GitHub yet, so clone it from the checkout that holds it. Commit the
`.claude-plugin/binaries.json` it writes on the release branch (the clone is left with that
file changed: `git checkout` it there before pulling the commit). Copy the `.gz`
files and `SHA256SUMS` from `dist/single-binary/<version>/` into `single-binary/` in a
release folder outside the clone. The builds aren't byte-reproducible, so the files uploaded at publish have to be
these ones. Any later change to `src/` means building again. Details:
[single-binary.md, "Releasing"](single-binary.md#releasing).

The binaries come before the push because of the commit, not the tarball: `.claude-plugin/`
isn't in the npm package, so CI's pack needs nothing from this step (0.3.41's tree packed
with `binaries.json` deleted gives the hash that was published). But the release commit is
the one that carries the manifest, and `test/plugin-bundle.test.ts` wants its version to
match, so a push before this step is a red suite on a commit that won't be released.

## 3b. The plugin bundle

The plugin as a folder of its own, for the bundle repository
(`counterparts-ai/counterparts-plugin`) and Anthropic's directory
([plugin.md, "The bundle"](plugin.md#the-bundle-for-anthropics-directory)). Since 0.3.22
the marketplace installs from it. Generate the bundles after `binaries.json` is
committed, since the build copies that file and refuses one that names another version;
it takes its version from `package.json`.

From the split release on (`FIRST_SPLIT_RELEASE`, [plugin.md, "Two
plugins"](plugin.md#two-plugins-2026-10-20-our-own-marketplace-lightly-held)), `main` of
the bundle repository takes `--flavor core`, and the sidebar has a repository of its own
(`counterparts-ai/counterparts-sidebar`). The full flavor ships nowhere then, and
`build.ts --flavor full` refuses:

```sh
bun tools/plugin-bundle/build.ts --flavor core <clone of counterparts-plugin, main>
bun tools/plugin-bundle/build.ts --flavor sidebar <clone of counterparts-sidebar, main>
```

Before the split release, `main` took the full flavor:

```sh
bun tools/plugin-bundle/build.ts <clone of the bundle repository>                     # full: main
```

The directory flavor (`--flavor directory`, the `directory` branch) is built only when
the directory steps say so; see the list below.

- Create `counterparts-ai/counterparts-sidebar` **empty** (no README, no licence): the
  build refuses a folder that holds anything but a previous bundle and `.git`.
- The build refuses any flavor but `directory` in a checkout on the `directory` branch,
  and the directory flavor in a checkout on any other branch. The guard reads the branch
  the checkout is on, so check out the `directory` branch itself (`git switch directory`),
  never a detached commit: a detached HEAD names no branch and skips it, as does a plain
  folder with no git (which `tools/plugin-loop/run.sh --bundle=directory` relies on). The
  directory flavor is only ever written into a checkout on the branch named exactly
  `directory`. The directory branch stays as it is until
  the directory steps say otherwise.
- The directory flavor master builds already differs from the held directory submission
  (v0.3.23, under review), and #547 adds to that: `commands/uninstall.md`,
  `src/adapters/host-wiring.js`, `src/adapters/plugin.js`, `src/adapters/cli/install.js`
  and `src/adapters/claude-code/doctor-host.js` (the keep-one advice and doctor's line
  beside the sidebar plugin), `src/adapters/mcp/server.js` and `src/core/onboarding.js`
  (the first meeting's close names `/counterparts` only beside a sidebar); its README is
  unchanged (compared 2026-10-22, master 35642c54 against #547's directory plan). Nobody pushes the `directory` branch while that submission is under review.
  Whoever next touches it rebuilds it on purpose, from the master of that day.
- From 2026-11-17 (#844) the directory flavor's JavaScript is BUNDLED, not one `.js` per
  source: the per-module files named above (`host-wiring.js`, `plugin.js`, `server.js` …)
  are gone, and their code sits in `src/chunks/chunk-<hash>.js` beside the entries (at
  their sources' paths). The first rebuild after that replaces about 360 files with about
  95, so its diff against the held submission is near-total. After it, a chunk's name is a
  hash of the modules it holds, not of their bytes: an edit inside modules changes those
  chunks' contents and leaves the names; a module added, removed or moved between chunks
  renames the chunks it touches. Claude Code installs each plugin version into its own
  folder (`plugins/cache/<marketplace>/<plugin>/<version>`), so a renamed chunk never
  meets a stale one.
- From 2027-01-01 core's server-side JavaScript is bundled as well, under `src/chunks/`
  (plugin.md, "Two plugins"): the first core build after it replaces about 340 files, so that
  release's diff on the bundle repository's `main` is near-total, once. Chunk names follow
  the rule above.
- `claude plugin validate <sidebar clone>` is required, every split release:
  `test/plugin-split.test.ts`'s check that runs Claude Code is skipped where `claude` isn't
  installed (CI).
- The install checks, from the split release on: `tools/plugin-loop/run.sh --bundle=core`
  (the launcher steps: Node fallback, dependency install, stand-down,
  against the `counterparts` plugin that ships; `--bundle`, the full flavor, is refused by
  the tripwire then), and `tools/plugin-loop/split.sh` (the two plugins together, and the
  upgrade from the one plugin). split.sh labels core and sidebar with this release's
  version and stands this checkout's full flavor for the release before the split: by
  default the newest `v*` tag below `FIRST_SPLIT_RELEASE` (`SPLIT_OLD=<version>`, or a
  second argument, names another). Before the split release, `--bundle` and split.sh.

Each empties its clone (keeping `.git`) and writes the bundle. Check each with
`claude plugin validate <clone>`, `tools/plugin-loop/run.sh --bundle` (`--bundle=core`
from the split on; and `--bundle=directory`), and `build.ts --check <clone>` against a
second build, with the flavor written there: `--flavor core` and `--flavor sidebar` from
the split on (no flavor means full, which the tripwire refuses then), no flavor before it,
and `--flavor directory` only when the directory steps call for it (bundled bytes depend on the Bun version: the directory flavor's, and core's too, its dashboard since #952 and its server side since 2027-01-01, so run `--check` on the same Bun as the build), then commit them
there. When the sidebar changed, compare `validate`'s hooks, calls and env lines with the
README's "What it can reach" (`tools/plugin-bundle/bundle-readme.md`, one block per
flavor; `tools/plugin-bundle/sidebar-readme.md` for the sidebar plugin) and update both. At
publish, push core (the full flavor before the split) to `main` and tag it `v<version>`, and
the sidebar bundle to its repository's `main`, tagged `v<version>` (section 5, step 3). The
`directory` branch is not pushed while a submission is under review. The tags must be on
GitHub before the release PR merges: master's marketplace is read live, and it names them.

## 4. Pack

The tarball that gets published is the one CI tested. CI packs it, section 2's checks take
that file, and the run keeps it as an artifact with its sha256. Once the run on the release
head is green:

```sh
tools/release/fetch-tarball.sh <full commit sha> <release folder>
```

That writes `counterparts-<version>.tgz`, `SHA256` and `COMMIT` into the release folder. It
stops, writing nothing, unless the run is on a `release/` branch, every job in it passed (and
in windows.yml's release run on the commit, with its three jobs), and
the branch is still at that commit, and the file's hash matches both the `SHA256` beside it
and the line the job printed in its log. A mismatch stops the release; find out why before
going on. There's no need to pack on the
laptop, since the file to publish is the tested one. A laptop pack of the same commit has
matched CI's hash (npm 10 and npm 11, 2026-10-30), so it can serve as a cross-check. Artifacts
last 30 days, and a rerun of the `release` job makes a new one.
Add a `release-notes.md` (the version's CHANGELOG entry), run the laptop checks from section
2, then open the release PR.

Fetching again into the same folder, after the release branch gained a commit that ships
nothing (a test, `hooks/`), stops with "`<folder>/COMMIT` is already there and differs;
nothing written": the tarball and `SHA256` are the same, the commit isn't, and the script
never overwrites. Move the folder's `COMMIT` to the Trash first (and `SHA256` and the
tarball too, if the new run's hash differs), then fetch from the new commit's green run.
0.3.42 hit this.

## 5. Publish

1. Whoever hands over (the coordinator) first runs `shasum -a 256 -c SHA256` in the release
   folder; a mismatch stops the release there. The PUBLISH sheet then gives the owner two
   lines and nothing else to run (Mike, 2026-11-01):
   `npm publish <full path to the release folder>/counterparts-<version>.tgz --otp=CODE`, and
   the install line, `npm install -g counterparts@<version> && counterparts --version` (npm since
   0.3.54, as he installs; it was `bun add -g` before).
   After publishing, check npm's `dist.integrity` against the tarball's sha512.

   **A copy before the install, when the release lets event rows go sooner (FD1 step 2,
   2026-11-07).** From the release that carries FD1 step 2 on, the per-turn rows
   (`recall.decision`, `recall.credit`, `recall.rated`) are deleted after 30 lived days
   instead of 90. Each day of them is kept as a summary in `events.rolled` (counts, the ids
   credited for use, the session refs), but the rows and their payload fields are gone for good. So the sheet's first line for that release, and for any
   later one that shortens a window, is a read-only copy of the store, taken before the
   install line, into the release folder, and kept there after the install (0.3.52 on, the first published release with FD1 step 2: it is
   the only copy those reads can run on once the first night has rolled the rows up):
   `mkdir -p <release folder>/store-before-<version> && sqlite3 "file:$HOME/.counterparts/store/counterparts.sqlite?mode=ro" ".backup '<release folder>/store-before-<version>/counterparts.sqlite'"`.
   `.backup` is SQLite's online backup, safe beside a running worker (a bare `cp` of a live
   WAL database is not), and it does not create folders, hence the `mkdir`. Check the copy
   opened: `sqlite3 "file:<copy>?mode=ro" "pragma integrity_check; select count(*) from events where name = 'recall.decision';"`
   prints `ok` and a count in the thousands (tried on a WAL database with a transaction open
   beside it, while cutting 0.3.51).
   The reads that need it, by name: MOD #3 in `docs/CHECK-AFTER.md` ("`recall.decision`
   events since the .18 install") and the H14 replay (ratings from 10-26 to 10-31, "Due ~14
   lived days after the longer habituation window"). Both run on that copy afterwards, never
   on the live store. A release that shortens no window and deletes no rows needs no copy
   (0.3.53 and 0.3.54: none taken; 0.3.52's copy still holds the rows those reads need).
2. Tag the commit the tarball was packed from (`COMMIT`), and push the tag:

   ```sh
   git tag -a v<version> <packed commit> -m "counterparts <version>"
   git push origin v<version>
   ```

   Use the packed commit rather than the PR's merge commit, unless their trees are identical.
3. Push the bundle (3b) to `counterparts-ai/counterparts-plugin`, tag it `v<version>`
   there, then merge the release PR. Once it's on master, master's marketplace entry names
   the bundle repository's new tag, so `/plugin install` fails at the clone until that tag
   is pushed: tag first, merge after, close together. From the split release on, also
   tag the same commit `counterparts--v<version>`, and push the sidebar bundle to
   `counterparts-ai/counterparts-sidebar` tagged `v<version>`: both entries' pins move in
   the release commit. The sidebar's dependency range (`>=FIRST_SPLIT_RELEASE`, no upper
   limit) resolves against those `counterparts--v*` tags, not the marketplace's pin: core
   installed through the dependency lands at `<version>-<sha>` and follows the highest such
   tag. So that tag only ever goes on a core-flavor commit (never a full or directory one,
   never a pre-release), and pushing it releases core to sidebar users on their next
   update, before the release PR merges.
4. Create the GitHub release with the binaries from section 3 (`<folder>` is the release
   folder):

   ```sh
   gh release create v<version> --verify-tag --title "counterparts <version>" \
     --notes-file <folder>/release-notes.md <folder>/single-binary/*.gz <folder>/single-binary/SHA256SUMS
   ```

   Until they're attached, a plugin user with neither Bun nor Node sees "download failed"
   and a retry ten minutes later. Nothing else breaks.
5. Verify. `bun tools/single-binary/verify-release.ts` downloads every asset and checks
   both checksums. It reads `.claude-plugin/binaries.json` from the checkout it runs in,
   so run it from a checkout (or a `git archive`) of the tag. Exit 0 means every released
   platform gets a program that matches. Then, from a throwaway home (both `HOME` and
   `CLAUDE_CONFIG_DIR` set to a new directory):
   `claude plugin marketplace add mlapeter/counterparts`,
   `claude plugin install counterparts@counterparts`, and `claude plugin list` shows the
   new version. From the split release on, also, in a second throwaway home:
   `claude plugin marketplace add mlapeter/counterparts`, then
   `claude plugin install counterparts-sidebar@counterparts` installs both plugins, and
   `claude plugin list` shows the sidebar at the new version and counterparts at
   `<version>-<sha>`. A missing `counterparts--v<version>` tag shows here as "has no git tag
   satisfying" (split.sh scenario 5).

   **The MCP Registry.** It is a listing of its own, and npm doesn't move it. Publishing there
   (`mcp-publisher publish`, from a checkout of the tag) is the owner's own step, and it is
   easy to miss: on 2026-12-22 npm had 0.4.10 and the registry 0.3.47. So read what it says after
   every publish, once the owner has done that step, and put the answer in the handoff:

   ```sh
   curl -s 'https://registry.modelcontextprotocol.io/v0.1/servers/ai.counterparts%2Fmemory/versions/latest' |
     bun -e 'const { server } = await new Response(Bun.stdin.stream()).json(); console.log(server.version, server.packages[0].version)'
   ```

   Both should be `<version>`. An older one means the step is still to do: say so to the owner,
   and don't publish there for him. `server.json` names no optional settings (environment
   variables): the defaults are right for someone installing from a listing.
6. Move hosted onto the release. Since 2026-11-04 (Mike, via ROADMAP) Railway's
   `fabulous-recreation / production` environment deploys `app.counterparts.ai` from the
   `hosted-live` branch, not master, so merging the release PR doesn't redeploy it and this
   push does. (Not `release`: a branch by that name can't sit beside the `release/<version>`
   branches.) `hosted-live` goes to the release PR's merge commit on master (the tag stays on
   the packed commit, step 2), and only once master's CI on it has passed:

   ```sh
   git fetch origin && SHA=<the release PR's merge commit, full sha> &&
     git merge-base --is-ancestor "$SHA" origin/master &&
     gh run list --commit "$SHA" --json name,status,conclusion &&
     [ "$(gh run list --commit "$SHA" --json conclusion --jq 'length > 0 and all(.[]; .conclusion == "success")')" = true ] &&
     git push origin "$SHA":refs/heads/hosted-live
   ```

   The chain pushes only when the commit is on master and every run on it finished `success`;
   an empty list (no runs yet) stops it too. The push has no `--force` and no `+`, so git
   refuses anything but a fast-forward ("rejected … (non-fast-forward)"). If it refuses, stop
   and find out how `hosted-live` got ahead of master; never force it. Then watch the deploy
   (Railway → fabulous-recreation → Deployments, or GitHub's deployments for the
   `fabulous-recreation / production` environment turning `success`; the
   `content-beauty / production` rows in that list are another project, not hosted) and check
   it the way [the RUNBOOK's first boot checks](hosted/RUNBOOK.md#5-first-boot-checks) do: the
   log's `[hosted] serving …` line, `curl -s https://app.counterparts.ai/healthz` prints `ok`,
   and `curl -s https://app.counterparts.ai/readyz` prints every check `ok`.

   **An urgent hosted fix between releases** is the same chain on purpose, with the master
   commit that carries it; read `git log hosted-live..<sha>` first (it ships everything up to
   that commit), and note the sha and why in the coordinator's handoff.

## A version packed and never published (0.3.51, 2026-11-09)

When a release is packed and handed over, and the next one is cut before the owner publishes
it, the owner may publish the newer one alone. 0.3.51 went this way: 0.3.52 was branched from
master and `release/0.3.51` merged into it (merge, not rebase, keeping both sides), so the
newer release carries the older one's commits. Then:

- **CHANGELOG:** the unpublished version gets no heading of its own. Its section is folded
  into the new one, the new lead on top, with one line: "<version> was packed but never
  published; everything it held is in this entry." CHECK-AFTER rows dated to it are re-dated
  to the release that ships.
- **The upgrade test** runs from the last published version (npm) to the new tarball and back.
- **No tag, no GitHub release, no bundle tags** for the unpublished version. Its release PR is
  closed unmerged as superseded by the new one; its `release/<version>` branch is deleted
  once the new release PR has merged (the new PR carries its commits, so nothing is lost).
- **Its release folder stays,** with an `UNPUBLISHED` note in it, so nobody later publishes
  that tarball by mistake.

## Upgrade and rollback, tested before publish

In a throwaway HOME and bun prefix, no real `claude` on PATH (a stand-in that writes only
inside the throwaway home), and the hooks and servers driven over stdio. Name the store for
`install` and the commands you run yourself, but leave `COUNTERPARTS_REQUIRE_EXPLICIT_DIR`
unset inside that HOME: the hook commands `connect` writes and the memory server name no
store, as on a real install, so with it set they stand down and refuse and the loop tests
nothing (0.3.46). The throwaway HOME is what keeps the default store away from the owner's:

1. Install the previous release from its tarball, make a store, connect it, and use it: a
   session, a note, recall both ways, doctor.
2. Install the new tarball (`bun remove -g counterparts` first; `bun add -g` over an
   installed copy has failed before) and use it the same way. Watch what a session and a
   memory server that were already open do across the upgrade.
3. Roll back, and use the same store on the older version: it opens, recalls and runs
   doctor without error.

**The plugin, from the split release on.** Sidebar users' core follows the highest
`counterparts--v*` tag on core's repository, not the marketplace's pin. To stop a bad
release reaching more of them, delete its `counterparts--v<version>` tag there and move the
marketplace pins back. Whether `claude plugin update` then takes an installed
`<version>-<sha>` back to the previous tag is unmeasured. For the split release itself
there is no earlier tag that meets `>=FIRST_SPLIT_RELEASE` and no earlier sidebar pin:
rolling it back means taking the sidebar's marketplace entry out (the one plugin comes back
with the previous release's pin), not deleting a tag.

Since 0.3.14 the rollback is **disconnect → reinstall → connect**: the newer version's
`counterparts disconnect`, then the older tarball, then the older version's
`counterparts connect`, and `counterparts install --host claude-desktop` if Claude Desktop
was connected. Reinstalling first leaves every hook pointing at a file the older package
doesn't have, while the older doctor reads green. QUICKSTART's "Going back to an earlier
version" is the user's copy of this; keep the two in step.

## When the launch wiring changes

When a release changes how the hooks or the memory server are started (the commands written
into Claude Code's settings, its MCP registration, or Claude Desktop's config), people who
installed from npm run `counterparts connect` once after upgrading. Say so in the
CHANGELOG entry's opening paragraph and in QUICKSTART's Upgrade section. Doctor's Runtime
line should be amber until it's done, and the upgrade test above should show it: amber
before `connect`, green after.
