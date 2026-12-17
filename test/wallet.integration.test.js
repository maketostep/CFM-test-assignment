import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { after, before } from 'node:test';
import { PrismaService } from '../dist/prisma/prisma.service.js';
import { WalletService } from '../dist/wallet/wallet.service.js';

let prisma;
let wallet;
const testUsers = new Set();

before(async () => {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL must point to a migrated test database');
  }
  prisma = new PrismaService();
  wallet = new WalletService(prisma);
});

after(async () => {
  if (!prisma) return;
  for (const userId of testUsers) {
    const accounts = await prisma.account.findMany({
      where: { userId },
      select: { id: true },
    });
    const accountIds = accounts.map(({ id }) => id);
    if (accountIds.length > 0) {
      await prisma.transaction.deleteMany({
        where: {
          OR: [
            { accountFromId: { in: accountIds } },
            { accountToId: { in: accountIds } },
          ],
        },
      });
      await prisma.account.deleteMany({ where: { id: { in: accountIds } } });
    }
    await prisma.user.delete({ where: { id: userId } });
  }
  await prisma?.$disconnect();
});

async function createWallet(currencies = ['USD']) {
  const user = await prisma.user.create({
    data: {
      name: `integration-${randomUUID()}`,
      accounts: { create: currencies.map((currency) => ({ currency })) },
    },
    include: { accounts: true },
  });
  testUsers.add(user.id);
  return { user, accounts: user.accounts };
}

test('money input is exact; same idempotency key replays once and rejects a different payload', async () => {
  const { user, accounts } = await createWallet();
  const [account] = accounts;
  const key = `deposit-${randomUUID()}`;

  const first = await wallet.deposit(account.id, '10.25', key);
  const replay = await wallet.deposit(account.id, '10.25', key);
  assert.equal(first.id, replay.id);
  assert.equal(first.amount.toFixed(2), '10.25');

  await assert.rejects(
    wallet.deposit(account.id, '11.25', key),
    /Idempotency key was already used for a different request/,
  );
  await assert.rejects(
    wallet.deposit(account.id, '1.234', `bad-${randomUUID()}`),
  );

  const result = await wallet.getUser(user.name);
  assert.equal(result?.accounts[0]?.balance, '10.25');
  assert.equal(result?.accounts[0]?.available, '10.25');
});

test('concurrent withdrawals serialize on the account row and cannot overdraw', async () => {
  const { user, accounts } = await createWallet();
  const [account] = accounts;
  await wallet.deposit(account.id, '300.00', `fund-${randomUUID()}`);

  const results = await Promise.allSettled([
    wallet.withdraw(account.id, '200.00', `withdraw-a-${randomUUID()}`),
    wallet.withdraw(account.id, '200.00', `withdraw-b-${randomUUID()}`),
  ]);
  assert.equal(
    results.filter((result) => result.status === 'fulfilled').length,
    1,
  );
  assert.equal(
    results.filter((result) => result.status === 'rejected').length,
    1,
  );

  const result = await wallet.getUser(user.name);
  assert.equal(result?.accounts[0]?.balance, '100.00');
  assert.equal(result?.accounts[0]?.available, '100.00');
});

test('monthly stats use currency buckets and omit transfers between own accounts', async () => {
  const { user, accounts } = await createWallet(['USD', 'USD']);
  const [source, ownDestination] = accounts;
  const merchant = await prisma.user.create({
    data: {
      name: `integration-merchant-${randomUUID()}`,
      accounts: { create: { currency: 'USD' } },
    },
    include: { accounts: true },
  });
  testUsers.add(merchant.id);
  const [merchantAccount] = merchant.accounts;

  await wallet.deposit(source.id, '20.00', `deposit-${randomUUID()}`);
  await wallet.transfer(
    source.id,
    ownDestination.id,
    '5.00',
    `internal-${randomUUID()}`,
  );
  await wallet.transfer(
    source.id,
    merchantAccount.id,
    '2.00',
    `external-${randomUUID()}`,
  );

  const ownerStats = (await wallet.getUser(user.name))?.monthlyStats;
  const ownerMonth = ownerStats?.find(
    (row) => row.month === new Date().toISOString().slice(0, 7),
  );
  assert.deepEqual(ownerMonth, {
    month: new Date().toISOString().slice(0, 7),
    currency: 'USD',
    income: '20.00',
    expense: '2.00',
    count: 2,
  });

  const merchantStats = (await wallet.getUser(merchant.name))?.monthlyStats;
  const merchantMonth = merchantStats?.find(
    (row) => row.month === new Date().toISOString().slice(0, 7),
  );
  assert.equal(merchantMonth?.income, '2.00');
  assert.equal(merchantMonth?.expense, '0.00');
  assert.equal(merchantMonth?.count, 1);
});

test('monthly stats separate currencies and cut months at UTC midnight', async () => {
  const { user, accounts } = await createWallet(['USD', 'EUR']);
  const id = (currency) =>
    accounts.find((account) => account.currency === currency).id;
  await prisma.transaction.createMany({
    data: [
      ['USD', '1.00', '2026-01-31T23:59:59.999Z'],
      ['USD', '2.00', '2026-01-31T19:00:00-05:00'],
      ['EUR', '3.00', '2026-02-01T01:00:00+01:00'],
    ].map(([currency, amount, date]) => ({
      accountToId: id(currency),
      amount,
      createdAt: new Date(date),
      status: 'COMPLETED',
    })),
  });
  const { monthlyStats } = await wallet.getUser(user.name);
  assert.deepEqual(
    monthlyStats.map(({ month, currency, income, count }) => [
      month,
      currency,
      income,
      count,
    ]),
    [
      ['2026-02', 'EUR', '3.00', 1],
      ['2026-02', 'USD', '2.00', 1],
      ['2026-01', 'USD', '1.00', 1],
    ],
  );
});

test('partial captures and releases free only the settled part of a hold', async () => {
  const {
    user,
    accounts: [account],
  } = await createWallet();
  await wallet.deposit(account.id, '100.00', randomUUID());
  const hold = await prisma.transaction.create({
    data: { accountFromId: account.id, status: 'HELD', amount: '80.00' },
  });
  await prisma.transaction.createMany({
    data: [
      {
        accountFromId: account.id,
        parentId: hold.id,
        status: 'COMPLETED',
        amount: '40.00',
      },
      {
        accountFromId: account.id,
        parentId: hold.id,
        status: 'FAILED',
        amount: '15.00',
      },
    ],
  });
  const [result] = (await wallet.getUser(user.name)).accounts;
  assert.equal(result.balance, '60.00');
  assert.equal(result.available, '35.00');
  await assert.rejects(
    wallet.withdraw(account.id, '35.01', randomUUID()),
    /Insufficient available balance/,
  );
  await wallet.withdraw(account.id, '35.00', randomUUID());
  assert.equal((await wallet.getUser(user.name)).accounts[0].available, '0.00');
});

test('transfers enforce matching currencies and produce signed account history', async () => {
  const { user, accounts } = await createWallet(['USD', 'USD', 'EUR']);
  const [source, destination, foreignCurrency] = accounts;
  await wallet.deposit(source.id, '50.00', `fund-${randomUUID()}`);

  await assert.rejects(
    wallet.transfer(
      source.id,
      foreignCurrency.id,
      '5.00',
      `fx-${randomUUID()}`,
    ),
    /Transfers require matching account currencies/,
  );
  await assert.rejects(
    wallet.transfer(source.id, source.id, '5.00', `self-${randomUUID()}`),
    /Source and destination accounts must differ/,
  );

  await wallet.transfer(
    source.id,
    destination.id,
    '12.35',
    `transfer-${randomUUID()}`,
  );
  const result = await wallet.getUser(user.name);
  assert.equal(result?.accounts[0]?.balance, '37.65');
  assert.equal(result?.accounts[1]?.balance, '12.35');
  assert.equal(result?.accounts[0]?.transactions[0]?.amount, '-12.35');
  assert.equal(result?.accounts[1]?.transactions[0]?.amount, '12.35');
});
