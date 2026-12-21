import { TransactionKind } from '@prisma/client';
import { prisma } from './prisma.js';

export interface WalletBalanceInput {
  openingBalance: bigint;
  incomeTotal: bigint;
  expenseTotal: bigint;
}

/**
 * FR-WAL-03: Wallet balance is strictly derived from opening balance + transactions.
 */
export function calculateWalletBalance(input: WalletBalanceInput): bigint {
  return input.openingBalance + input.incomeTotal - input.expenseTotal;
}

export function bigIntToNumber(value: bigint): number {
  return Number(value);
}

export async function getWalletBalancesMap(
  userId: string,
  walletIds?: string[]
): Promise<Map<string, { incomeTotal: bigint; expenseTotal: bigint }>> {
  const grouped = await prisma.transaction.groupBy({
    by: ['walletId', 'kind'],
    where: {
      userId,
      deletedAt: null,
      ...(walletIds ? { walletId: { in: walletIds } } : {}),
    },
    _sum: {
      amount: true,
    },
  });

  const map = new Map<string, { incomeTotal: bigint; expenseTotal: bigint }>();

  for (const row of grouped) {
    const entry = map.get(row.walletId) ?? { incomeTotal: 0n, expenseTotal: 0n };
    const sum = row._sum.amount ?? 0n;
    if (row.kind === TransactionKind.income) {
      entry.incomeTotal += sum;
    } else if (row.kind === TransactionKind.expense) {
      entry.expenseTotal += sum;
    }
    map.set(row.walletId, entry);
  }

  return map;
}

export async function getSingleWalletBalance(
  userId: string,
  walletId: string,
  openingBalance: bigint
): Promise<bigint> {
  const map = await getWalletBalancesMap(userId, [walletId]);
  const totals = map.get(walletId) ?? { incomeTotal: 0n, expenseTotal: 0n };
  return calculateWalletBalance({
    openingBalance,
    incomeTotal: totals.incomeTotal,
    expenseTotal: totals.expenseTotal,
  });
}
