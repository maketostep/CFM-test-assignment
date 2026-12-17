# Wallet design decisions

## Money

PostgreSQL stores each amount as `NUMERIC(19,2)`. Prisma reads it as `Decimal`, and GraphQL accepts and returns strings. The two seed deposits of `0.10` and `0.20` add up to `"0.30"`; a JavaScript `number` would give `0.30000000000000004`. Two decimal places cover USD, EUR and GBP. Supporting currencies with other minor units would require a change to both the column and the input validation.

## Seed IDs

The seed supplies its own IDs, so the inserts don't advance the `SERIAL` sequences. The migration after the seed sets each sequence to the highest ID in its table. On a fresh database the next insert gets user ID `11`, account ID `1002` or transaction ID `71`, depending on the table.

## Balance and available funds

A `COMPLETED` movement debits the source account and credits the destination. `balance` includes those movements only. To get `available`, subtract the outstanding outgoing holds. An incoming hold contributes nothing until it settles.

Alice's account `101` shows why the two numbers differ. Hold `22` reserves `300.00`. Hold `23` started at `80.00`, but transaction `24` captured `64.50`, leaving `15.50` reserved. The failed child of hold `25` released the full `25.00`. That leaves `5723.68 − 300.00 − 15.50 = 5408.18` available.

For each outgoing hold, completed and failed children reduce its reserve, down to a minimum of zero. A completed child also posts its own movement. A `parentId` link alone never reverses a debit or credit.

## Monthly stats

Each row covers one UTC calendar month and one currency. For example, `2026-01-31 23:30:00-05` belongs to February. The schema has no exchange rates, so a user with USD and EUR activity gets separate rows.

Only completed movements across the user's account boundary count. A transfer to another user adds one expense for the sender and one income entry for the recipient. A deposit from a null source is income; a withdrawal to a null destination is an expense. Moving money between two accounts belonging to the same user changes neither total nor the count. A refund appears in the month it posts, even if the purchase was in the previous month.

## Concurrent writes and retries

Both API replicas use the same PostgreSQL account locks. Each mutation takes `SELECT ... FOR UPDATE` locks inside its database transaction. A transfer locks both accounts in ascending ID order, so transfers in opposite directions acquire the locks in the same order. The service checks available funds under the lock before inserting the movement. Transfers require distinct accounts in the same currency.

Each movement stores a unique idempotency key and a SHA-256 hash of the operation, account IDs and amount normalized to two decimal places. A retry with the same key and inputs returns the original row. Reusing the key for a different request returns a conflict.

## GraphQL reads

`user(name:)` uses an exact match: the seed contains both `Alice` and `alice`. For the full assignment query, `WalletService.getUser` makes five data queries: one for the user, one for the accounts, one for balances and reserves, one for completed movements, and one for monthly totals. All accounts share the same history query. Each movement appears as a debit on its source account and a credit on its destination account.

Without `transactions`, the same request takes four data queries. A name-only request reads only the user. Aliases, fragments and directives go through GraphQL's field collector. The queries run inside one `REPEATABLE READ` transaction: a withdrawal committed halfway through a read cannot change the balance without also changing the history. Requested history has no page limit.

## Migrations and containers

After PostgreSQL passes its health check, the Compose `migrate` service runs `prisma migrate deploy`. Both API replicas wait for it to finish. On an existing volume, Prisma skips migrations it has already recorded. `make down` keeps the volume; `make clean` deletes it.

The Dockerfile keeps the Prisma CLI and OpenSSL in the stages that need them. The production image copies `dist`, `package.json` and production dependencies onto `node:24-bookworm-slim`. It starts `node dist/main.js` as the `node` user, without compiling TypeScript or applying migrations at startup. The local runtime image measured about 814 MiB (`docker image inspect`, uncompressed size).

## What I delegated

<!-- OWNER: what you wrote or decided yourself, what you delegated to a
 tool, and how you checked the result -->
