import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';

// One-time SUPERADMIN bootstrap.
// Reads credentials from environment variables — never from CLI args, so the
// password does not end up in shell history or process listings:
//   SUPERADMIN_EMAIL=you@example.com SUPERADMIN_PASSWORD=... npm run admin:create
// Refuses to run if a SUPERADMIN already exists.

const prisma = new PrismaClient();

async function main() {
  const email = process.env.SUPERADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SUPERADMIN_PASSWORD;
  const name = process.env.SUPERADMIN_NAME?.trim() || 'Platform Admin';

  if (!email || !password) {
    console.error('Set SUPERADMIN_EMAIL and SUPERADMIN_PASSWORD environment variables first.');
    process.exit(1);
  }
  if (password.length < 8) {
    console.error('SUPERADMIN_PASSWORD must be at least 8 characters.');
    process.exit(1);
  }

  const existing = await prisma.user.findFirst({ where: { platformRole: 'SUPERADMIN' } });
  if (existing) {
    console.error(`A SUPERADMIN account already exists (${existing.email}). Refusing to create another.`);
    process.exit(1);
  }

  const emailTaken = await prisma.user.findUnique({ where: { email } });
  if (emailTaken) {
    console.error(`A user with email ${email} already exists.`);
    process.exit(1);
  }

  const user = await prisma.user.create({
    data: {
      name,
      email,
      passwordHash: await argon2.hash(password),
      platformRole: 'SUPERADMIN',
      mustChangePassword: true,
      active: true,
    },
  });

  await prisma.auditLog.create({
    data: {
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'superadmin.bootstrap',
      resource: `user:${user.id}`,
      metadata: { via: 'scripts/create-superadmin.ts' },
    },
  });

  console.log(`SUPERADMIN created for ${user.email}. You will be required to change the password on first login.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
