-- Private tips in Telegram (tips.ts beside this file): where a person's tips go. One row per Telegram
-- user who sent the bot /setpay in a private chat, and the least that /tip needs: who (the user id,
-- which never changes), the username they had when the bot last heard from them (lower case, so
-- /tip @name finds them; NULL when they have none), and their AnomaPay Pay Address (a public
-- address to receive at, never a key). /forgetpay deletes the row, and so does /stop or blocking
-- the bot in the private chat (a private chat's id is the user's id).
CREATE TABLE IF NOT EXISTS tg_pay (
  user_id     TEXT    PRIMARY KEY,   -- Telegram user id
  username    TEXT,                  -- lower case, no @; NULL: none
  pay_address TEXT    NOT NULL,      -- base58 of 135 bytes, checked (shared/anomapay.ts) before it is stored
  updated_at  INTEGER NOT NULL
) WITHOUT ROWID;

-- /tip @name: one probe. Unique, because a username belongs to one account at a time: whoever the
-- bot hears from under a name takes it from the row that had it (the same batch clears it there).
CREATE UNIQUE INDEX IF NOT EXISTS tg_pay_username ON tg_pay (username) WHERE username IS NOT NULL;
