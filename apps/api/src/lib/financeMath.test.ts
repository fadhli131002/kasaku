import { describe, expect, it } from 'vitest';
import {
  calculateFinancialHealth,
  calculateGoalMetrics,
  calculateMortgageSimulation,
} from './financeMath.js';

describe('financial math formulas (PRD 6.7 & 6.10)', () => {
  it('computes KPR annuity mortgage accurately (FR-GOL-05)', () => {
    // 500,000,000 house, 20% DP -> 400,000,000 loan, 15 years (180 months), 9% annual (0.75%/mo)
    const sim = calculateMortgageSimulation({
      housePrice: 500_000_000,
      downPaymentPercent: 20,
      tenorYears: 15,
      annualInterestRate: 9,
      averageMonthlyIncome: 15_000_000,
    });

    expect(sim.downPaymentAmount).toBe(100_000_000);
    expect(sim.loanPrincipal).toBe(400_000_000);
    expect(sim.tenorMonths).toBe(180);
    // Standard annuity formula: 400,000,000 * 0.0075 / (1 - 1.0075^-180) ≈ 4,057,066
    expect(sim.monthlyInstallment).toBeGreaterThan(4_050_000);
    expect(sim.monthlyInstallment).toBeLessThan(4_065_000);
    expect(sim.totalInterest).toBeGreaterThan(300_000_000);
    expect(sim.installmentToIncomeRatio).toBeCloseTo(27, 0);
  });

  it('computes goal required monthly deposit and projected completion date (FR-GOL-03/04)', () => {
    const m = calculateGoalMetrics({
      targetAmount: 12_000_000,
      savedAmount: 3_000_000,
      targetDate: '2027-06-21',
      todayWib: '2026-12-21',
      last3MonthsSavedTotal: 4_500_000, // avg 1,500,000 / mo -> 6 months needed
    });

    expect(m.remainingAmount).toBe(9_000_000);
    expect(m.progressPercentage).toBe(25);
    expect(m.remainingMonths).toBe(6);
    expect(m.requiredMonthlySaving).toBe(1_500_000);
    expect(m.averageMonthlyContribution).toBe(1_500_000);
    expect(m.projectedCompletionDate).toBe('2027-06-21');
  });

  it('computes weighted financial health score and rule-based recommendations (PRD 6.10)', () => {
    const healthy = calculateFinancialHealth({
      monthlyIncome: 10_000_000,
      monthlyExpense: 6_000_000, // 40% savings -> 100
      liquidWalletBalance: 25_000_000,
      emergencyGoalSaved: 15_000_000, // 40jt / 6jt = 6.7 mo -> 100
      avg3MonthExpense: 6_000_000,
      monthlyDebtInstallment: 1_500_000, // 15% < 30% -> 100
      budgetedCategoriesTotal: 5,
      budgetedCategoriesCompliant: 5, // 100% -> 100
    });
    expect(healthy.score).toBe(100);
    expect(healthy.label).toBe('Sangat Baik');
    expect(healthy.recommendations).toHaveLength(0);

    const stressed = calculateFinancialHealth({
      monthlyIncome: 10_000_000,
      monthlyExpense: 9_500_000, // 5% savings -> 25
      liquidWalletBalance: 5_000_000,
      emergencyGoalSaved: 0, // 0.5 mo -> 8
      avg3MonthExpense: 9_500_000,
      monthlyDebtInstallment: 3_800_000, // 38% > 30% -> 60
      budgetedCategoriesTotal: 4,
      budgetedCategoriesCompliant: 2, // 50% -> 50
    });
    expect(stressed.score).toBeLessThan(50);
    expect(stressed.label).toBe('Kurang');
    expect(stressed.recommendations.some((r) => r.includes('38%'))).toBe(true);
  });
});
