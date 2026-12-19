-- Shielded Coffee short links (coffee.ts): the daily budget for new rows
-- (COFFEE_SHORT_DAILY) counts the rows stored in the last 24 hours, which this index answers by
-- reading only those rows (at most the budget), never the whole table. One more row written per
-- new short link.
CREATE INDEX IF NOT EXISTS coffee_short_created ON coffee_short (created_at);
