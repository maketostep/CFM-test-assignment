# Wallet API

Backend wallet API built with NestJS, GraphQL, Prisma and PostgreSQL.

## Run

```bash
cp .env.example .env
# Local defaults in .env.example are for this test setup only.
docker compose up --build
```

Compose runs PostgreSQL, applies migrations once, starts two API replicas and puts Nginx in front of them. The GraphQL endpoint is available at `http://localhost:3000/graphql`.

```bash
make up       # equivalent launch with two API replicas
make down     # stop services and preserve the database volume
make clean    # destructive: stop services and remove persisted database data
make test     # run integration tests against the Compose database
```

`docker compose up` uses two replicas by default. Nginx listens on loopback; set `WALLET_PORT` to change the host port. This assignment has no identity or account-ownership checks. Do not expose it directly to the internet: put authentication, account authorization and TLS in place first, and replace the local database credentials.

## Money and API conventions

Amounts are returned as decimal strings to preserve exact precision. `transactions.amount` is signed from the account's perspective: credits are positive and debits negative. Account history contains completed transactions. `monthlyStats` is grouped by UTC month **and currency**; select `monthlyStats.currency` if the client needs the currency label. There is no exchange-rate conversion.

### Mutations

The API exposes `deposit`, `withdraw`, and `transfer`. Amounts and idempotency keys are required. Reusing an idempotency key with the same request returns the original transaction; reusing it for different input returns a conflict.

Example:

```graphql
mutation {
  deposit(accountId: 101, amount: "25.00", idempotencyKey: "deposit-2026-001") {
    id
    amount
    status
    createdAt
  }
}
```

### Integration tests

The tests require a migrated PostgreSQL database and a valid `DATABASE_URL`. With Docker Compose, use `make test`; it runs the test profile without exposing PostgreSQL on the host. On Windows or without Make, run `docker compose --profile test run --build --rm test`. With the API running on a fresh seed, `node scripts/check-readme.mjs` compares the responses below with the live endpoint.

## Query results

Responses from the seeded database. The requested fields omit `monthlyStats.currency`, so two rows can show the same month. Include `currency` to distinguish them.

### Alice

```graphql
query {
  user(name: "Alice") {
    name
    accounts {
      currency
      balance
      available
      transactions { amount createdAt }
    }
    monthlyStats { month income expense count }
  }
}
```

```json
{
  "data": {
    "user": {
      "name": "Alice",
      "accounts": [
        {
          "currency": "USD",
          "balance": "5723.68",
          "available": "5408.18",
          "transactions": [
            {
              "amount": "-9.97",
              "createdAt": "2026-12-01T08:00:00.000Z"
            },
            {
              "amount": "500.00",
              "createdAt": "2026-03-20T12:00:00.000Z"
            },
            {
              "amount": "2500.10",
              "createdAt": "2026-03-12T09:00:00.000Z"
            },
            {
              "amount": "-64.50",
              "createdAt": "2026-03-07T10:00:00.000Z"
            },
            {
              "amount": "100.00",
              "createdAt": "2026-02-28T22:00:00.000Z"
            },
            {
              "amount": "-1100.00",
              "createdAt": "2026-02-20T12:00:00.000Z"
            },
            {
              "amount": "75.25",
              "createdAt": "2026-02-15T10:00:00.000Z"
            },
            {
              "amount": "-33.33",
              "createdAt": "2026-02-12T10:00:00.000Z"
            },
            {
              "amount": "-33.33",
              "createdAt": "2026-02-11T10:00:00.000Z"
            },
            {
              "amount": "-33.33",
              "createdAt": "2026-02-10T10:00:00.000Z"
            },
            {
              "amount": "49.99",
              "createdAt": "2026-02-03T11:00:00.000Z"
            },
            {
              "amount": "-12.34",
              "createdAt": "2026-02-01T04:30:00.000Z"
            },
            {
              "amount": "0.30",
              "createdAt": "2026-02-01T00:00:00.000Z"
            },
            {
              "amount": "-20.00",
              "createdAt": "2026-01-31T23:59:59.999Z"
            },
            {
              "amount": "50.00",
              "createdAt": "2026-01-25T11:00:00.000Z"
            },
            {
              "amount": "-199.99",
              "createdAt": "2026-01-20T14:00:00.000Z"
            },
            {
              "amount": "2500.10",
              "createdAt": "2026-01-15T09:00:00.000Z"
            },
            {
              "amount": "-1000.00",
              "createdAt": "2026-01-10T12:00:00.000Z"
            },
            {
              "amount": "-45.67",
              "createdAt": "2026-01-06T03:00:00.000Z"
            },
            {
              "amount": "0.20",
              "createdAt": "2026-01-02T10:05:00.000Z"
            },
            {
              "amount": "0.10",
              "createdAt": "2026-01-02T10:00:00.000Z"
            },
            {
              "amount": "2500.10",
              "createdAt": "2025-12-15T09:00:00.000Z"
            }
          ]
        },
        {
          "currency": "USD",
          "balance": "501.23",
          "available": "301.23",
          "transactions": [
            {
              "amount": "-500.00",
              "createdAt": "2026-03-20T12:00:00.000Z"
            },
            {
              "amount": "1.23",
              "createdAt": "2026-02-01T00:00:01.000Z"
            },
            {
              "amount": "1000.00",
              "createdAt": "2026-01-10T12:00:00.000Z"
            }
          ]
        },
        {
          "currency": "EUR",
          "balance": "972.62",
          "available": "972.62",
          "transactions": [
            {
              "amount": "-0.10",
              "createdAt": "2026-03-26T10:00:00.000Z"
            },
            {
              "amount": "0.70",
              "createdAt": "2026-03-25T10:00:00.000Z"
            },
            {
              "amount": "19.99",
              "createdAt": "2026-03-03T10:00:00.000Z"
            },
            {
              "amount": "-19.99",
              "createdAt": "2026-02-24T10:00:00.000Z"
            },
            {
              "amount": "-19.99",
              "createdAt": "2026-02-23T10:00:00.000Z"
            },
            {
              "amount": "-19.99",
              "createdAt": "2026-02-22T10:00:00.000Z"
            },
            {
              "amount": "1012.00",
              "createdAt": "2026-02-20T12:00:00.000Z"
            }
          ]
        },
        {
          "currency": "GBP",
          "balance": "0.00",
          "available": "0.00",
          "transactions": []
        }
      ],
      "monthlyStats": [
        {
          "month": "2026-12",
          "income": "0.00",
          "expense": "9.97",
          "count": 1
        },
        {
          "month": "2026-03",
          "income": "20.69",
          "expense": "0.10",
          "count": 3
        },
        {
          "month": "2026-03",
          "income": "2500.10",
          "expense": "64.50",
          "count": 2
        },
        {
          "month": "2026-02",
          "income": "1012.00",
          "expense": "59.97",
          "count": 4
        },
        {
          "month": "2026-02",
          "income": "226.77",
          "expense": "1212.33",
          "count": 10
        },
        {
          "month": "2026-01",
          "income": "2550.40",
          "expense": "265.66",
          "count": 7
        },
        {
          "month": "2025-12",
          "income": "2500.10",
          "expense": "0.00",
          "count": 1
        }
      ]
    }
  }
}
```

### Bob

```graphql
query {
  user(name: "Bob") {
    name
    accounts {
      currency
      balance
      available
      transactions { amount createdAt }
    }
    monthlyStats { month income expense count }
  }
}
```

```json
{
  "data": {
    "user": {
      "name": "Bob",
      "accounts": [
        {
          "currency": "USD",
          "balance": "620.57",
          "available": "560.57",
          "transactions": [
            {
              "amount": "-400.00",
              "createdAt": "2026-04-20T10:00:00.000Z"
            },
            {
              "amount": "400.00",
              "createdAt": "2026-04-05T10:00:00.000Z"
            },
            {
              "amount": "10.00",
              "createdAt": "2026-03-19T10:00:00.000Z"
            },
            {
              "amount": "-0.10",
              "createdAt": "2026-03-17T10:00:00.000Z"
            },
            {
              "amount": "-0.10",
              "createdAt": "2026-03-16T10:00:00.000Z"
            },
            {
              "amount": "-0.10",
              "createdAt": "2026-03-15T10:00:00.000Z"
            },
            {
              "amount": "-400.00",
              "createdAt": "2026-03-10T10:00:00.000Z"
            },
            {
              "amount": "-88.88",
              "createdAt": "2026-03-01T07:59:59.999Z"
            },
            {
              "amount": "-500.00",
              "createdAt": "2026-02-18T12:00:00.000Z"
            },
            {
              "amount": "-75.25",
              "createdAt": "2026-02-15T10:00:00.000Z"
            },
            {
              "amount": "125.00",
              "createdAt": "2026-02-02T10:00:00.000Z"
            },
            {
              "amount": "-250.00",
              "createdAt": "2026-01-20T10:00:00.000Z"
            },
            {
              "amount": "1800.00",
              "createdAt": "2026-01-15T09:00:00.000Z"
            }
          ]
        },
        {
          "currency": "EUR",
          "balance": "309.40",
          "available": "309.40",
          "transactions": [
            {
              "amount": "0.10",
              "createdAt": "2026-03-26T10:00:00.000Z"
            },
            {
              "amount": "-0.70",
              "createdAt": "2026-03-25T10:00:00.000Z"
            },
            {
              "amount": "50.00",
              "createdAt": "2026-03-01T10:00:00.000Z"
            },
            {
              "amount": "-200.00",
              "createdAt": "2026-02-19T10:00:00.000Z"
            },
            {
              "amount": "460.00",
              "createdAt": "2026-02-18T12:00:00.000Z"
            }
          ]
        },
        {
          "currency": "EUR",
          "balance": "150.00",
          "available": "116.67",
          "transactions": [
            {
              "amount": "-50.00",
              "createdAt": "2026-03-01T10:00:00.000Z"
            },
            {
              "amount": "200.00",
              "createdAt": "2026-02-19T10:00:00.000Z"
            }
          ]
        }
      ],
      "monthlyStats": [
        {
          "month": "2026-04",
          "income": "400.00",
          "expense": "400.00",
          "count": 2
        },
        {
          "month": "2026-03",
          "income": "0.10",
          "expense": "0.70",
          "count": 2
        },
        {
          "month": "2026-03",
          "income": "10.00",
          "expense": "489.18",
          "count": 6
        },
        {
          "month": "2026-02",
          "income": "460.00",
          "expense": "0.00",
          "count": 1
        },
        {
          "month": "2026-02",
          "income": "125.00",
          "expense": "575.25",
          "count": 3
        },
        {
          "month": "2026-01",
          "income": "1800.00",
          "expense": "250.00",
          "count": 2
        }
      ]
    }
  }
}
```

### Charlie

```graphql
query {
  user(name: "Charlie") {
    name
    accounts {
      currency
      balance
      available
      transactions { amount createdAt }
    }
    monthlyStats { month income expense count }
  }
}
```

```json
{
  "data": {
    "user": {
      "name": "Charlie",
      "accounts": [
        {
          "currency": "USD",
          "balance": "1047.23",
          "available": "1047.23",
          "transactions": [
            {
              "amount": "120.00",
              "createdAt": "2026-03-02T10:00:00.000Z"
            },
            {
              "amount": "-120.00",
              "createdAt": "2026-02-06T10:00:00.000Z"
            },
            {
              "amount": "-125.00",
              "createdAt": "2026-02-02T10:00:00.000Z"
            },
            {
              "amount": "-77.77",
              "createdAt": "2026-01-22T10:00:00.000Z"
            },
            {
              "amount": "250.00",
              "createdAt": "2026-01-20T10:00:00.000Z"
            },
            {
              "amount": "1000.00",
              "createdAt": "2026-01-01T01:00:00.000Z"
            }
          ]
        },
        {
          "currency": "GBP",
          "balance": "0.00",
          "available": "0.00",
          "transactions": []
        }
      ],
      "monthlyStats": [
        {
          "month": "2026-03",
          "income": "120.00",
          "expense": "0.00",
          "count": 1
        },
        {
          "month": "2026-02",
          "income": "0.00",
          "expense": "245.00",
          "count": 2
        },
        {
          "month": "2026-01",
          "income": "1250.00",
          "expense": "77.77",
          "count": 3
        }
      ]
    }
  }
}
```
