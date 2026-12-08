/**
 * Sets the password of one Admin account, creating the account if it does not exist.
 *
 * The seed only creates the first Admin; by design it never overwrites an existing
 * password, so it cannot be used to recover a forgotten one. This script can.
 *
 * Reads INITIAL_ADMIN_EMAIL / INITIAL_ADMIN_PASSWORD, or takes an email and a
 * password as arguments:
 *
 *   npm run db:reset-admin -- admin@example.com 'NewPassword!2026'
 */
import argon2 from 'argon2';
import { z } from 'zod';
import { Role } from '../src/generated/prisma/enums.js';
import { prisma } from '../src/db/prisma.js';

/** Same rule the Admin user form uses (at least 6 characters). */
const passwordSchema = z.string().min(6).max(200);

async function main(): Promise<void> {
  const email = (process.argv[2] ?? process.env.INITIAL_ADMIN_EMAIL ?? '').trim().toLowerCase();
  const password = process.argv[3] ?? process.env.INITIAL_ADMIN_PASSWORD ?? '';

  if (!email) {
    throw new Error('No email given. Pass one as an argument or set INITIAL_ADMIN_EMAIL.');
  }
  const checked = passwordSchema.safeParse(password);
  if (!checked.success) {
    throw new Error('The password must be between 6 and 200 characters. Set INITIAL_ADMIN_PASSWORD or pass it as the second argument.');
  }

  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  const user = await prisma.user.upsert({
    where: { email },
    create: { email, name: 'Portal Administrator', passwordHash, role: Role.ADMIN },
    update: { passwordHash, role: Role.ADMIN, active: true },
  });
  console.info(`Password set for ${user.email} (role ${user.role}, active ${String(user.active)}).`);
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => void prisma.$disconnect());
