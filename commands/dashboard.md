---
description: Start the Counterparts dashboard, for an install that came as this plugin
allowed-tools: Bash(sh "${CLAUDE_PLUGIN_ROOT}/src/adapters/plugin-run.sh" cli dashboard)
---

Run this one command with the Bash tool, exactly as written, **with `run_in_background: true`**:

```
sh "${CLAUDE_PLUGIN_ROOT}/src/adapters/plugin-run.sh" cli dashboard
```

It is Counterparts' own `counterparts dashboard`, launched from the plugin because a plugin install puts no `counterparts` command on the PATH. The dashboard is a server that keeps running until it is stopped, so it must run in the background: run in the foreground, it would hold the Bash call until the call timed out and then die with it.

After starting it, wait a moment and read the background task's output. Tell the person the address on its `Dashboard:` line and the store on its `reading` line, in a sentence or two. It opens their browser by itself. Its "Ctrl-C stops it" means, from here, that it runs until this Claude Code session ends or the background task is stopped (`/tasks`). If it first says this plugin is standing down, the npm install is the live one here and what follows is that install's own dashboard: say so in a few words (and its version, if the line names one). If its `Dashboard:` line says it was already running for this store, it started nothing and opened their browser on it: say so. If that line also says the running one is another Counterparts version than this one, tell them plainly which version is running and which is installed, and offer to restart it on the installed one: if a background task of this session is running that dashboard, stop that task, then run the command above again; otherwise it was started somewhere else (another session or a terminal), and they stop it there, after which you run the command again. If the port is in use by a dashboard serving another store, or by something else, show its own lines. Any other refusal or error: show its own lines as they are; they say what to do.
