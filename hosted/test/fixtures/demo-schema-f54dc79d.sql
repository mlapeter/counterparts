-- The demo database's schema as f54dc79d (live 12-16) made it: TRY3 must open a file it made. Copied from hosted/src/demo.ts at f54dc79d, never edited.
CREATE TABLE IF NOT EXISTS visitors (
  person_id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  conversation INTEGER NOT NULL DEFAULT 1,
  session TEXT,
  wake TEXT,
  session_at INTEGER,
  day TEXT NOT NULL,
  day_messages INTEGER NOT NULL DEFAULT 0,
  day_news INTEGER NOT NULL DEFAULT 0,
  moment INTEGER NOT NULL DEFAULT 0,
  returned_on TEXT
);
CREATE TABLE IF NOT EXISTS lines (
  person_id TEXT NOT NULL,
  conversation INTEGER NOT NULL,
  n INTEGER NOT NULL,
  role TEXT NOT NULL,
  text TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (person_id, conversation, n)
);
CREATE TABLE IF NOT EXISTS kept (
  person_id TEXT NOT NULL,
  memory_id TEXT NOT NULL,
  text TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (person_id, memory_id)
);
CREATE TABLE IF NOT EXISTS keeping (
  person_id TEXT PRIMARY KEY,
  until INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS keep_links (
  link_id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  until INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS keep_later (
  person_id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  until INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS kept_marks (
  person_id TEXT NOT NULL,
  memory_id TEXT NOT NULL,
  marks TEXT NOT NULL,
  changed_from TEXT,
  PRIMARY KEY (person_id, memory_id)
);
CREATE TABLE IF NOT EXISTS offers (
  person_id TEXT NOT NULL,
  conversation INTEGER NOT NULL,
  PRIMARY KEY (person_id, conversation)
);
CREATE TABLE IF NOT EXISTS quiet (
  person_id TEXT NOT NULL,
  conversation INTEGER NOT NULL,
  PRIMARY KEY (person_id, conversation)
);
CREATE TABLE IF NOT EXISTS steps (
  person_id TEXT PRIMARY KEY,
  conversation INTEGER NOT NULL,
  steps TEXT NOT NULL,
  at INTEGER NOT NULL
);
