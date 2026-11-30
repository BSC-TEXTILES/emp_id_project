import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();
async function main() {
  try {
    const user = await prisma.user.findUnique({ where: { email: 'admin@bsctextiles.com' } });
    console.log('User found:', user ? 'YES' : 'NO');
    if (user) console.log('Role:', user.roleId);
  } catch (e) {
    console.error('Error:', e.message);
  } finally {
    await prisma.$disconnect();
  }
}
main();