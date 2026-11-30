import { verify } from '@node-rs/argon2';
import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();
async function main() {
  const user = await prisma.user.findUnique({ where: { email: 'admin@bsctextiles.com' } });
  if (user) {
    console.log('User found:', user.email);
    try {
      const valid = await verify(user.passwordHash, 'Admin@12345');
      console.log('Password valid:', valid);
    } catch (e) {
      console.error('Verify error:', e instanceof Error ? e.message : e);
    }
  }
  await prisma.$disconnect();
}
main();