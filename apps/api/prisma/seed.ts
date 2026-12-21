import 'dotenv/config';
import { PrismaClient, UserRole } from '@prisma/client';
import argon2 from 'argon2';
import { provisionUserDefaults } from '../src/lib/defaults.js';

const prisma = new PrismaClient();

async function main() {
  const householdName = process.env.HOUSEHOLD_NAME?.trim() || 'Keluarga';
  const username = (process.env.ADMIN_SEED_USERNAME?.trim() || 'admin').toLowerCase();
  const password = process.env.ADMIN_SEED_PASSWORD || 'AdminPassword123!';
  const displayName = process.env.ADMIN_SEED_NAME?.trim() || 'Admin Keluarga';

  let household = await prisma.household.findFirst();
  if (!household) {
    household = await prisma.household.create({
      data: { name: householdName },
    });
  }

  const existingAdmin = await prisma.user.findUnique({ where: { username } });
  if (existingAdmin) {
    console.log(`Akun admin '${username}' sudah ada. Tidak ada perubahan.`);
    await provisionUserDefaults(prisma, existingAdmin.id);
    return;
  }

  const passwordHash = await argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });

  await prisma.$transaction(async (tx) => {
    const admin = await tx.user.create({
      data: {
        householdId: household.id,
        username,
        passwordHash,
        displayName,
        role: UserRole.admin,
        isActive: true,
        mustChangePassword: true,
        periodStartDay: 1,
      },
    });

    await provisionUserDefaults(tx, admin.id);

    await tx.auditLog.create({
      data: {
        userId: admin.id,
        action: 'SEED_ADMIN',
        entity: 'user',
        entityId: admin.id,
      },
    });
  });

  console.log(`Akun Admin Keluarga '${username}' berhasil dibuat (wajib ganti kata sandi saat login pertama).`);
}

main()
  .catch((err) => {
    console.error('Gagal menjalankan seed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
