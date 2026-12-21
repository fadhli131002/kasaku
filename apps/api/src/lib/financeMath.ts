import { HEALTH_SCORE_CONFIG } from '../config.js';

export interface MortgageInput {
  housePrice: number;
  downPaymentPercent: number;
  tenorYears: number;
  annualInterestRate: number;
  averageMonthlyIncome: number;
}

export interface MortgageSimulationResult {
  housePrice: number;
  downPaymentPercent: number;
  downPaymentAmount: number;
  loanPrincipal: number;
  tenorYears: number;
  tenorMonths: number;
  annualInterestRate: number;
  monthlyInstallment: number;
  totalPayment: number;
  totalInterest: number;
  averageMonthlyIncome: number;
  installmentToIncomeRatio: number | null; // percentage 0..100+
}

/**
 * FR-GOL-05: Exact annuity mortgage formula M = P * r / (1 - (1 + r)^(-n))
 */
export function calculateMortgageSimulation(input: MortgageInput): MortgageSimulationResult {
  const downPaymentAmount = Math.round((input.housePrice * input.downPaymentPercent) / 100);
  const loanPrincipal = Math.max(0, input.housePrice - downPaymentAmount);
  const tenorMonths = Math.max(1, Math.round(input.tenorYears * 12));
  const monthlyRate = input.annualInterestRate / 100 / 12;

  let monthlyInstallment: number;
  if (loanPrincipal === 0) {
    monthlyInstallment = 0;
  } else if (monthlyRate <= 0) {
    monthlyInstallment = Math.round(loanPrincipal / tenorMonths);
  } else {
    const factor = Math.pow(1 + monthlyRate, -tenorMonths);
    monthlyInstallment = Math.round((loanPrincipal * monthlyRate) / (1 - factor));
  }

  const totalPayment = monthlyInstallment * tenorMonths;
  const totalInterest = Math.max(0, totalPayment - loanPrincipal);
  const installmentToIncomeRatio =
    input.averageMonthlyIncome > 0
      ? Math.round((monthlyInstallment / input.averageMonthlyIncome) * 1000) / 10
      : null;

  return {
    housePrice: input.housePrice,
    downPaymentPercent: input.downPaymentPercent,
    downPaymentAmount,
    loanPrincipal,
    tenorYears: input.tenorYears,
    tenorMonths,
    annualInterestRate: input.annualInterestRate,
    monthlyInstallment,
    totalPayment,
    totalInterest,
    averageMonthlyIncome: input.averageMonthlyIncome,
    installmentToIncomeRatio,
  };
}

/**
 * FR-GOL-03 & FR-GOL-04: Goal progress, remaining months, required monthly deposit, projected completion date
 */
export function calculateGoalMetrics(params: {
  targetAmount: number;
  savedAmount: number;
  targetDate: string | null; // YYYY-MM-DD
  todayWib: string; // YYYY-MM-DD
  last3MonthsSavedTotal: number;
}) {
  const remainingAmount = Math.max(0, params.targetAmount - params.savedAmount);
  const progressPercentage =
    params.targetAmount > 0
      ? Math.min(100, Math.round((params.savedAmount / params.targetAmount) * 1000) / 10)
      : 0;

  let remainingMonths: number | null = null;
  let requiredMonthlySaving: number | null = null;

  if (params.targetDate) {
    const [ty, tm, td] = params.todayWib.split('-').map(Number);
    const [gy, gm, gd] = params.targetDate.split('-').map(Number);
    const monthsDiff = (gy - ty) * 12 + (gm - tm) + (gd > td ? 1 : 0);
    remainingMonths = Math.max(0, monthsDiff);
    if (remainingAmount === 0) {
      requiredMonthlySaving = 0;
    } else if (remainingMonths > 0) {
      requiredMonthlySaving = Math.ceil(remainingAmount / remainingMonths);
    } else {
      requiredMonthlySaving = remainingAmount;
    }
  }

  // Projection based on 3-month average contribution (FR-GOL-04)
  const averageMonthlyContribution = Math.round(params.last3MonthsSavedTotal / 3);
  let projectedCompletionDate: string | null = null;
  if (remainingAmount === 0) {
    projectedCompletionDate = params.todayWib;
  } else if (averageMonthlyContribution > 0) {
    const monthsNeeded = Math.ceil(remainingAmount / averageMonthlyContribution);
    const [ty, tm, td] = params.todayWib.split('-').map(Number);
    const proj = new Date(Date.UTC(ty, tm - 1 + monthsNeeded, Math.min(28, td)));
    const py = proj.getUTCFullYear();
    const pm = String(proj.getUTCMonth() + 1).padStart(2, '0');
    const pd = String(proj.getUTCDate()).padStart(2, '0');
    projectedCompletionDate = `${py}-${pm}-${pd}`;
  }

  return {
    remainingAmount,
    progressPercentage,
    remainingMonths,
    requiredMonthlySaving,
    averageMonthlyContribution,
    projectedCompletionDate,
  };
}

export interface HealthIndicatorResult {
  key: 'savings_ratio' | 'emergency_fund' | 'debt_service' | 'budget_compliance';
  title: string;
  value: number | null;
  formattedValue: string;
  thresholdText: string;
  status: 'poor' | 'adequate' | 'healthy';
  score: number; // 0..100
  weight: number;
  explanation: string;
}

export interface HealthScoreComputation {
  score: number;
  label: string;
  indicators: HealthIndicatorResult[];
  recommendations: string[];
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function getHealthScoreLabel(score: number): string {
  for (const band of HEALTH_SCORE_CONFIG.labels) {
    if (score <= band.max) return band.label;
  }
  return 'Sangat Baik';
}

/**
 * PRD 6.10: Weighted linear mapping for Financial Health Score (0..100)
 */
export function calculateFinancialHealth(params: {
  monthlyIncome: number;
  monthlyExpense: number;
  liquidWalletBalance: number;
  emergencyGoalSaved: number;
  avg3MonthExpense: number;
  monthlyDebtInstallment: number;
  budgetedCategoriesTotal: number;
  budgetedCategoriesCompliant: number;
}): HealthScoreComputation {
  const { weights, thresholds } = HEALTH_SCORE_CONFIG;
  const recommendations: string[] = [];

  // 1. Rasio Tabungan = (pemasukan - pengeluaran) / pemasukan; healthy >= 20%
  const savingsRatio =
    params.monthlyIncome > 0
      ? (params.monthlyIncome - params.monthlyExpense) / params.monthlyIncome
      : null;
  const savingsScore =
    savingsRatio === null
      ? 0
      : Math.round(clamp(savingsRatio / thresholds.savingsRatioHealthy, 0, 1) * 100);
  const savingsStatus: 'poor' | 'adequate' | 'healthy' =
    savingsRatio !== null && savingsRatio >= thresholds.savingsRatioHealthy
      ? 'healthy'
      : savingsRatio !== null && savingsRatio >= 0.1
        ? 'adequate'
        : 'poor';

  if (savingsRatio === null) {
    recommendations.push('Belum ada pemasukan tercatat pada periode ini untuk menghitung rasio tabungan.');
  } else if (savingsRatio < thresholds.savingsRatioHealthy) {
    const pct = Math.round(savingsRatio * 1000) / 10;
    recommendations.push(
      `Rasio tabungan ${pct}%, masih di bawah ambang sehat 20%. Kurangi pengeluaran non-esensial atau tingkatkan pemasukan.`
    );
  }

  // 2. Dana Darurat (bulan) = (saldo dompet likuid + dana target Dana Darurat) / rata-rata pengeluaran 3 bulan
  const totalEmergencyFunds = Math.max(0, params.liquidWalletBalance) + Math.max(0, params.emergencyGoalSaved);
  const emergencyMonths =
    params.avg3MonthExpense > 0
      ? Math.round((totalEmergencyFunds / params.avg3MonthExpense) * 10) / 10
      : totalEmergencyFunds > 0
        ? thresholds.emergencyFundHealthy
        : 0;
  const emergencyScore = Math.round(
    clamp(emergencyMonths / thresholds.emergencyFundHealthy, 0, 1) * 100
  );
  const emergencyStatus: 'poor' | 'adequate' | 'healthy' =
    emergencyMonths >= thresholds.emergencyFundHealthy
      ? 'healthy'
      : emergencyMonths >= thresholds.emergencyFundAdequate
        ? 'adequate'
        : 'poor';

  if (emergencyMonths < thresholds.emergencyFundAdequate) {
    recommendations.push(
      `Dana darurat saat ini ${emergencyMonths} bulan pengeluaran, di bawah batas cukup 3 bulan (sehat minimal 6 bulan).`
    );
  } else if (emergencyMonths < thresholds.emergencyFundHealthy) {
    recommendations.push(
      `Dana darurat ${emergencyMonths} bulan pengeluaran (cukup). Tambahkan secara bertahap hingga 6 bulan pengeluaran.`
    );
  }

  // 3. Rasio Cicilan Utang = total cicilan utang bulanan / pemasukan bulanan; healthy < 30%
  let debtRatio: number | null = null;
  let debtScore: number;
  let debtStatus: 'poor' | 'adequate' | 'healthy';

  if (params.monthlyDebtInstallment <= 0) {
    debtRatio = 0;
    debtScore = 100;
    debtStatus = 'healthy';
  } else if (params.monthlyIncome <= 0) {
    debtRatio = 1;
    debtScore = 0;
    debtStatus = 'poor';
  } else {
    debtRatio = params.monthlyDebtInstallment / params.monthlyIncome;
    if (debtRatio <= thresholds.debtServiceHealthyMax) {
      debtScore = 100;
      debtStatus = 'healthy';
    } else if (debtRatio >= thresholds.debtServicePoorMin) {
      debtScore = 0;
      debtStatus = 'poor';
    } else {
      const span = thresholds.debtServicePoorMin - thresholds.debtServiceHealthyMax;
      debtScore = Math.round(((thresholds.debtServicePoorMin - debtRatio) / span) * 100);
      debtStatus = 'adequate';
    }
  }

  if (debtRatio !== null && debtRatio > thresholds.debtServiceHealthyMax) {
    const pct = Math.round(debtRatio * 1000) / 10;
    recommendations.push(
      `Rasio cicilan utang ${pct}%, di atas batas sehat 30% dari pemasukan bulanan.`
    );
  }

  // 4. Kepatuhan Anggaran = % kategori beranggaran yang tidak terlampaui
  const hasBudgets = params.budgetedCategoriesTotal > 0;
  const budgetCompliancePct = hasBudgets
    ? Math.round((params.budgetedCategoriesCompliant / params.budgetedCategoriesTotal) * 1000) / 10
    : null;
  const budgetScore = hasBudgets ? Math.round(budgetCompliancePct!) : 50;
  const budgetStatus: 'poor' | 'adequate' | 'healthy' = !hasBudgets
    ? 'adequate'
    : budgetCompliancePct! >= 85
      ? 'healthy'
      : budgetCompliancePct! >= 60
        ? 'adequate'
        : 'poor';

  if (!hasBudgets) {
    recommendations.push(
      'Belum ada anggaran kategori pada periode ini. Atur batas pengeluaran di halaman Anggaran agar kepatuhan terukur akurat.'
    );
  } else if (params.budgetedCategoriesCompliant < params.budgetedCategoriesTotal) {
    const exceeded = params.budgetedCategoriesTotal - params.budgetedCategoriesCompliant;
    recommendations.push(
      `${exceeded} dari ${params.budgetedCategoriesTotal} kategori anggaran melampaui batas pada periode ini.`
    );
  }

  const totalScore = Math.round(
    (savingsScore * weights.savingsRatio +
      emergencyScore * weights.emergencyFundMonths +
      debtScore * weights.debtServiceRatio +
      budgetScore * weights.budgetCompliance) /
      100
  );

  const indicators: HealthIndicatorResult[] = [
    {
      key: 'savings_ratio',
      title: 'Rasio Tabungan',
      value: savingsRatio !== null ? Math.round(savingsRatio * 1000) / 10 : null,
      formattedValue:
        savingsRatio !== null ? `${Math.round(savingsRatio * 1000) / 10}%` : 'Belum ada pemasukan',
      thresholdText: 'Sehat >= 20%',
      status: savingsStatus,
      score: savingsScore,
      weight: weights.savingsRatio,
      explanation: 'Dihitung dari selisih pemasukan dikurangi pengeluaran dibagi total pemasukan periode berjalan.',
    },
    {
      key: 'emergency_fund',
      title: 'Dana Darurat',
      value: emergencyMonths,
      formattedValue: `${emergencyMonths} bulan`,
      thresholdText: 'Cukup 3 s.d. 6 bln, Sehat >= 6 bln',
      status: emergencyStatus,
      score: emergencyScore,
      weight: weights.emergencyFundMonths,
      explanation: 'Dihitung dari saldo dompet likuid ditambah target Dana Darurat dibagi rata-rata pengeluaran 3 bulan terakhir.',
    },
    {
      key: 'debt_service',
      title: 'Rasio Cicilan Utang',
      value: debtRatio !== null ? Math.round(debtRatio * 1000) / 10 : null,
      formattedValue: debtRatio !== null ? `${Math.round(debtRatio * 1000) / 10}%` : '0%',
      thresholdText: 'Sehat < 30%',
      status: debtStatus,
      score: debtScore,
      weight: weights.debtServiceRatio,
      explanation: 'Dihitung dari total cicilan utang bulanan aktif dibagi pemasukan bulanan periode berjalan.',
    },
    {
      key: 'budget_compliance',
      title: 'Kepatuhan Anggaran',
      value: budgetCompliancePct,
      formattedValue:
        budgetCompliancePct !== null
          ? `${budgetCompliancePct}% (${params.budgetedCategoriesCompliant}/${params.budgetedCategoriesTotal})`
          : 'Belum diatur',
      thresholdText: 'Sehat >= 85% kategori patuh',
      status: budgetStatus,
      score: budgetScore,
      weight: weights.budgetCompliance,
      explanation: 'Persentase kategori pengeluaran beranggaran yang realisasinya tidak melebihi batas bulanan.',
    },
  ];

  return {
    score: clamp(totalScore, 0, 100),
    label: getHealthScoreLabel(clamp(totalScore, 0, 100)),
    indicators,
    recommendations,
  };
}
