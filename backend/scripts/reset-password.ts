import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';

// Local-development-only password reset.
// Usage:  npm run reset:password -- <email> <new-password>
// Hard-blocked in production.

const prisma = new PrismaClient();

async function main() {
  if (process.env.NODE_ENV === 'production') {
    console.error('Refusing to run: password resets are disabled when NODE_ENV=production.');
    process.exit(1);
  }

  const [email, newPassword] = process.argv.slice(2);
  if (!email || !newPassword) {
    console.error('Usage: npm run reset:password -- <email> <new-password>');
    process.exit(1);
  }
  if (newPassword.length < 8) {
    console.error('Password must be at least 8 characters.');
    process.exit(1);
  }

  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  if (!user) {
    console.error(`No user found with email ${email}.`);
    process.exit(1);
  }

  await prisma.user.update({
    where: { id: user.id },
    data: {
      passwordHash: await argon2.hash(newPassword),
      mustChangePassword: false,
    },
  });

  console.log(`Password reset for ${user.email} (${user.name}). Roles and memberships unchanged.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
