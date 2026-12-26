CREATE TABLE IF NOT EXISTS crm_orders (
  order_id TEXT PRIMARY KEY NOT NULL,
  plan TEXT NOT NULL,
  amount INTEGER NOT NULL,
  name TEXT NOT NULL,
  company TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  domain TEXT NOT NULL,
  server TEXT NOT NULL,
  start_date TEXT NOT NULL,
  note TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  paid_at TEXT
);
