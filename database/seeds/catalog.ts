import type { MysqlClient as PrismaClient } from "../../backend/database/mysql-client";
import { seedTextileCatalog } from "./catalog-data";

const prisma = new PrismaClient();

async function main() {
  const result = await seedTextileCatalog(prisma);
  console.log("Textile catalogue ready:", result);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
