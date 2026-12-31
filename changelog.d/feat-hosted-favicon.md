- **The hosted service has an icon.** `app.counterparts.ai/favicon.ico` answered 404, so Claude's connector list could
  show a blank icon. It now serves the site's fox at `/favicon.ico`, `/apple-touch-icon.png` and `/icon-512.png` (no
  sign-in, cached a day), and the sign-in, account and dashboard pages link it in their `<head>`. Hosted only.
