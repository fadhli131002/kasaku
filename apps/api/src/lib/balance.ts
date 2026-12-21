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
  if (walletIds && walletIds.length === 0) {
    return new Map();
  }

  // When explicit walletIds are passed, aggregate all non-deleted transactions
  // belonging to those wallets so shared "Dana Keluarga" wallets reflect
  // transactions recorded by both owner and household members accurately.
  const grouped = await prisma.transaction.groupBy({
    by: ['walletId', 'kind'],
    where: {
      deletedAt: null,
      ...(walletIds ? { walletId: { in: walletIds } } : { userId }),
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
