import { CategoryKind, PrismaClient, WalletType } from '@prisma/client';

export const DEFAULT_EXPENSE_CATEGORIES = [
  'Makanan & Minuman',
  'Belanja Rumah Tangga',
  'Transportasi',
  'Tagihan & Utilitas',
  'Kesehatan',
  'Pendidikan',
  'Hiburan',
  'Cicilan',
  'Donasi & Sosial',
  'Lainnya',
] as const;

export const DEFAULT_INCOME_CATEGORIES = [
  'Gaji',
  'Usaha',
  'Bonus',
  'Investasi',
  'Hadiah',
  'Lainnya',
] as const;

export const ADJUSTMENT_CATEGORY_NAME = 'Penyesuaian Saldo';

export function defaultIsLiquid(type: WalletType): boolean {
  return type !== 'other';
}

export async function provisionUserDefaults(
  tx: Omit<PrismaClient, '$connect' | '$disconnect' | '$on' | '$transaction' | '$use' | '$extends'>,
  userId: string
): Promise<void> {
  const categoryData = [
    ...DEFAULT_EXPENSE_CATEGORIES.map((name, idx) => ({
      userId,
      name,
      kind: CategoryKind.expense,
      isSystem: false,
      sortOrder: idx + 1,
    })),
    ...DEFAULT_INCOME_CATEGORIES.map((name, idx) => ({
      userId,
      name,
      kind: CategoryKind.income,
      isSystem: false,
      sortOrder: idx + 1,
    })),
    {
      userId,
      name: ADJUSTMENT_CATEGORY_NAME,
      kind: CategoryKind.expense,
      isSystem: true,
      sortOrder: 999,
    },
    {
      userId,
      name: ADJUSTMENT_CATEGORY_NAME,
      kind: CategoryKind.income,
      isSystem: true,
      sortOrder: 999,
    },
  ];

  await tx.category.createMany({
    data: categoryData,
    skipDuplicates: true,
  });

  const existingWallets = await tx.wallet.count({ where: { userId } });
  if (existingWallets === 0) {
    await tx.wallet.create({
      data: {
        userId,
        name: 'Dompet Tunai',
        type: WalletType.cash,
        openingBalance: 0n,
        isLiquid: true,
      },
    });
  }
}
