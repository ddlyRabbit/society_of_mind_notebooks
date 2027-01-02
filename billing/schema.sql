-- Only apply to the disposable, separate billing test database.
CREATE TABLE IF NOT EXISTS trials (
  person TEXT PRIMARY KEY,
  expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  person TEXT NOT NULL,
  plan TEXT NOT NULL CHECK (plan IN ('quarterly','lifetime')),
  state TEXT NOT NULL DEFAULT 'creating',
  session TEXT UNIQUE,
  url TEXT,
  payment TEXT UNIQUE,
  subscription TEXT UNIQUE,
  customer TEXT,
  expires INTEGER,
  revision INTEGER NOT NULL DEFAULT 0
);
-- A second device cannot start a competing checkout. Even an overdue
-- subscription must be managed through the portal before buying again.
CREATE UNIQUE INDEX IF NOT EXISTS open_order ON orders(person)
  WHERE state != 'closed';
CREATE TABLE IF NOT EXISTS deliveries (
  id TEXT PRIMARY KEY,
  received INTEGER NOT NULL
);
