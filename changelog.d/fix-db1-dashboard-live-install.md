- **/counterparts:dashboard starts the live install, not the plugin's own copy.** Beside a live npm
  install the plugin stands down, but its dashboard command still started the plugin's bundled build,
  so the page could be an older version and Health said "0.4.7 is out (this is 0.3.54)" while the
  real install was 0.4.7. The command now says the plugin is standing down and starts the npm
  install's own `counterparts dashboard`, as /counterparts:doctor already did. With no npm install,
  nothing changes.
- **A dashboard already running on another version says so.** When the port is held by this
  memory's dashboard started by another Counterparts build (the plugin's copy, or one that outlived
  an update), the command says which version is running and which is installed, and how to restart
  it, instead of quietly reopening the older one.
- **Health names both builds.** Where the plugin's own copy reads beside a live npm install of
  another version, the Updates line says which copy is reading and which install is live, instead of
  "0.4.7 is out (this is 0.3.54)". A dashboard still running from before an npm update says the same
  way which version it is running and which is installed, and to restart it.
