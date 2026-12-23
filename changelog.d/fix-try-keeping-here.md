- **A shared demo chat says "almost saved" only in the browser that pressed Save.** `/demo/state`'s `keeping` is now
  true only in the browser whose Save is pending; another browser of the same chat gets `keepingElsewhere: true`
  instead (its own sign-up wouldn't be tied to that Save). A single browser reads `keeping` as before. Hosted only.
