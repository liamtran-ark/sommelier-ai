-- Nhà Chát Sommelier — full transcript log (V2.8)
-- Stores both sides of the conversation (user + assistant) plus elicitation
-- and product-card rows, so a full transcript is queryable with
--   SELECT * FROM messages WHERE conversation_id=$1 ORDER BY msg_num;
-- The `questions` table in 001_init.sql is kept as-is for back-compat with
-- the analytics queries in docs/ANALYTICS.md.

CREATE TABLE IF NOT EXISTS messages (
  id              BIGSERIAL PRIMARY KEY,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  conversation_id TEXT NOT NULL,
  device_id       TEXT,
  msg_num         INT NOT NULL,
  role            TEXT NOT NULL CHECK (role IN ('user','assistant','elicitation','product_card')),
  content         TEXT,
  metadata        JSONB,
  CONSTRAINT messages_conversation_msg_num_unique UNIQUE (conversation_id, msg_num)
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation   ON messages (conversation_id, msg_num);
CREATE INDEX IF NOT EXISTS idx_messages_device_created ON messages (device_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_created_at     ON messages (created_at DESC);
