-- Shielded Coffee short links (coffee.ts): /c/<code> redirects to /coffee#<payload>.
-- One row per tip page asked for: the code (6 to 8 base62 characters of a SHA-256 of the language
-- and the page, so the same page always gets the same code), the page as its compact payload
-- (shared/anomapay.ts, checked by decodeCoffeePage before it is stored), the language the link
-- opens in ('' English, else zh, ko or vi) and when it was stored. Rows are never updated or
-- deleted, so the largest rowid is the row count the cap (COFFEE_SHORT_MAX) is checked against:
-- a plain rowid table on purpose.
CREATE TABLE IF NOT EXISTS coffee_short (
  code       TEXT    PRIMARY KEY,
  payload    TEXT    NOT NULL,
  lang       TEXT    NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
