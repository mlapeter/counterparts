- **The hosted `/readyz` notices a deleted or damaged database file.** It stayed green, because the server's open handles
  keep answering. It now also opens each file fresh, read-only, and logs one line when that fails. Hosted only.
