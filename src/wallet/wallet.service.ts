import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma, TransactionStatus } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  MonthlyStatsModel,
  WalletAccountModel,
  WalletTransactionModel,
  WalletUserModel,
} from './wallet.models.js';

type BalanceRow = {
  account_id: number;
  balance: Prisma.Decimal;
  reserved: Prisma.Decimal;
};

type MonthlyStatsRow = {
  month: string;
  currency: string;
  income: Prisma.Decimal;
  expense: Prisma.Decimal;
  transaction_count: number;
};

type LockedAccountRow = { id: number };
type MutationKind = 'DEPOSIT' | 'WITHDRAWAL' | 'TRANSFER';

const AMOUNT_PATTERN = /^(?:0|[1-9]\d{0,16})(?:\.\d{1,2})?$/;

@Injectable()
export class WalletService {
  constructor(private readonly prisma: PrismaService) {}

  getUser(
    name: string,
    fields = { accounts: true, transactions: true, monthlyStats: true },
  ): Promise<WalletUserModel | null> {
    return this.prisma.$transaction((db) => this.readUser(db, name, fields), {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    });
  }

  private async readUser(
    db: Prisma.TransactionClient,
    name: string,
    fields: { accounts: boolean; transactions: boolean; monthlyStats: boolean },
  ): Promise<WalletUserModel | null> {
    const user = await db.user.findUnique({ where: { name } });
    if (!user) return null;

    const accounts = fields.accounts
      ? await db.account.findMany({
          where: { userId: user.id },
          orderBy: { id: 'asc' },
        })
      : [];
    const accountIds = accounts.map(({ id }) => id);
    if (accountIds.length === 0 && !fields.monthlyStats) {
      return { name: user.name, accounts: [], monthlyStats: [] };
    }

    const balanceRows: BalanceRow[] = accountIds.length
      ? await this.getBalanceRows(db, accountIds)
      : [];
    const transactions =
      fields.transactions && accountIds.length
        ? await db.transaction.findMany({
            where: {
              status: TransactionStatus.COMPLETED,
              OR: [
                { accountFromId: { in: accountIds } },
                { accountToId: { in: accountIds } },
              ],
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          })
        : [];
    const monthlyStatsRows: MonthlyStatsRow[] = fields.monthlyStats
      ? await this.getMonthlyStatsRows(db, user.id)
      : [];

    const balancesByAccount = new Map(
      balanceRows.map((row) => [row.account_id, row]),
    );
    const transactionsByAccount = new Map<number, WalletTransactionModel[]>(
      accountIds.map((id) => [id, []]),
    );

    for (const transaction of transactions) {
      if (transaction.accountFromId !== null) {
        transactionsByAccount
          .get(transaction.accountFromId)
          ?.push(
            this.toTransactionModel(transaction, transaction.accountFromId),
          );
      }
      if (transaction.accountToId !== null) {
        transactionsByAccount
          .get(transaction.accountToId)
          ?.push(this.toTransactionModel(transaction, transaction.accountToId));
      }
    }

    const accountModels: WalletAccountModel[] = accounts.map((account) => {
      const totals = balancesByAccount.get(account.id);
      if (!totals) {
        throw new Error(`Missing balance aggregate for account ${account.id}`);
      }
      return {
        id: account.id,
        currency: account.currency.trim(),
        balance: totals.balance.toFixed(2),
        available: totals.balance.minus(totals.reserved).toFixed(2),
        transactions: transactionsByAccount.get(account.id) ?? [],
      };
    });

    const monthlyStats: MonthlyStatsModel[] = monthlyStatsRows.map((row) => ({
      month: row.month,
      currency: row.currency.trim(),
      income: row.income.toFixed(2),
      expense: row.expense.toFixed(2),
      count: row.transaction_count,
    }));

    return { name: user.name, accounts: accountModels, monthlyStats };
  }

  deposit(accountId: number, amount: string, idempotencyKey: string) {
    return this.createMovement(
      'DEPOSIT',
      null,
      accountId,
      amount,
      idempotencyKey,
    );
  }

  withdraw(accountId: number, amount: string, idempotencyKey: string) {
    return this.createMovement(
      'WITHDRAWAL',
      accountId,
      null,
      amount,
      idempotencyKey,
    );
  }

  transfer(
    fromAccountId: number,
    toAccountId: number,
    amount: string,
    idempotencyKey: string,
  ) {
    return this.createMovement(
      'TRANSFER',
      fromAccountId,
      toAccountId,
      amount,
      idempotencyKey,
    );
  }

  private async createMovement(
    kind: MutationKind,
    accountFromId: number | null,
    accountToId: number | null,
    rawAmount: string,
    rawIdempotencyKey: string,
  ) {
    const amount = this.parseAmount(rawAmount);
    const idempotencyKey = this.validateIdempotencyKey(rawIdempotencyKey);
    if (accountFromId !== null && accountFromId === accountToId) {
      throw new BadRequestException(
        'Source and destination accounts must differ',
      );
    }
    const requestHash = this.hashRequest({
      kind,
      accountFromId,
      accountToId,
      amount: amount.toFixed(2),
    });

    try {
      return await this.prisma.$transaction(async (transaction) => {
        const existing = await transaction.transaction.findUnique({
          where: { idempotencyKey },
        });
        if (existing) return this.assertIdempotentReplay(existing, requestHash);

        const accountIds = [
          ...new Set(
            [accountFromId, accountToId].filter(
              (id): id is number => id !== null,
            ),
          ),
        ].sort((left, right) => left - right);
        const locked = await transaction.$queryRaw<LockedAccountRow[]>(
          Prisma.sql`SELECT id FROM accounts WHERE id IN (${Prisma.join(accountIds)}) ORDER BY id FOR UPDATE`,
        );
        if (locked.length !== accountIds.length) {
          throw new NotFoundException('One or more accounts do not exist');
        }

        // Recheck after obtaining the account lock to serialize same-account retries.
        const afterLock = await transaction.transaction.findUnique({
          where: { idempotencyKey },
        });
        if (afterLock)
          return this.assertIdempotentReplay(afterLock, requestHash);

        const accounts = await transaction.account.findMany({
          where: { id: { in: accountIds } },
        });
        const accountsById = new Map(
          accounts.map((account) => [account.id, account]),
        );

        if (accountFromId !== null && !accountsById.has(accountFromId)) {
          throw new NotFoundException(
            `Account ${accountFromId} does not exist`,
          );
        }
        if (accountToId !== null && !accountsById.has(accountToId)) {
          throw new NotFoundException(`Account ${accountToId} does not exist`);
        }
        if (accountFromId !== null && accountToId !== null) {
          if (accountFromId === accountToId) {
            throw new BadRequestException(
              'Source and destination accounts must differ',
            );
          }
          if (
            accountsById.get(accountFromId)?.currency !==
            accountsById.get(accountToId)?.currency
          ) {
            throw new BadRequestException(
              'Transfers require matching account currencies',
            );
          }
        }

        if (accountFromId !== null) {
          const available = await this.getAvailable(transaction, accountFromId);
          if (available.lessThan(amount)) {
            throw new BadRequestException('Insufficient available balance');
          }
        }

        return transaction.transaction.create({
          data: {
            accountFromId,
            accountToId,
            amount,
            status: TransactionStatus.COMPLETED,
            idempotencyKey,
            requestHash,
          },
        });
      });
    } catch (error) {
      if (!this.isUniqueViolation(error)) throw error;
      const existing = await this.prisma.transaction.findUnique({
        where: { idempotencyKey },
      });
      if (!existing) throw error;
      return this.assertIdempotentReplay(existing, requestHash);
    }
  }

  private async getBalanceRows(
    db: Prisma.TransactionClient,
    accountIds: number[],
  ): Promise<BalanceRow[]> {
    return db.$queryRaw<BalanceRow[]>(Prisma.sql`
      SELECT
        a.id AS account_id,
        COALESCE(
          SUM(CASE
            WHEN t.account_to = a.id THEN t.amount
            WHEN t.account_from = a.id THEN -t.amount
            ELSE 0::numeric
          END) FILTER (WHERE t.status = 'COMPLETED'),
          0::numeric
        ) AS balance,
        COALESCE((
          SELECT SUM(GREATEST(h.amount - COALESCE(child_totals.settled, 0::numeric), 0::numeric))
          FROM transactions h
          LEFT JOIN (
            SELECT parent_id, SUM(amount) AS settled
            FROM transactions
            WHERE status IN ('COMPLETED', 'FAILED') AND parent_id IS NOT NULL
            GROUP BY parent_id
          ) child_totals ON child_totals.parent_id = h.id
          WHERE h.account_from = a.id AND h.status = 'HELD'
        ), 0::numeric) AS reserved
      FROM accounts a
      LEFT JOIN transactions t
        ON (t.account_from = a.id OR t.account_to = a.id)
      WHERE a.id IN (${Prisma.join(accountIds)})
      GROUP BY a.id
      ORDER BY a.id
    `);
  }

  private async getMonthlyStatsRows(
    db: Prisma.TransactionClient,
    userId: number,
  ): Promise<MonthlyStatsRow[]> {
    return db.$queryRaw<MonthlyStatsRow[]>(Prisma.sql`
      SELECT
        TO_CHAR(DATE_TRUNC('month', t.created_at AT TIME ZONE 'UTC'), 'YYYY-MM') AS month,
        CASE
          WHEN destination.user_id = ${userId} THEN destination.currency
          ELSE source.currency
        END AS currency,
        COALESCE(SUM(t.amount) FILTER (
          WHERE destination.user_id = ${userId}
            AND source.user_id IS DISTINCT FROM ${userId}
        ), 0::numeric) AS income,
        COALESCE(SUM(t.amount) FILTER (
          WHERE source.user_id = ${userId}
            AND destination.user_id IS DISTINCT FROM ${userId}
        ), 0::numeric) AS expense,
        COUNT(*) FILTER (
          WHERE (destination.user_id = ${userId}
                 AND source.user_id IS DISTINCT FROM ${userId})
             OR (source.user_id = ${userId}
                 AND destination.user_id IS DISTINCT FROM ${userId})
        )::int AS transaction_count
      FROM transactions t
      LEFT JOIN accounts source ON source.id = t.account_from
      LEFT JOIN accounts destination ON destination.id = t.account_to
      WHERE t.status = 'COMPLETED'
        AND (
          (destination.user_id = ${userId}
           AND source.user_id IS DISTINCT FROM ${userId})
          OR (source.user_id = ${userId}
              AND destination.user_id IS DISTINCT FROM ${userId})
        )
      GROUP BY 1, 2
      ORDER BY 1 DESC, 2 ASC
    `);
  }

  private async getAvailable(
    transaction: Prisma.TransactionClient,
    accountId: number,
  ): Promise<Prisma.Decimal> {
    const [row] = await transaction.$queryRaw<BalanceRow[]>(Prisma.sql`
      SELECT
        COALESCE(SUM(CASE
          WHEN t.account_to = ${accountId} THEN t.amount
          WHEN t.account_from = ${accountId} THEN -t.amount
          ELSE 0::numeric
        END) FILTER (WHERE t.status = 'COMPLETED'), 0::numeric) AS balance,
        COALESCE((
          SELECT SUM(GREATEST(h.amount - COALESCE(child_totals.settled, 0::numeric), 0::numeric))
          FROM transactions h
          LEFT JOIN (
            SELECT parent_id, SUM(amount) AS settled
            FROM transactions
            WHERE status IN ('COMPLETED', 'FAILED') AND parent_id IS NOT NULL
            GROUP BY parent_id
          ) child_totals ON child_totals.parent_id = h.id
          WHERE h.account_from = ${accountId} AND h.status = 'HELD'
        ), 0::numeric) AS reserved
      FROM transactions t
      WHERE t.account_from = ${accountId} OR t.account_to = ${accountId}
    `);
    return row.balance.minus(row.reserved);
  }
  private parseAmount(rawAmount: string): Prisma.Decimal {
    if (typeof rawAmount !== 'string' || !AMOUNT_PATTERN.test(rawAmount)) {
      throw new BadRequestException(
        'Amount must be a positive decimal with at most two fractional digits',
      );
    }
    const amount = new Prisma.Decimal(rawAmount);
    if (!amount.isFinite() || amount.lessThanOrEqualTo(0)) {
      throw new BadRequestException('Amount must be greater than zero');
    }
    return amount;
  }

  private validateIdempotencyKey(key: string): string {
    if (
      typeof key !== 'string' ||
      key.trim().length === 0 ||
      key.length > 128
    ) {
      throw new BadRequestException(
        'Idempotency key must contain 1 to 128 characters',
      );
    }
    return key;
  }

  private hashRequest(input: {
    kind: MutationKind;
    accountFromId: number | null;
    accountToId: number | null;
    amount: string;
  }): string {
    return createHash('sha256').update(JSON.stringify(input)).digest('hex');
  }

  private assertIdempotentReplay<T extends { requestHash: string | null }>(
    transaction: T,
    requestHash: string,
  ): T {
    if (transaction.requestHash !== requestHash) {
      throw new ConflictException(
        'Idempotency key was already used for a different request',
      );
    }
    return transaction;
  }

  private isUniqueViolation(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'P2002'
    );
  }
  private toTransactionModel(
    transaction: {
      id: number;
      amount: Prisma.Decimal;
      status: TransactionStatus;
      createdAt: Date;
      accountFromId: number | null;
      accountToId: number | null;
    },
    accountId: number,
  ): WalletTransactionModel {
    const signedAmount =
      transaction.accountFromId === accountId
        ? transaction.amount.negated()
        : transaction.amount;
    return {
      id: transaction.id,
      amount: signedAmount.toFixed(2),
      status: transaction.status,
      createdAt: transaction.createdAt,
    };
  }
}
