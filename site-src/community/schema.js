// The community's whole database. The server makes these tables itself the first time it needs them.
export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE, owner INTEGER NOT NULL DEFAULT 0, blocked INTEGER NOT NULL DEFAULT 0, terms TEXT NOT NULL, terms_at INTEGER NOT NULL, created INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sessions (key TEXT PRIMARY KEY, google TEXT NOT NULL, owner INTEGER NOT NULL DEFAULT 0, expires INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS posts (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('question','issue','feedback')), title TEXT NOT NULL, body TEXT NOT NULL, solved INTEGER NOT NULL DEFAULT 0, locked INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, edited INTEGER, active INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS comments (id INTEGER PRIMARY KEY AUTOINCREMENT, post INTEGER NOT NULL, user TEXT NOT NULL, body TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, edited INTEGER)`,
  `CREATE TABLE IF NOT EXISTS writes (user TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL)`,
  // Each yes, with the text it was for, its version and its date.
  `CREATE TABLE IF NOT EXISTS accepted (user TEXT NOT NULL, doc TEXT NOT NULL CHECK (doc IN ('terms','privacy')), version TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (user, doc, version))`,
  // What Indian law has us keep for 180 days after an account closes or a post is removed for breaking the rules. Nobody sees it on the site.
  `CREATE TABLE IF NOT EXISTS kept (user TEXT NOT NULL, what TEXT NOT NULL, data TEXT NOT NULL, until INTEGER NOT NULL)`,
  // The people who sync and agreed to be on this list. Only the owner can read it. id: their scrambled account number. stop: the mark in their way out of product news.
  `CREATE TABLE IF NOT EXISTS people (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL, terms TEXT NOT NULL, privacy TEXT NOT NULL, agreed INTEGER NOT NULL, news INTEGER NOT NULL DEFAULT 0, news_at INTEGER, joined INTEGER NOT NULL, seen INTEGER NOT NULL, stop TEXT NOT NULL UNIQUE)`,
  `CREATE TABLE IF NOT EXISTS devices (person TEXT NOT NULL, id TEXT NOT NULL, kind TEXT NOT NULL, added INTEGER NOT NULL, seen INTEGER NOT NULL, PRIMARY KEY (person, id))`,
  // How often an app was installed, by day and system. Only numbers.
  `CREATE TABLE IF NOT EXISTS installs (day TEXT NOT NULL, kind TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, kind))`,
  // The count before the list, until 1 January 2027: a number for each day. Nothing is added to it any more.
  `CREATE TABLE IF NOT EXISTS places (day TEXT PRIMARY KEY, n INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS kept_until ON kept (until)`,
  `CREATE INDEX IF NOT EXISTS posts_active ON posts (active DESC, id DESC)`,
  `CREATE INDEX IF NOT EXISTS posts_user ON posts (user)`,
  `CREATE INDEX IF NOT EXISTS comments_post ON comments (post, id)`,
  `CREATE INDEX IF NOT EXISTS comments_user ON comments (user)`,
  `CREATE INDEX IF NOT EXISTS writes_user ON writes (user, kind, at)`,
  `CREATE INDEX IF NOT EXISTS sessions_expires ON sessions (expires)`,
];
