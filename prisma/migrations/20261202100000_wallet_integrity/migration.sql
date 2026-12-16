-- Use an exact decimal type for monetary values. The existing seed values all
-- have at most two fractional digits, so this conversion is lossless for them.
ALTER TABLE "transactions"
  ALTER COLUMN "amount" TYPE NUMERIC(19, 2)
  USING "amount"::NUMERIC(19, 2);

ALTER TABLE "transactions"
  ALTER COLUMN "created_at" SET DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "idempotency_key" VARCHAR(128),
  ADD COLUMN "request_hash" CHAR(64);

-- Exact case-sensitive lookups are unambiguous: Alice and alice remain distinct.
ALTER TABLE "users"
  ADD CONSTRAINT "users_name_key" UNIQUE ("name");

-- Keep invalid ledger records out of the database even if a future caller
-- bypasses application validation.
ALTER TABLE "transactions"
  ADD CONSTRAINT "transactions_amount_positive_check" CHECK ("amount" > 0),
  ADD CONSTRAINT "transactions_has_account_check" CHECK (
    "account_from" IS NOT NULL OR "account_to" IS NOT NULL
  ),
  ADD CONSTRAINT "transactions_distinct_accounts_check" CHECK (
    "account_from" IS DISTINCT FROM "account_to"
  ),
  ADD CONSTRAINT "transactions_not_own_parent_check" CHECK (
    "parent_id" IS DISTINCT FROM "id"
  ),
  ADD CONSTRAINT "transactions_idempotency_pair_check" CHECK (
    ("idempotency_key" IS NULL) = ("request_hash" IS NULL)
  );

CREATE INDEX "accounts_user_id_idx" ON "accounts"("user_id");
CREATE UNIQUE INDEX "transactions_idempotency_key_key"
  ON "transactions"("idempotency_key");
CREATE INDEX "transactions_from_status_created_idx"
  ON "transactions"("account_from", "status", "created_at");
CREATE INDEX "transactions_to_status_created_idx"
  ON "transactions"("account_to", "status", "created_at");
CREATE INDEX "transactions_parent_id_idx" ON "transactions"("parent_id");

-- Seed data inserts explicit ids. Advance each SERIAL sequence to avoid a
-- primary-key collision on the first application-created row.
SELECT setval(
  pg_get_serial_sequence('"users"', 'id'),
  COALESCE((SELECT MAX("id") FROM "users"), 1),
  EXISTS(SELECT 1 FROM "users")
);
SELECT setval(
  pg_get_serial_sequence('"accounts"', 'id'),
  COALESCE((SELECT MAX("id") FROM "accounts"), 1),
  EXISTS(SELECT 1 FROM "accounts")
);
SELECT setval(
  pg_get_serial_sequence('"transactions"', 'id'),
  COALESCE((SELECT MAX("id") FROM "transactions"), 1),
  EXISTS(SELECT 1 FROM "transactions")
);
