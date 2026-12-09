- **/counterparts:dashboard starts the live install, not the plugin's own copy.** Beside a live npm
  install the plugin stands down, but its dashboard command still started the plugin's bundled build,
  so the page could be an older version and Health said "0.4.7 is out (this is 0.3.54)" while the
  real install was 0.4.7. The command now says the plugin is standing down and starts the npm
  install's own `counterparts dashboard`, as /counterparts:doctor already did. With no npm install,
  nothing changes.
