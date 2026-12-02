- **Hosted: download your memory as readable files.** Beside "Download my memory" (one SQLite file), the
  account page now has "Download as readable files": one zip, `counterparts-YYYY-MM-DD.zip`, holding the same
  folder a local `counterparts export --markdown --plaintext` writes: a README, your self page, the journal, one
  markdown file per memory, and dreams and reflections. Open them in any text editor. It is made from a copy of
  your memory, never the live one, and the copy is removed once it is sent. Not encrypted, like the SQLite download.
  One is made at a time; if another is being prepared, the page says to try again in a minute.
- **Hosted: a download cut off part way leaves nothing behind.** If the browser goes away while "Download my
  memory" is being prepared or sent, the unencrypted copy on the server is removed straight away.
- **Markdown export: a memory's title is quoted.** The `title:` line in each file's front matter is now a quoted
  string on one line (`title: "…"`), so a title with a colon, a quote or a line break no longer breaks the YAML.
  The same goes for the journal copy.
