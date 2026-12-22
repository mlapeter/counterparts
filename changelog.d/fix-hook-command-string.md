- **The Claude Code plugin's hook commands are written as one string.** Claude Code runs them
  through the shell, on macOS, Linux and Windows, and a plugin folder with a space in its path
  works as before. To get it, update the plugin: `/plugin` → Marketplaces → counterparts →
  Update marketplace, then restart Claude Code. That moves the sidebar plugin too. In a
  terminal: `claude plugin marketplace update counterparts && claude plugin update
  counterparts@counterparts`.
- **An npm install says when its Claude Code plugin is behind.** Updating npm doesn't move the
  plugin, and updating only the sidebar leaves the core plugin where it was. A plugin older than
  0.4.10 is now named at session start, on at most three days, and in `counterparts doctor`,
  with the step that updates it.
- **Counterparts' hooks do nothing when another app runs them.** They answer only Claude Code's
  own input.
