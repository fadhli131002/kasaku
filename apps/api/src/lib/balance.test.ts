import { describe, expect, it } from 'vitest';
import { calculateWalletBalance } from './balance.js';

describe('wallet balance formula (FR-WAL-03)', () => {
  it('computes opening + income - expense accurately in BigInt Rupiah', () => {
    expect(
      calculateWalletBalance({
        openingBalance: 1_500_000n,
        incomeTotal: 5_000_000n,
        expenseTotal: 2_350_000n,
      })
    ).toBe(4_150_000n);
  });

  it('supports negative balance when expenses exceed opening + income', () => {
    expect(
      calculateWalletBalance({
        openingBalance: 100_000n,
        incomeTotal: 0n,
        expenseTotal: 250_000n,
      })
    ).toBe(-150_000n);
  });
});
