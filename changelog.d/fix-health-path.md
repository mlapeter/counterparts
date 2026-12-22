- **The hosted server has a health path a platform can restart on.** Railway keeps asking the healthcheck path after a
  deploy and restarts a server that keeps failing it. `/livez` is red only when the server or its accounts database
  doesn't answer, never for stale backups or damaged keys, which a restart would make worse. `/readyz` still says all of
  it. Hosted only.
